"""
Servicio de importación masiva desde Excel (.xlsx) o CSV para migración desde
Siigo, Alegra, FacturaTech u hojas de cálculo propias.

Soporta:
  - Contactos (Clientes y Proveedores): deduplicación por NIT/CC o correo.
  - Productos e Inventario: deduplicación por SKU (default_code) o nombre exacto,
    con detección automática de IVA 0% para lubricantes cuando la columna IVA viene vacía.
"""
import csv
import io
import re
import unicodedata
from typing import Any, Dict, List, Optional, Tuple

from openpyxl import Workbook, load_workbook
from openpyxl.styles import Alignment, Font, PatternFill
from sqlalchemy.orm import Session

from backend.app.models.models import ProductProduct, ResPartner

LUBRICANT_KEYWORDS = (
    "aceite", "lubricante", "grasa", "hidraul",
    "transmisi", "atf", "valvulina", "refrigerante",
)


def _norm_header(raw: Any) -> str:
    text = str(raw or "").strip().lower()
    text = unicodedata.normalize("NFD", text)
    text = "".join(ch for ch in text if unicodedata.category(ch) != "Mn")
    text = re.sub(r"[^a-z0-9]+", "_", text).strip("_")
    return text


def _pick(row: Dict[str, Any], aliases: Tuple[str, ...]) -> Any:
    for key in aliases:
        if key in row and row[key] is not None and str(row[key]).strip() != "":
            return row[key]
    return None


def _parse_number(val: Any, default: float = 0.0) -> float:
    if val is None or val == "":
        return default
    if isinstance(val, (int, float)):
        return float(val)
    s = str(val).strip()
    s = re.sub(r"[^\d,.\-]", "", s)
    if not s:
        return default
    # Formato colombiano: "32.000,50" o "32.000"
    if "," in s and "." in s:
        if s.rfind(",") > s.rfind("."):
            s = s.replace(".", "").replace(",", ".")
        else:
            s = s.replace(",", "")
    elif "," in s:
        parts = s.split(",")
        if len(parts) == 2 and len(parts[1]) <= 2:
            s = s.replace(",", ".")
        else:
            s = s.replace(",", "")
    elif s.count(".") > 1:
        s = s.replace(".", "")
    elif "." in s:
        parts = s.split(".")
        if len(parts) == 2 and len(parts[1]) == 3:
            s = s.replace(".", "")
    try:
        return float(s)
    except ValueError:
        return default


def _parse_bool_flag(val: Any, default: bool = False) -> bool:
    if val is None or str(val).strip() == "":
        return default
    s = _norm_header(val)
    if s in ("1", "si", "s", "yes", "y", "true", "verdadero", "x", "activo"):
        return True
    if s in ("0", "no", "n", "false", "falso"):
        return False
    return default


def _read_tabular_rows(file_bytes: bytes, filename: str) -> List[Dict[str, Any]]:
    fname = (filename or "").lower()
    if fname.endswith(".xlsx") or fname.endswith(".xlsm"):
        wb = load_workbook(io.BytesIO(file_bytes), data_only=True, read_only=True)
        ws = wb.active
        raw_rows = list(ws.iter_rows(values_only=True))
        wb.close()
        if not raw_rows:
            return []
        headers = [_norm_header(h) for h in raw_rows[0]]
        result = []
        for r in raw_rows[1:]:
            if not any(cell is not None and str(cell).strip() != "" for cell in r):
                continue
            row_dict = {headers[i]: r[i] for i in range(min(len(headers), len(r))) if headers[i]}
            result.append(row_dict)
        return result

    if fname.endswith(".csv") or fname.endswith(".txt"):
        text = None
        for enc in ("utf-8-sig", "utf-8", "latin-1"):
            try:
                text = file_bytes.decode(enc)
                break
            except UnicodeDecodeError:
                continue
        if text is None:
            raise ValueError("No se pudo leer la codificación del archivo CSV.")
        first_line = text.splitlines()[0] if text.splitlines() else ""
        delimiter = ";" if first_line.count(";") > first_line.count(",") else ","
        reader = csv.DictReader(io.StringIO(text), delimiter=delimiter)
        result = []
        for r in reader:
            cleaned = {_norm_header(k): v for k, v in r.items() if k is not None}
            if any(v is not None and str(v).strip() != "" for v in cleaned.values()):
                result.append(cleaned)
        return result

    raise ValueError("Formato no soportado. Sube un archivo Excel (.xlsx) o CSV (.csv).")


