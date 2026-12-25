from typing import List, Optional
from fastapi import APIRouter, Depends, File, HTTPException, Query, Response, UploadFile
from sqlalchemy.orm import Session
from backend.app.core.auth import get_current_user, require_admin
from backend.app.core.database import get_db
from backend.app.models.models import ResPartner
from backend.app.schemas.schemas import PartnerCreate, PartnerOut
from backend.app.services.import_service import (
    build_contacts_template_xlsx,
    import_contacts_from_file,
)

router = APIRouter(prefix="/contacts", tags=["Contactos"])


@router.get("/", response_model=List[PartnerOut])
def list_partners(
    search: Optional[str] = Query(None),
    is_customer: Optional[bool] = Query(None),
    is_supplier: Optional[bool] = Query(None),
    db: Session = Depends(get_db)
):
    query = db.query(ResPartner).filter(ResPartner.active == True)
    if search:
        query = query.filter(ResPartner.name.ilike(f"%{search}%") | ResPartner.email.ilike(f"%{search}%") | ResPartner.vat.ilike(f"%{search}%"))
    if is_customer is not None:
        query = query.filter(ResPartner.is_customer == is_customer)
    if is_supplier is not None:
        query = query.filter(ResPartner.is_supplier == is_supplier)
    return query.order_by(ResPartner.name.asc()).all()


@router.get("/import-template")
def download_contacts_import_template():
    """Descarga una plantilla Excel (.xlsx) lista para importar clientes y proveedores."""
    content = build_contacts_template_xlsx()
    return Response(
        content=content,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": 'attachment; filename="Plantilla_Contactos_ERP.xlsx"'},
    )


@router.post("/import")
async def import_contacts(
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    _admin=Depends(require_admin),
):
    """Importa clientes y proveedores masivamente desde Excel (.xlsx) o CSV (.csv)."""
    file_bytes = await file.read()
    if not file_bytes:
        raise HTTPException(status_code=400, detail="El archivo está vacío.")
    try:
        return import_contacts_from_file(db, file_bytes, file.filename or "contactos.xlsx")
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Error procesando archivo: {str(e)}")


@router.get("/{partner_id}", response_model=PartnerOut)
def get_partner(partner_id: int, db: Session = Depends(get_db)):
    partner = db.query(ResPartner).filter(ResPartner.id == partner_id).first()
    if not partner:
        raise HTTPException(status_code=404, detail="Contacto no encontrado")
    return partner


@router.post("/", response_model=PartnerOut)
def create_partner(partner_in: PartnerCreate, db: Session = Depends(get_db)):
    partner = ResPartner(**partner_in.model_dump())
    db.add(partner)
    db.commit()
    db.refresh(partner)
    return partner


@router.put("/{partner_id}", response_model=PartnerOut)
def update_partner(partner_id: int, partner_in: PartnerCreate, db: Session = Depends(get_db)):
    partner = db.query(ResPartner).filter(ResPartner.id == partner_id).first()
    if not partner:
        raise HTTPException(status_code=404, detail="Contacto no encontrado")
    for key, value in partner_in.model_dump().items():
        setattr(partner, key, value)
    db.commit()
    db.refresh(partner)
    return partner


@router.delete("/{partner_id}")
def delete_partner(
    partner_id: int,
    db: Session = Depends(get_db),
    _user=Depends(get_current_user),
):
    partner = db.query(ResPartner).filter(ResPartner.id == partner_id).first()
    if not partner:
        raise HTTPException(status_code=404, detail="Contacto no encontrado")
    partner.active = False
    db.commit()
    return {"message": "Contacto archivado correctamente"}
