from datetime import datetime
from typing import List, Optional
from fastapi import APIRouter, Depends, File, HTTPException, Query, Response, UploadFile
from pydantic import BaseModel
from sqlalchemy.orm import Session
from backend.app.core.auth import get_current_user, require_admin
from backend.app.core.database import get_db
from backend.app.models.models import ProductProduct, StockPicking, StockMove, SaleOrder, IrSequence
from backend.app.schemas.schemas import ProductCreate, ProductOut, StockPickingOut
from backend.app.services.import_service import (
    build_products_template_xlsx,
    export_products_to_xlsx,
    import_products_from_file,
)

router = APIRouter(prefix="/inventory", tags=["Inventario"])


class ProductTaxUpdate(BaseModel):
    default_tax_percent: float


LUBRICANT_KEYWORDS = (
    "aceite", "lubricante", "grasa", "hidraul", "hidrául",
    "transmisi", "atf", "valvulina", "refrigerante",
)


def _is_lubricant_product(prod: ProductProduct) -> bool:
    name_low = (prod.name or "").lower()
    code_low = (prod.default_code or "").lower()
    if prod.type == "service" or "filtro" in name_low or "servicio" in name_low or code_low.startswith(("flt-", "srv-")):
        return False
    return (
        any(k in name_low for k in LUBRICANT_KEYWORDS)
        or code_low.startswith(("lub-", "grs-", "atf"))
    )


# --- PRODUCTOS ---
@router.get("/products", response_model=List[ProductOut])
def list_products(
    search: Optional[str] = Query(None),
    db: Session = Depends(get_db)
):
    query = db.query(ProductProduct).filter(ProductProduct.active == True)
    if search:
        query = query.filter(
            ProductProduct.name.ilike(f"%{search}%") | 
            ProductProduct.default_code.ilike(f"%{search}%")
        )
    return query.order_by(ProductProduct.name.asc()).all()


@router.get("/products/import-template")
def download_products_import_template():
    """Descarga una plantilla Excel (.xlsx) lista para importar productos e inventario."""
    content = build_products_template_xlsx()
    return Response(
        content=content,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": 'attachment; filename="Plantilla_Productos_ERP.xlsx"'},
    )


@router.get("/products/export")
def export_products(
    db: Session = Depends(get_db),
    _user=Depends(get_current_user),
):
    """Exporta todo el inventario activo real a un archivo Excel (.xlsx)."""
    content = export_products_to_xlsx(db)
    return Response(
        content=content,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": 'attachment; filename="Inventario_ERP.xlsx"'},
    )


@router.post("/products/import")
async def import_products(
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    _admin=Depends(require_admin),
):
    """Importa productos e inventario masivamente desde Excel (.xlsx) o CSV (.csv)."""
    file_bytes = await file.read()
    if not file_bytes:
        raise HTTPException(status_code=400, detail="El archivo está vacío.")
    try:
        return import_products_from_file(db, file_bytes, file.filename or "productos.xlsx")
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Error procesando archivo: {str(e)}")


@router.get("/products/{product_id}", response_model=ProductOut)
def get_product(product_id: int, db: Session = Depends(get_db)):
    prod = db.query(ProductProduct).filter(ProductProduct.id == product_id).first()
    if not prod:
        raise HTTPException(status_code=404, detail="Producto no encontrado")
    return prod


@router.post("/products", response_model=ProductOut)
def create_product(prod_in: ProductCreate, db: Session = Depends(get_db)):
    data = prod_in.model_dump()
    initial_qty = data.pop("initial_qty", 0.0)
    qty = data.pop("qty_available", None)
    if qty is not None:
        initial_qty = float(qty)
    product = ProductProduct(**data, qty_available=initial_qty)
    db.add(product)
    db.commit()
    db.refresh(product)
    return product


@router.put("/products/{product_id}", response_model=ProductOut)
def update_product(product_id: int, prod_in: ProductCreate, db: Session = Depends(get_db)):
    prod = db.query(ProductProduct).filter(ProductProduct.id == product_id).first()
    if not prod:
        raise HTTPException(status_code=404, detail="Producto no encontrado")
    data = prod_in.model_dump(exclude_unset=True)
    if "qty_available" in data and data["qty_available"] is not None:
        prod.qty_available = float(data["qty_available"])
    elif "initial_qty" in data and data["initial_qty"] is not None:
        prod.qty_available = float(data["initial_qty"])
    data.pop("initial_qty", None)
    data.pop("qty_available", None)
    for key, val in data.items():
        setattr(prod, key, val)
    db.commit()
    db.refresh(prod)
    return prod