def _build_template_xlsx(title: str, headers: List[str], examples: List[List[Any]]) -> bytes:
    wb = Workbook()
    ws = wb.active
    ws.title = title

    header_fill = PatternFill(start_color="0C1A35", end_color="0C1A35", fill_type="solid")
    header_font = Font(color="FFFFFF", bold=True, size=10)

    ws.append(headers)
    for col_idx in range(1, len(headers) + 1):
        cell = ws.cell(row=1, column=col_idx)
        cell.fill = header_fill
        cell.font = header_font
        cell.alignment = Alignment(horizontal="center", vertical="center")
        ws.column_dimensions[cell.column_letter].width = max(16, len(headers[col_idx - 1]) + 4)

    for ex in examples:
        ws.append(ex)

    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def build_contacts_template_xlsx() -> bytes:
    headers = [
        "Nombre",
        "NIT",
        "Correo",
        "Telefono",
        "Direccion",
        "Ciudad",
        "Es Empresa",
        "Es Cliente",
        "Es Proveedor",
    ]
    examples = [
        ["Lubricantes del Norte S.A.S.", "900123456-7", "compras@lubrinorte.co", "3150001122", "Cra 15 # 22-45", "Bucaramanga", "Si", "Si", "No"],
        ["Distribuidora Mobil Colombia", "860000111-2", "ventas@dismobil.co", "6015551234", "Calle 100 # 15-20", "Bogotá", "Si", "No", "Si"],
        ["Carlos Pérez", "1098765432", "carlos@correo.com", "3102223344", "Av. Quebradaseca # 30-10", "Bucaramanga", "No", "Si", "No"],
    ]
    return _build_template_xlsx("Contactos", headers, examples)


def build_products_template_xlsx() -> bytes:
    headers = [
        "Codigo",
        "Nombre",
        "Presentacion",
        "Precio Venta",
        "Costo",
        "IVA",
        "Stock",
        "Tipo",
        "Descripcion",
    ]
    examples = [
        ["MOB-15W40-1/4", "ACEITE MOBIL DELVAC 15W40 1/4", "Cuarto (946 ml)", 32000, 22000, 0, 24, "product", "Lubricante motor diésel (0% IVA por ley)"],
        ["FLT-WIX-51515", "Filtro de Aceite WIX 51515", "Unidad", 28000, 17500, 19, 15, "product", "Filtro de aceite roscado"],
        ["SRV-CAMBIO-01", "Servicio cambio de aceite", "Servicio", 25000, 0, 19, 0, "service", "Mano de obra cambio de aceite"],
    ]
    return _build_template_xlsx("Productos", headers, examples)


def export_products_to_xlsx(db: Session) -> bytes:
    """Exporta todo el inventario activo real a Excel (.xlsx) compatible con el importador."""
    headers = [
        "Codigo",
        "Nombre",
        "Presentacion",
        "Precio Venta",
        "Costo",
        "IVA",
        "Stock",
        "Tipo",
        "Descripcion",
    ]
    products = (
        db.query(ProductProduct)
        .filter(ProductProduct.active == True)
        .order_by(ProductProduct.name.asc())
        .all()
    )
    rows = [
        [
            p.default_code or "",
            p.name or "",
            p.uom_name or "Unidades",
            float(p.list_price or 0),
            float(p.standard_price or 0),
            float(p.default_tax_percent if p.default_tax_percent is not None else 0),
            float(p.qty_available or 0),
            p.type or "product",
            p.description or "",
        ]
        for p in products
    ]
    return _build_template_xlsx("Inventario", headers, rows)


def import_contacts_from_file(db: Session, file_bytes: bytes, filename: str) -> Dict[str, Any]:
    rows = _read_tabular_rows(file_bytes, filename)
    if not rows:
        raise ValueError("El archivo está vacío o no contiene filas con datos.")

    created = 0
    updated = 0
    skipped = 0
    errors: List[str] = []

    for idx, row in enumerate(rows, start=2):
        name = _pick(row, ("nombre", "razon_social", "name", "cliente", "proveedor", "tercero", "nombre_tercero"))
        if not name:
            skipped += 1
            errors.append(f"Fila {idx}: falta el nombre o razón social.")
            continue
        name = str(name).strip()

        vat_raw = _pick(row, ("nit", "identificacion", "vat", "documento", "cedula", "cc_nit", "numero_identificacion"))
        vat = str(vat_raw).strip() if vat_raw is not None else None
        email_raw = _pick(row, ("correo", "email", "correo_electronico", "e_mail"))
        email = str(email_raw).strip() if email_raw is not None else None
        phone_raw = _pick(row, ("telefono", "celular", "phone", "movil", "tel"))
        phone = str(phone_raw).strip() if phone_raw is not None else None
        street_raw = _pick(row, ("direccion", "street", "dir"))
        street = str(street_raw).strip() if street_raw is not None else None
        city_raw = _pick(row, ("ciudad", "city", "municipio"))
        city = str(city_raw).strip() if city_raw is not None else None

        is_company = _parse_bool_flag(_pick(row, ("es_empresa", "is_company", "empresa", "persona_juridica")), default=bool(vat and "-" in vat))
        type_raw = _norm_header(_pick(row, ("tipo", "tipo_tercero", "rol")) or "")
        is_customer_raw = _pick(row, ("es_cliente", "is_customer", "cliente_flag"))
        is_supplier_raw = _pick(row, ("es_proveedor", "is_supplier", "proveedor_flag"))

        if is_customer_raw is not None or is_supplier_raw is not None:
            is_customer = _parse_bool_flag(is_customer_raw, default=False)
            is_supplier = _parse_bool_flag(is_supplier_raw, default=False)
        elif "proveedor" in type_raw and "cliente" not in type_raw:
            is_customer, is_supplier = False, True
        elif "ambos" in type_raw or ("cliente" in type_raw and "proveedor" in type_raw):
            is_customer, is_supplier = True, True
        else:
            is_customer, is_supplier = True, False

        existing: Optional[ResPartner] = None
        if vat:
            existing = db.query(ResPartner).filter(ResPartner.vat == vat).first()
        if not existing and email:
            existing = db.query(ResPartner).filter(ResPartner.email == email).first()

        if existing:
            existing.name = name
            if vat:
                existing.vat = vat
            if email:
                existing.email = email
            if phone:
                existing.phone = phone
            if street:
                existing.street = street
            if city:
                existing.city = city
            existing.is_company = is_company
            existing.is_customer = existing.is_customer or is_customer
            existing.is_supplier = existing.is_supplier or is_supplier
            existing.active = True
            updated += 1
        else:
            db.add(
                ResPartner(
                    name=name,
                    vat=vat,
                    email=email,
                    phone=phone,
                    street=street,
                    city=city,
                    is_company=is_company,
                    is_customer=is_customer,
                    is_supplier=is_supplier,
                    active=True,
                )
            )
            created += 1

    db.commit()
    return {
        "created": created,
        "updated": updated,
        "skipped": skipped,
        "total_rows": len(rows),
        "errors": errors[:20],
    }


def _auto_tax_for_product(name: str, code: str, ptype: str) -> float:
    name_low = (name or "").lower()
    code_low = (code or "").lower()
    if ptype == "service" or "filtro" in name_low or "servicio" in name_low or code_low.startswith(("flt-", "srv-")):
        return 19.0
    if any(k in name_low for k in LUBRICANT_KEYWORDS) or code_low.startswith(("lub-", "grs-", "atf")):
        return 0.0
    return 19.0


def import_products_from_file(db: Session, file_bytes: bytes, filename: str) -> Dict[str, Any]:
    rows = _read_tabular_rows(file_bytes, filename)
    if not rows:
        raise ValueError("El archivo está vacío o no contiene filas con datos.")

    created = 0
    updated = 0
    skipped = 0
    errors: List[str] = []

    for idx, row in enumerate(rows, start=2):
        name = _pick(row, ("nombre", "producto", "name", "descripcion_corta", "referencia_nombre", "articulo"))
        if not name:
            skipped += 1
            errors.append(f"Fila {idx}: falta el nombre del producto.")
            continue
        name = str(name).strip()

        code_raw = _pick(row, ("codigo", "sku", "default_code", "referencia", "ref", "codigo_interno"))
        code = str(code_raw).strip() if code_raw is not None else None
        uom_raw = _pick(row, ("presentacion", "unidad", "uom_name", "uom", "unidad_medida"))
        uom = str(uom_raw).strip() if uom_raw is not None else "Unidad"
        list_price = max(0.0, _parse_number(_pick(row, ("precio_venta", "precio", "list_price", "valor_venta", "pvp")), 0.0))
        standard_price = max(0.0, _parse_number(_pick(row, ("costo", "coste", "standard_price", "precio_compra", "costo_unitario")), 0.0))
        stock_qty = max(0.0, _parse_number(_pick(row, ("stock", "cantidad", "qty_available", "existencia", "existencias", "inventario")), 0.0))
        desc_raw = _pick(row, ("descripcion", "description", "observaciones", "detalle"))
        description = str(desc_raw).strip() if desc_raw is not None else None

        type_raw = _norm_header(_pick(row, ("tipo", "type")) or "")
        ptype = "service" if "serv" in type_raw else "product"

        tax_raw = _pick(row, ("iva", "impuesto", "tax", "default_tax_percent", "tarifa_iva", "porcentaje_iva"))
        if tax_raw is None or str(tax_raw).strip() == "":
            tax_percent = _auto_tax_for_product(name, code or "", ptype)
        else:
            tax_percent = _parse_number(tax_raw, 0.0)
            if 0 < tax_percent < 1:
                tax_percent = round(tax_percent * 100, 2)  # Ej: 0.19 en Excel -> 19

        existing: Optional[ProductProduct] = None
        if code:
            existing = db.query(ProductProduct).filter(ProductProduct.default_code == code).first()
        if not existing:
            existing = db.query(ProductProduct).filter(ProductProduct.name == name).first()

        if existing:
            existing.name = name
            if code:
                existing.default_code = code
            existing.type = ptype
            existing.uom_name = uom
            existing.list_price = list_price
            existing.standard_price = standard_price
            existing.qty_available = stock_qty
            existing.default_tax_percent = tax_percent
            if description:
                existing.description = description
            existing.active = True
            updated += 1
        else:
            db.add(
                ProductProduct(
                    name=name,
                    default_code=code,
                    type=ptype,
                    uom_name=uom,
                    list_price=list_price,
                    standard_price=standard_price,
                    qty_available=stock_qty,
                    default_tax_percent=tax_percent,
                    description=description,
                    active=True,
                )
            )
            created += 1

    db.commit()
    return {
        "created": created,
        "updated": updated,
        "skipped": skipped,
        "total_rows": len(rows),
        "errors": errors[:20],
    }