@router.patch("/products/{product_id}/tax", response_model=ProductOut)
def update_product_tax(product_id: int, payload: ProductTaxUpdate, db: Session = Depends(get_db)):
    """Actualiza rápidamente el IVA por defecto de un producto (0%, 5% o 19%)."""
    prod = db.query(ProductProduct).filter(ProductProduct.id == product_id).first()
    if not prod:
        raise HTTPException(status_code=404, detail="Producto no encontrado")
    prod.default_tax_percent = float(payload.default_tax_percent)
    db.commit()
    db.refresh(prod)
    return prod


@router.post("/products/auto-classify-tax")
def auto_classify_products_tax(db: Session = Depends(get_db)):
    """
    Aplica automáticamente la regla legal colombiana:
      - Lubricantes / Aceites / Grasas / Hidráulicos / ATF -> 0% (Sin IVA / Excluido)
      - Filtros / Repuestos / Servicios -> 19% (IVA General)
    """
    products = db.query(ProductProduct).filter(ProductProduct.active == True).all()
    exempt_count = 0
    taxed_count = 0
    for prod in products:
        if _is_lubricant_product(prod):
            prod.default_tax_percent = 0.0
            exempt_count += 1
        else:
            prod.default_tax_percent = 19.0
            taxed_count += 1
    db.commit()
    return {
        "success": True,
        "exempt_count": exempt_count,
        "taxed_count": taxed_count,
        "message": f"Clasificación aplicada: {exempt_count} lubricantes sin IVA (0%) y {taxed_count} filtros/servicios con IVA (19%).",
    }


@router.delete("/products/{product_id}")
def delete_product(
    product_id: int,
    db: Session = Depends(get_db),
    _user=Depends(get_current_user),
):
    prod = db.query(ProductProduct).filter(ProductProduct.id == product_id).first()
    if not prod:
        raise HTTPException(status_code=404, detail="Producto no encontrado")
    prod.active = False
    db.commit()
    return {"ok": True, "message": "Producto eliminado del inventario", "id": product_id}


# --- REMISIONES / PICKINGS (ENTREGAS Y RECEPCIONES) ---
@router.get("/pickings", response_model=List[StockPickingOut])
def list_pickings(
    picking_type: Optional[str] = Query(None),
    state: Optional[str] = Query(None),
    origin: Optional[str] = Query(None),
    db: Session = Depends(get_db)
):
    query = db.query(StockPicking)
    if picking_type:
        query = query.filter(StockPicking.picking_type == picking_type)
    if state:
        query = query.filter(StockPicking.state == state)
    if origin:
        query = query.filter(StockPicking.origin == origin)
    return query.order_by(StockPicking.id.desc()).all()


@router.get("/pickings/{picking_id}", response_model=StockPickingOut)
def get_picking(picking_id: int, db: Session = Depends(get_db)):
    picking = db.query(StockPicking).filter(StockPicking.id == picking_id).first()
    if not picking:
        raise HTTPException(status_code=404, detail="Remisión no encontrada")
    return picking


@router.post("/pickings/{picking_id}/validate", response_model=StockPickingOut)
def validate_picking(picking_id: int, db: Session = Depends(get_db)):
    """Valida la entrega o recepción, descontando o sumando stock de los productos."""
    picking = db.query(StockPicking).filter(StockPicking.id == picking_id).first()
    if not picking:
        raise HTTPException(status_code=404, detail="Remisión no encontrada")
    if picking.state == "done":
        raise HTTPException(status_code=400, detail="La remisión ya ha sido validada")

    for move in picking.move_lines:
        move.quantity_done = move.product_uom_qty
        move.state = "done"
        
        # Descontar si es salida (entrega) o aumentar si es entrada (recepción)
        product = db.query(ProductProduct).filter(ProductProduct.id == move.product_id).first()
        if product and product.type == "product":
            if picking.picking_type == "outgoing":
                product.qty_available -= move.quantity_done
            elif picking.picking_type == "incoming":
                product.qty_available += move.quantity_done

    picking.state = "done"
    picking.date_done = datetime.utcnow()

    # Si proviene de una orden de venta, actualizar estado de entrega
    if picking.origin:
        so = db.query(SaleOrder).filter(SaleOrder.name == picking.origin).first()
        if so:
            so.delivery_status = "delivered"
            for sol in so.order_lines:
                sol.qty_delivered = sol.product_uom_qty

    db.commit()
    db.refresh(picking)
    return picking
