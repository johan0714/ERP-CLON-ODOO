import base64
from datetime import date, datetime, timedelta
from typing import List, Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Response, UploadFile
from sqlalchemy.orm import Session

from backend.app.core.auth import get_current_user, require_admin
from backend.app.core.crypto import encrypt_secret
from backend.app.core.database import get_db
from backend.app.models.models import (
    AccountMove,
    AccountMoveLine,
    AccountPayment,
    DianConfig,
    IrSequence,
    ProductProduct,
    ResPartner,
    SaleOrder,
    StockMove,
    StockPicking,
)
from backend.app.schemas.schemas import (
    AccountMoveCreate,
    AccountMoveOut,
    AccountPaymentCreate,
    AccountPaymentOut,
    CreditDebitNoteCreate,
    DianConfigIn,
    DianConfigOut,
    DianInvoiceStampOut,
    SendInvoiceEmailIn,
    SmtpConfigIn,
)
from backend.app.services.dian_service import (
    calculate_dian_dv,
    clean_nit,
    emit_document_to_dian,
    get_or_create_dian_config,
    inspect_p12_certificate,
    query_dian_status,
    test_dian_readiness,
)
from backend.app.services.email_service import (
    send_electronic_invoice_email,
    test_smtp_connection,
)
from backend.app.services.invoice_pdf_service import (
    build_client_delivery_zip,
    generate_customer_statement_pdf_bytes,
    generate_invoice_pdf_bytes,
    generate_payment_receipt_pdf_bytes,
    generate_payment_slip_ticket_80mm,
    generate_pos_ticket_pdf_bytes,
    generate_qr_png_bytes,
)
from backend.app.services.dian_reports_service import (
    build_accounting_report_csv,
    build_accounting_report_xlsx,
    get_customer_receivables,
    get_habilitacion_progress,
    validate_invoice_preflight,
)

router = APIRouter(prefix="/invoicing", tags=["Facturación Electrónica DIAN"])


def _serialize_dian_config(config: DianConfig) -> DianConfigOut:
    if not config.operation_mode:
        config.operation_mode = "simulation"
    if not config.provider:
        config.provider = "dian_direct"
    out = DianConfigOut.model_validate(config)
    out.has_certificate = bool(config.cert_p12_base64)
    out.has_logo = bool(config.company_logo_base64)
    out.has_smtp_password = bool(config.smtp_password)
    # No exponer contraseñas ni PIN en claro al navegador (evita además autocompletado de Chrome)
    out.smtp_password = ""
    out.software_pin = ""
    # Limpiar autocompletado accidental de login ERP
    if (out.smtp_user or "").strip().lower() in ("admin@empresa.com", "empleado@empresa.com"):
        out.smtp_user = ""
    return out


# ==============================================================================
# CONFIGURACIÓN DIAN SOFTWARE PROPIO, CERTIFICADO .P12 Y SMTP
# ==============================================================================

@router.get("/dian/config", response_model=DianConfigOut)
def get_dian_configuration(
    db: Session = Depends(get_db),
    _user=Depends(get_current_user),
):
    """Obtiene la configuración actual de Facturación Electrónica DIAN (Software Propio)."""
    config = get_or_create_dian_config(db)
    return _serialize_dian_config(config)


@router.post("/dian/config", response_model=DianConfigOut)
def update_dian_configuration(
    config_in: DianConfigIn,
    db: Session = Depends(get_db),
    _admin=Depends(require_admin),
):
    """Actualiza datos fiscales, resolución DIAN, credenciales Software Propio y correo SMTP."""
    config = get_or_create_dian_config(db)

    nit_clean, dv_calc = clean_nit(config_in.company_nit)
    config.provider = config_in.provider or "dian_direct"
    config.operation_mode = config_in.operation_mode or "simulation"
    config.is_sandbox = config.operation_mode != "produccion"

    config.company_nit = nit_clean
    config.company_dv = (config_in.company_dv or "").strip() or dv_calc
    config.company_name = config_in.company_name or config.company_name
    config.company_trade_name = config_in.company_trade_name
    config.company_type_organization = config_in.company_type_organization or "1"
    config.company_type_regime = config_in.company_type_regime or "48"
    config.company_tax_level_code = config_in.company_tax_level_code or "O-48"
    config.company_address = config_in.company_address
    config.company_city_code = config_in.company_city_code or "68001"
    config.company_city_name = config_in.company_city_name or "Bucaramanga"
    config.company_department_code = config_in.company_department_code or "68"
    config.company_department_name = config_in.company_department_name or "Santander"
    config.company_email = config_in.company_email
    config.company_phone = config_in.company_phone
    config.company_merchant_registration = config_in.company_merchant_registration

    config.software_id = (config_in.software_id or "").strip() or None
    if config_in.software_pin is not None and config_in.software_pin.strip() != "":
        config.software_pin = encrypt_secret(config_in.software_pin.strip())
    config.test_set_id = (config_in.test_set_id or "").strip() or None

    config.resolution_number = config_in.resolution_number
    config.resolution_date = config_in.resolution_date
    config.resolution_date_from = config_in.resolution_date_from
    config.resolution_date_to = config_in.resolution_date_to
    config.resolution_prefix = (config_in.resolution_prefix or "SETP").strip().upper()
    config.resolution_from = config_in.resolution_from
    config.resolution_to = config_in.resolution_to
    config.resolution_current = config_in.resolution_current
    config.technical_key = (config_in.technical_key or "").strip() or None
    config.nc_prefix = (config_in.nc_prefix or "NC").strip().upper()
    config.nc_current = config_in.nc_current or 1
    config.nd_prefix = (config_in.nd_prefix or "ND").strip().upper()
    config.nd_current = config_in.nd_current or 1

    smtp_user_clean = (config_in.smtp_user or "").strip()
    if smtp_user_clean.lower() not in ("admin@empresa.com", "empleado@empresa.com"):
        config.smtp_host = (config_in.smtp_host or "").strip() or config.smtp_host
        config.smtp_port = config_in.smtp_port or config.smtp_port or 587
        if smtp_user_clean:
            config.smtp_user = smtp_user_clean
        if config_in.smtp_password is not None and config_in.smtp_password.strip() != "":
            config.smtp_password = encrypt_secret(config_in.smtp_password.replace(" ", ""))
        if config_in.smtp_from_name is not None:
            config.smtp_from_name = config_in.smtp_from_name.strip() or None
        config.smtp_use_tls = bool(config_in.smtp_use_tls)
    if config_in.default_tax_percent is not None:
        config.default_tax_percent = float(config_in.default_tax_percent)
    config.bank_info = (config_in.bank_info or "").strip() or None
    config.invoice_footer_note = (config_in.invoice_footer_note or "").strip() or None

    config.updated_at = datetime.utcnow()
    db.commit()
    db.refresh(config)
    return _serialize_dian_config(config)


@router.post("/dian/smtp", response_model=DianConfigOut)
def update_smtp_configuration(
    smtp_in: SmtpConfigIn,
    db: Session = Depends(get_db),
    _admin=Depends(require_admin),
):
    """Actualiza ÚNICAMENTE la configuración de correo SMTP sin tocar Empresa/NIT/Resolución."""
    smtp_user = (smtp_in.smtp_user or "").strip()
    if smtp_user.lower() in ("admin@empresa.com", "empleado@empresa.com"):
        raise HTTPException(
            status_code=400,
            detail="El navegador autocompletó el usuario del ERP (admin@empresa.com). Escribe tu correo real de Gmail/Outlook.",
        )

    config = get_or_create_dian_config(db)
    config.smtp_host = (smtp_in.smtp_host or "").strip() or None
    config.smtp_port = smtp_in.smtp_port or 587
    config.smtp_user = smtp_user or None
    if smtp_in.smtp_password is not None and smtp_in.smtp_password.strip() != "":
        config.smtp_password = encrypt_secret(smtp_in.smtp_password.replace(" ", ""))
    config.smtp_from_name = (smtp_in.smtp_from_name or "").strip() or None
    config.smtp_use_tls = bool(smtp_in.smtp_use_tls)
    config.updated_at = datetime.utcnow()
    db.commit()
    db.refresh(config)
    return _serialize_dian_config(config)


@router.post("/dian/upload-certificate")
async def upload_dian_certificate(
    file: UploadFile = File(...),
    password: str = Form(""),
    db: Session = Depends(get_db),
    _admin=Depends(require_admin),
):
    """Carga y valida el certificado digital .p12 / .pfx para firma electrónica XAdES-EPES."""
    if not file.filename or not file.filename.lower().endswith((".p12", ".pfx")):
        raise HTTPException(status_code=400, detail="El archivo debe tener extensión .p12 o .pfx")

    p12_bytes = await file.read()
    if not p12_bytes:
        raise HTTPException(status_code=400, detail="El archivo de certificado está vacío")

    try:
        info = inspect_p12_certificate(p12_bytes, password)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))

    config = get_or_create_dian_config(db)
    config.cert_filename = file.filename
    config.cert_p12_base64 = encrypt_secret(base64.b64encode(p12_bytes).decode("ascii"))
    config.cert_password = encrypt_secret(password) if password else ""
    config.cert_subject = info["subject"]
    config.cert_issuer = info["issuer"]
    config.cert_valid_until = info["valid_until"]
    config.updated_at = datetime.utcnow()
    db.commit()
    db.refresh(config)

    return {
        "success": True,
        "message": "Certificado digital validado y guardado correctamente."
        + (" (Advertencia: el certificado figura vencido)" if info["expired"] else ""),
        "certificate": info,
        "config": _serialize_dian_config(config),
    }


@router.delete("/dian/certificate")
def delete_dian_certificate(db: Session = Depends(get_db), _admin=Depends(require_admin)):
    """Elimina el certificado digital cargado."""
    config = get_or_create_dian_config(db)
    config.cert_filename = None
    config.cert_p12_base64 = None
    config.cert_password = None
    config.cert_subject = None
    config.cert_issuer = None
    config.cert_valid_until = None
    config.updated_at = datetime.utcnow()
    db.commit()
    return {"success": True, "message": "Certificado digital eliminado."}


@router.post("/dian/test-connection")
def test_dian_connection(db: Session = Depends(get_db)):
    """Verifica el estado de preparación y conectividad directa con Web Services DIAN."""
    config = get_or_create_dian_config(db)
    return test_dian_readiness(config)


@router.post("/dian/test-smtp")
def test_dian_smtp(db: Session = Depends(get_db)):
    """Prueba la conexión SMTP configurada para el envío de facturas electrónicas."""
    config = get_or_create_dian_config(db)
    return test_smtp_connection(config)


@router.get("/dian/calculate-dv/{nit}")
def get_nit_dv(nit: str):
    """Calcula el Dígito de Verificación (DV) oficial DIAN para un NIT."""
    nit_clean, dv = clean_nit(nit)
    return {"nit": nit_clean, "dv": dv}


@router.get("/dian/habilitacion-progress")
def get_dian_habilitacion_progress(db: Session = Depends(get_db)):
    """Retorna el avance del Set de Pruebas DIAN (8 Facturas + 1 Nota Crédito + 1 Nota Débito)."""
    config = get_or_create_dian_config(db)
    return get_habilitacion_progress(db, config)


@router.post("/dian/upload-logo")
async def upload_company_logo(file: UploadFile = File(...), db: Session = Depends(get_db)):
    """Carga el logo de la empresa (PNG/JPG/WEBP) para la Representación Gráfica PDF."""
    allowed = (".png", ".jpg", ".jpeg", ".webp")
    if not file.filename or not file.filename.lower().endswith(allowed):
        raise HTTPException(status_code=400, detail="El logo debe ser una imagen PNG, JPG o WEBP")

    raw = await file.read()
    if not raw:
        raise HTTPException(status_code=400, detail="El archivo está vacío")
    if len(raw) > 2 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="El logo no debe superar 2 MB")

    config = get_or_create_dian_config(db)
    config.company_logo_base64 = base64.b64encode(raw).decode("ascii")
    config.company_logo_mime = file.content_type or "image/png"
    config.updated_at = datetime.utcnow()
    db.commit()
    db.refresh(config)

    return {
        "success": True,
        "message": "Logo de empresa guardado correctamente. Ya aparecerá en tus PDFs de factura.",
        "config": _serialize_dian_config(config),
    }


@router.get("/dian/logo")
def get_company_logo(db: Session = Depends(get_db)):
    """Retorna la imagen del logo configurado para previsualización."""
    config = get_or_create_dian_config(db)
    if not config.company_logo_base64:
        raise HTTPException(status_code=404, detail="No hay logo cargado")
    raw = base64.b64decode(config.company_logo_base64)
    return Response(content=raw, media_type=config.company_logo_mime or "image/png")


@router.delete("/dian/logo")
def delete_company_logo(
    db: Session = Depends(get_db),
    _admin=Depends(require_admin),
):
    """Elimina el logo de la empresa."""
    config = get_or_create_dian_config(db)
    config.company_logo_base64 = None
    config.company_logo_mime = None
    config.updated_at = datetime.utcnow()
    db.commit()
    return {"success": True, "message": "Logo eliminado."}


@router.get("/reports/export")
def export_accounting_report(
    format: str = Query("xlsx"),
    date_from: Optional[date] = Query(None),
    date_to: Optional[date] = Query(None),
    move_type: str = Query("all"),
    db: Session = Depends(get_db),
):
    """Exporta el Libro Auxiliar de Facturación DIAN en Excel (.xlsx) o CSV para el contador."""
    config = get_or_create_dian_config(db)
    suffix = f"{date_from or 'inicio'}_a_{date_to or date.today()}"
    if format.lower() == "csv":
        data = build_accounting_report_csv(db, date_from=date_from, date_to=date_to, move_type=move_type)
        return Response(
            content=data,
            media_type="text/csv; charset=utf-8",
            headers={"Content-Disposition": f'attachment; filename="Libro_Facturacion_DIAN_{suffix}.csv"'},
        )
    data = build_accounting_report_xlsx(db, config, date_from=date_from, date_to=date_to, move_type=move_type)
    return Response(
        content=data,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="Libro_Facturacion_DIAN_{suffix}.xlsx"'},
    )


@router.get("/reports/receivables")
def list_customer_receivables(db: Session = Depends(get_db)):
    """Cartera por Cliente (CxC): agrupa facturas pendientes y calcula saldos al día y en mora."""
    return get_customer_receivables(db)


@router.get("/reports/receivables/{partner_id}/pdf")
def get_customer_statement_pdf(partner_id: int, db: Session = Depends(get_db)):
    """Genera el Estado de Cuenta / Cartera PDF de un cliente."""
    data = get_customer_receivables(db, partner_id=partner_id)
    if not data["customers"]:
        raise HTTPException(status_code=404, detail="Este cliente no tiene cartera pendiente de cobro")
    config = get_or_create_dian_config(db)
    cust = data["customers"][0]
    pdf_bytes = generate_customer_statement_pdf_bytes(config, cust, data["as_of_date"])
    safe_name = (cust["partner_name"] or "Cliente").replace(" ", "_")[:32]
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'inline; filename="Estado_Cuenta_{safe_name}.pdf"'},
    )


def _apply_purchase_stock_entry(db: Session, move: AccountMove, update_cost: bool = True):
    """Al publicar una factura de compra (in_invoice), suma stock al inventario y crea Remisión de Entrada."""
    if move.move_type != "in_invoice":
        return
    # Evitar duplicar entrada si ya existe remisión para esta compra
    existing_pick = db.query(StockPicking).filter(StockPicking.origin == move.name, StockPicking.picking_type == "incoming").first()
    if existing_pick:
        return

    storable_lines = []
    for line in move.invoice_lines:
        if line.product_id:
            prod = db.query(ProductProduct).filter(ProductProduct.id == line.product_id).first()
            if prod and prod.type == "product":
                storable_lines.append((line, prod))

    if not storable_lines:
        return

    pick_name = IrSequence.get_next(db, "stock.picking.in")
    picking = StockPicking(
        name=pick_name,
        partner_id=move.partner_id,
        picking_type="incoming",
        origin=move.name,
        state="done",
        date_done=datetime.utcnow(),
        note=f"Entrada automática por compra {move.name}" + (f" (Fact. Prov. {move.invoice_origin})" if move.invoice_origin else ""),
    )
    db.add(picking)
    db.flush()

    for line, prod in storable_lines:
        prod.qty_available = round(float(prod.qty_available or 0.0) + float(line.quantity or 0.0), 4)
        if update_cost and (line.price_unit or 0) > 0:
            prod.standard_price = float(line.price_unit)
        db.add(StockMove(
            picking_id=picking.id,
            product_id=prod.id,
            name=line.name,
            uom_name=line.uom_name or prod.uom_name or "Unidades",
            product_uom_qty=float(line.quantity or 0.0),
            quantity_done=float(line.quantity or 0.0),
            state="done",
        ))


def _apply_direct_sale_stock_exit(db: Session, move: AccountMove):
    """Al publicar una factura de venta directa (sin pedido previo), descuenta stock y crea Remisión de Salida."""
    if move.move_type != "out_invoice" or move.sale_order_id:
        return
    # Evitar duplicar salida si ya existe remisión para esta factura
    existing_pick = (
        db.query(StockPicking)
        .filter(StockPicking.origin == move.name, StockPicking.picking_type == "outgoing")
        .first()
    )
    if existing_pick:
        return

    storable_lines = []
    for line in move.invoice_lines:
        if line.product_id and float(line.quantity or 0.0) > 0:
            prod = db.query(ProductProduct).filter(ProductProduct.id == line.product_id).first()
            if prod and prod.type == "product":
                storable_lines.append((line, prod))

    if not storable_lines:
        return

    pick_name = IrSequence.get_next(db, "stock.picking.out")
    picking = StockPicking(
        name=pick_name,
        partner_id=move.partner_id,
        picking_type="outgoing",
        origin=move.name,
        state="done",
        date_done=datetime.utcnow(),
        note=f"Salida automática por factura directa {move.name}",
    )
    db.add(picking)
    db.flush()

    for line, prod in storable_lines:
        qty = float(line.quantity or 0.0)
        prod.qty_available = max(0.0, round(float(prod.qty_available or 0.0) - qty, 4))
        db.add(StockMove(
            picking_id=picking.id,
            product_id=prod.id,
            name=line.name,
            uom_name=line.uom_name or prod.uom_name or "Unidades",
            product_uom_qty=qty,
            quantity_done=qty,
            state="done",
        ))


# ==============================================================================
# CREACIÓN, LISTADO Y GESTIÓN DE FACTURAS, NOTAS CRÉDITO Y NOTAS DÉBITO
# ==============================================================================

@router.get("/", response_model=List[AccountMoveOut])
def list_invoices(
    state: Optional[str] = Query(None),
    payment_state: Optional[str] = Query(None),
    move_type: Optional[str] = Query("all"),
    search: Optional[str] = Query(None),
    db: Session = Depends(get_db),
):
    query = db.query(AccountMove)
    if move_type == "all":
        query = query.filter(AccountMove.move_type.in_(["out_invoice", "out_refund", "out_debit"]))
    elif move_type:
        query = query.filter(AccountMove.move_type == move_type)
    if state:
        query = query.filter(AccountMove.state == state)
    if payment_state:
        query = query.filter(AccountMove.payment_state == payment_state)
    if search:
        term = f"%{search}%"
        query = query.outerjoin(ResPartner, AccountMove.partner_id == ResPartner.id).filter(
            (AccountMove.name.ilike(term))
            | (ResPartner.name.ilike(term))
            | (ResPartner.vat.ilike(term))
        )
    return query.order_by(AccountMove.id.desc()).all()


@router.post("/", response_model=AccountMoveOut)
def create_direct_invoice(inv_in: AccountMoveCreate, db: Session = Depends(get_db)):
    """Crea una factura electrónica de venta directa (estilo Siigo, sin requerir pedido previo)."""
    partner = db.query(ResPartner).filter(ResPartner.id == inv_in.partner_id).first()
    if not partner:
        raise HTTPException(status_code=404, detail="Cliente no encontrado")
    if not inv_in.lines:
        raise HTTPException(status_code=400, detail="Debes agregar al menos una línea de producto o servicio")

    seq_code = "account.move.out"
    if inv_in.move_type == "out_refund":
        seq_code = "account.move.nc"
    elif inv_in.move_type == "out_debit":
        seq_code = "account.move.nd"
    elif inv_in.move_type == "in_invoice":
        seq_code = "account.move.in"
        seq_in = db.query(IrSequence).filter(IrSequence.code == seq_code).first()
        if not seq_in:
            db.add(IrSequence(code=seq_code, name="Facturas Proveedor", prefix="COMP-2026-", padding=4, next_number=1))
            db.commit()

    inv_name = IrSequence.get_next(db, seq_code)
    inv_date = inv_in.invoice_date or date.today()
    due_date = inv_in.invoice_date_due or (
        inv_date + timedelta(days=30) if inv_in.payment_form == "2" else inv_date
    )

    move = AccountMove(
        name=inv_name,
        move_type=inv_in.move_type or "out_invoice",
        partner_id=inv_in.partner_id,
        invoice_date=inv_date,
        invoice_date_due=due_date,
        state="posted" if inv_in.auto_post else "draft",
        payment_state="not_paid",
        payment_form=inv_in.payment_form or "1",
        payment_means_code=inv_in.payment_means_code or "10",
        invoice_origin=inv_in.invoice_origin,
        narration=inv_in.narration,
        amount_untaxed=0.0,
        amount_tax=0.0,
        amount_total=0.0,
        amount_residual=0.0,
    )
    db.add(move)
    db.flush()

    total_untaxed = 0.0
    total_tax = 0.0

    for line_in in inv_in.lines:
        prod = None
        if line_in.product_id:
            prod = db.query(ProductProduct).filter(ProductProduct.id == line_in.product_id).first()

        sub = round(float(line_in.quantity) * float(line_in.price_unit), 2)
        tax = round(sub * (float(line_in.tax_percent) / 100.0), 2)
        tot = round(sub + tax, 2)

        total_untaxed += sub
        total_tax += tax

        db.add(AccountMoveLine(
            move_id=move.id,
            product_id=prod.id if prod else None,
            name=line_in.name or (prod.name if prod else "Ítem de facturación"),
            uom_name=line_in.uom_name or (prod.uom_name if prod else "Unidades"),
            quantity=float(line_in.quantity),
            price_unit=float(line_in.price_unit),
            tax_percent=float(line_in.tax_percent),
            price_subtotal=sub,
            price_total=tot,
        ))

    move.amount_untaxed = round(total_untaxed, 2)
    move.amount_tax = round(total_tax, 2)
    move.amount_total = round(total_untaxed + total_tax, 2)
    move.amount_residual = 0.0 if move.move_type == "out_refund" else move.amount_total

    db.flush()
    if move.move_type == "in_invoice" and move.state == "posted":
        _apply_purchase_stock_entry(db, move, update_cost=inv_in.update_product_cost)
    elif move.move_type == "out_invoice" and not move.sale_order_id and move.state == "posted":
        _apply_direct_sale_stock_exit(db, move)

    db.commit()
    db.refresh(move)
    return move


@router.post("/{invoice_id}/credit-debit-note", response_model=AccountMoveOut)
def create_credit_or_debit_note(
    invoice_id: int,
    note_in: CreditDebitNoteCreate,
    db: Session = Depends(get_db),
):
    """Genera una Nota Crédito (out_refund) o Nota Débito (out_debit) electrónica vinculada a una factura."""
    origin = db.query(AccountMove).filter(AccountMove.id == invoice_id).first()
    if not origin:
        raise HTTPException(status_code=404, detail="Factura original no encontrada")
    if origin.move_type != "out_invoice":
        raise HTTPException(status_code=400, detail="Las notas crédito/débito solo pueden aplicarse a facturas de venta")
    if origin.state != "posted":
        raise HTTPException(status_code=400, detail="Solo puedes emitir notas sobre facturas publicadas")

    if note_in.note_type not in ("out_refund", "out_debit"):
        raise HTTPException(status_code=400, detail="note_type debe ser 'out_refund' (Nota Crédito) o 'out_debit' (Nota Débito)")

    is_nc = note_in.note_type == "out_refund"
    seq_code = "account.move.nc" if is_nc else "account.move.nd"
    seq = db.query(IrSequence).filter(IrSequence.code == seq_code).first()
    if not seq:
        seq = IrSequence(
            code=seq_code,
            name="Notas Crédito" if is_nc else "Notas Débito",
            prefix="NC-2026-" if is_nc else "ND-2026-",
            padding=4,
            next_number=1,
        )
        db.add(seq)
        db.commit()

    note_name = IrSequence.get_next(db, seq_code)
    orig_ref_num = origin.dian_stamp.dian_number if origin.dian_stamp and origin.dian_stamp.dian_number else origin.name

    note = AccountMove(
        name=note_name,
        move_type=note_in.note_type,
        partner_id=origin.partner_id,
        origin_invoice_id=origin.id,
        invoice_origin=orig_ref_num,
        invoice_date=date.today(),
        invoice_date_due=date.today(),
        state="posted" if note_in.auto_post else "draft",
        payment_state="paid" if is_nc else "not_paid",
        payment_form=origin.payment_form or "1",
        payment_means_code=origin.payment_means_code or "10",
        discrepancy_code=note_in.discrepancy_code,
        discrepancy_reason=note_in.discrepancy_reason,
        narration=f"{'Nota Crédito' if is_nc else 'Nota Débito'} aplicada a {orig_ref_num}: {note_in.discrepancy_reason}",
    )
    db.add(note)
    db.flush()

    source_lines = note_in.lines
    total_untaxed = 0.0
    total_tax = 0.0

    if source_lines:
        for l_in in source_lines:
            sub = round(float(l_in.quantity) * float(l_in.price_unit), 2)
            tax = round(sub * (float(l_in.tax_percent) / 100.0), 2)
            tot = round(sub + tax, 2)
            total_untaxed += sub
            total_tax += tax
            db.add(AccountMoveLine(
                move_id=note.id,
                product_id=l_in.product_id,
                name=l_in.name,
                uom_name=l_in.uom_name or "Unidades",
                quantity=float(l_in.quantity),
                price_unit=float(l_in.price_unit),
                tax_percent=float(l_in.tax_percent),
                price_subtotal=sub,
                price_total=tot,
            ))
    else:
        for ol in origin.invoice_lines:
            total_untaxed += float(ol.price_subtotal or 0.0)
            total_tax += round(float(ol.price_total or 0.0) - float(ol.price_subtotal or 0.0), 2)
            db.add(AccountMoveLine(
                move_id=note.id,
                product_id=ol.product_id,
                name=ol.name,
                uom_name=ol.uom_name or "Unidades",
                quantity=ol.quantity,
                price_unit=ol.price_unit,
                tax_percent=ol.tax_percent,
                price_subtotal=ol.price_subtotal,
                price_total=ol.price_total,
            ))

    note.amount_untaxed = round(total_untaxed, 2)
    note.amount_tax = round(total_tax, 2)
    note.amount_total = round(total_untaxed + total_tax, 2)
    note.amount_residual = 0.0 if is_nc else note.amount_total

    # Si es Nota Crédito por anulación total (código 2), ajustar saldo pendiente de factura original
    if is_nc and note_in.discrepancy_code == "2" and note.amount_total >= origin.amount_residual:
        origin.amount_residual = 0.0
        origin.payment_state = "paid"

    db.commit()
    db.refresh(note)
    return note


@router.get("/{invoice_id}", response_model=AccountMoveOut)
def get_invoice(invoice_id: int, db: Session = Depends(get_db)):
    inv = db.query(AccountMove).filter(AccountMove.id == invoice_id).first()
    if not inv:
        raise HTTPException(status_code=404, detail="Documento no encontrado")
    return inv


@router.post("/{invoice_id}/post", response_model=AccountMoveOut)
def post_invoice(invoice_id: int, db: Session = Depends(get_db)):
    """Publica / Confirma el documento (Factura, Nota Crédito o Nota Débito)."""
    inv = db.query(AccountMove).filter(AccountMove.id == invoice_id).first()
    if not inv:
        raise HTTPException(status_code=404, detail="Documento no encontrado")
    if inv.state == "posted":
        raise HTTPException(status_code=400, detail="El documento ya está publicado")

    inv.state = "posted"
    if not inv.invoice_date:
        inv.invoice_date = date.today()

    if inv.move_type == "in_invoice":
        _apply_purchase_stock_entry(db, inv, update_cost=True)
    elif inv.move_type == "out_invoice" and not inv.sale_order_id:
        _apply_direct_sale_stock_exit(db, inv)

    db.commit()
    db.refresh(inv)
    return inv


@router.post("/{invoice_id}/payments", response_model=AccountPaymentOut)
def register_payment(invoice_id: int, payment_in: AccountPaymentCreate, db: Session = Depends(get_db)):
    """Registra un pago parcial o total contra la factura."""
    inv = db.query(AccountMove).filter(AccountMove.id == invoice_id).first()
    if not inv:
        raise HTTPException(status_code=404, detail="Factura no encontrada")
    if inv.state != "posted":
        raise HTTPException(status_code=400, detail="Solo se pueden registrar pagos en facturas publicadas")
    if inv.payment_state == "paid":
        raise HTTPException(status_code=400, detail="Esta factura ya está completamente pagada")

    pay_name = IrSequence.get_next(db, "account.payment")
    payment = AccountPayment(
        name=pay_name,
        move_id=inv.id,
        partner_id=inv.partner_id,
        amount=payment_in.amount,
        payment_date=date.today(),
        payment_method=payment_in.payment_method,
        memo=payment_in.memo or f"Cobro de {inv.name}",
    )
    db.add(payment)

    new_residual = round(inv.amount_residual - payment_in.amount, 2)
    if new_residual <= 0.001:
        inv.amount_residual = 0.0
        inv.payment_state = "paid"
    else:
        inv.amount_residual = new_residual
        inv.payment_state = "partial"

    db.commit()
    db.refresh(payment)
    return payment


# ==============================================================================
# EMISIÓN ELECTRÓNICA DIAN, DESCARGAS (PDF, XML, ATTACHED, QR, ZIP) Y CORREO
# ==============================================================================

@router.get("/{invoice_id}/preflight")
def get_invoice_preflight(invoice_id: int, db: Session = Depends(get_db)):
    """Ejecuta validación fiscal Pre-DIAN (emisor, cliente, líneas, certificado y resolución)."""
    inv = db.query(AccountMove).filter(AccountMove.id == invoice_id).first()
    if not inv:
        raise HTTPException(status_code=404, detail="Documento no encontrado")
    config = get_or_create_dian_config(db)
    return validate_invoice_preflight(config, inv)


@router.post("/{invoice_id}/emit-dian", response_model=DianInvoiceStampOut)
def emit_invoice_dian(invoice_id: int, db: Session = Depends(get_db)):
    """Firma XAdES-EPES y emite el documento electrónico directamente a la DIAN (Software Propio)."""
    inv = db.query(AccountMove).filter(AccountMove.id == invoice_id).first()
    if not inv:
        raise HTTPException(status_code=404, detail="Documento no encontrado")
    if inv.state != "posted":
        raise HTTPException(status_code=400, detail="Solo se pueden emitir a la DIAN documentos en estado Publicado")

    try:
        stamp = emit_document_to_dian(db, inv)
        return stamp
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Error al emitir documento a la DIAN: {str(e)}")


@router.post("/{invoice_id}/dian-status")
def check_dian_status(invoice_id: int, db: Session = Depends(get_db)):
    """Consulta el estado actual de un documento emitido en el Web Service de la DIAN."""
    inv = db.query(AccountMove).filter(AccountMove.id == invoice_id).first()
    if not inv:
        raise HTTPException(status_code=404, detail="Documento no encontrado")
    try:
        return query_dian_status(db, inv)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Error consultando estado en DIAN: {str(e)}")


@router.get("/{invoice_id}/dian-xml")
def get_invoice_dian_xml(invoice_id: int, db: Session = Depends(get_db)):
    """Descarga el XML UBL 2.1 oficial firmado con XAdES-EPES."""
    inv = db.query(AccountMove).filter(AccountMove.id == invoice_id).first()
    if not inv or not inv.dian_stamp or not inv.dian_stamp.xml_content:
        raise HTTPException(status_code=404, detail="XML UBL 2.1 no encontrado. Emite primero el documento a la DIAN.")

    filename = f"{(inv.dian_stamp.dian_number or inv.name).replace('/', '-')}_UBL21.xml"
    return Response(
        content=inv.dian_stamp.xml_content.encode("utf-8"),
        media_type="application/xml",
        headers={"Content-Disposition": f'inline; filename="{filename}"'},
    )


@router.get("/{invoice_id}/attached-document")
def get_invoice_attached_document(invoice_id: int, db: Session = Depends(get_db)):
    """Descarga el AttachedDocument XML oficial DIAN para entrega al cliente."""
    inv = db.query(AccountMove).filter(AccountMove.id == invoice_id).first()
    if not inv or not inv.dian_stamp or not inv.dian_stamp.attached_document_xml:
        raise HTTPException(status_code=404, detail="AttachedDocument no disponible. Emite primero el documento a la DIAN.")

    filename = f"AttachedDocument_{(inv.dian_stamp.dian_number or inv.name).replace('/', '-')}.xml"
    return Response(
        content=inv.dian_stamp.attached_document_xml.encode("utf-8"),
        media_type="application/xml",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/{invoice_id}/pdf")
def get_invoice_pdf(invoice_id: int, db: Session = Depends(get_db)):
    """Genera y entrega la Representación Gráfica en PDF con Código QR oficial DIAN y CUFE."""
    inv = db.query(AccountMove).filter(AccountMove.id == invoice_id).first()
    if not inv:
        raise HTTPException(status_code=404, detail="Documento no encontrado")

    config = get_or_create_dian_config(db)
    origin_inv = db.query(AccountMove).filter(AccountMove.id == inv.origin_invoice_id).first() if inv.origin_invoice_id else None
    pdf_bytes = generate_invoice_pdf_bytes(config, inv, origin_invoice=origin_inv)
    doc_num = (inv.dian_stamp.dian_number if inv.dian_stamp and inv.dian_stamp.dian_number else inv.name).replace("/", "-")

    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'inline; filename="Factura_{doc_num}.pdf"'},
    )


@router.get("/{invoice_id}/payment-ticket")
def get_invoice_payment_ticket(invoice_id: int, db: Session = Depends(get_db)):
    """Genera solo Tirilla de Pago compacta de 80mm (sin bloque CUFE/QR DIAN) para mostrador."""
    inv = db.query(AccountMove).filter(AccountMove.id == invoice_id).first()
    if not inv:
        raise HTTPException(status_code=404, detail="Documento no encontrado")

    config = get_or_create_dian_config(db)
    pdf_bytes = generate_payment_slip_ticket_80mm(config, inv)
    doc_num = (inv.dian_stamp.dian_number if inv.dian_stamp and inv.dian_stamp.dian_number else inv.name).replace("/", "-")

    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'inline; filename="Tirilla_Pago_{doc_num}.pdf"'},
    )


@router.get("/{invoice_id}/pos-ticket")
def get_invoice_pos_ticket(invoice_id: int, db: Session = Depends(get_db)):
    """Genera la Tirilla Térmica POS 80mm con Código QR oficial DIAN para Venta Mostrador."""
    inv = db.query(AccountMove).filter(AccountMove.id == invoice_id).first()
    if not inv:
        raise HTTPException(status_code=404, detail="Documento no encontrado")

    config = get_or_create_dian_config(db)
    pdf_bytes = generate_pos_ticket_pdf_bytes(config, inv)
    doc_num = (inv.dian_stamp.dian_number if inv.dian_stamp and inv.dian_stamp.dian_number else inv.name).replace("/", "-")

    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'inline; filename="Tirilla_POS_{doc_num}.pdf"'},
    )


@router.get("/{invoice_id}/payments/{payment_id}/pdf")
def get_payment_receipt_pdf(invoice_id: int, payment_id: int, db: Session = Depends(get_db)):
    """Genera el Recibo de Caja / Comprobante de Pago PDF para entregar al cliente."""
    inv = db.query(AccountMove).filter(AccountMove.id == invoice_id).first()
    if not inv:
        raise HTTPException(status_code=404, detail="Factura no encontrada")
    payment = db.query(AccountPayment).filter(AccountPayment.id == payment_id, AccountPayment.move_id == invoice_id).first()
    if not payment:
        raise HTTPException(status_code=404, detail="Recibo de pago no encontrado")

    config = get_or_create_dian_config(db)
    pdf_bytes = generate_payment_receipt_pdf_bytes(config, inv, payment)
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'inline; filename="Recibo_Caja_{payment.name}.pdf"'},
    )


@router.get("/{invoice_id}/qr")
def get_invoice_qr(invoice_id: int, db: Session = Depends(get_db)):
    """Retorna la imagen PNG del Código QR oficial DIAN para previsualización en la interfaz."""
    inv = db.query(AccountMove).filter(AccountMove.id == invoice_id).first()
    if not inv or not inv.dian_stamp:
        raise HTTPException(status_code=404, detail="QR no disponible; el documento aún no ha sido emitido a la DIAN.")

    png_bytes = generate_qr_png_bytes(inv.dian_stamp.qr_data or inv.dian_stamp.cufe or "")
    return Response(content=png_bytes, media_type="image/png")


@router.get("/{invoice_id}/zip")
def get_invoice_zip(invoice_id: int, db: Session = Depends(get_db)):
    """Descarga el paquete ZIP oficial para el cliente (PDF + AttachedDocument XML), igual que Siigo."""
    inv = db.query(AccountMove).filter(AccountMove.id == invoice_id).first()
    if not inv:
        raise HTTPException(status_code=404, detail="Documento no encontrado")

    config = get_or_create_dian_config(db)
    origin_inv = db.query(AccountMove).filter(AccountMove.id == inv.origin_invoice_id).first() if inv.origin_invoice_id else None
    zip_bytes = build_client_delivery_zip(config, inv, origin_invoice=origin_inv)
    doc_num = (inv.dian_stamp.dian_number if inv.dian_stamp and inv.dian_stamp.dian_number else inv.name).replace("/", "-")

    return Response(
        content=zip_bytes,
        media_type="application/zip",
        headers={"Content-Disposition": f'attachment; filename="{doc_num}_DIAN.zip"'},
    )


@router.post("/{invoice_id}/send-email")
def send_invoice_by_email(invoice_id: int, payload: SendInvoiceEmailIn, db: Session = Depends(get_db)):
    """Envía por correo SMTP al cliente el paquete ZIP con PDF + AttachedDocument XML."""
    inv = db.query(AccountMove).filter(AccountMove.id == invoice_id).first()
    if not inv:
        raise HTTPException(status_code=404, detail="Documento no encontrado")

    config = get_or_create_dian_config(db)
    origin_inv = db.query(AccountMove).filter(AccountMove.id == inv.origin_invoice_id).first() if inv.origin_invoice_id else None
    try:
        return send_electronic_invoice_email(
            db=db,
            config=config,
            move=inv,
            recipient_email=payload.recipient_email,
            custom_message=payload.custom_message,
            origin_invoice=origin_inv,
        )
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Error enviando correo SMTP: {str(e)}")


@router.delete("/{invoice_id}")
def delete_invoice(invoice_id: int, db: Session = Depends(get_db)):
    """Elimina un documento de facturación y restablece el estado del pedido de venta si aplica."""
    inv = db.query(AccountMove).filter(AccountMove.id == invoice_id).first()
    if not inv:
        raise HTTPException(status_code=404, detail="Documento no encontrado")

    if inv.sale_order_id:
        so = db.query(SaleOrder).filter(SaleOrder.id == inv.sale_order_id).first()
        if so:
            so.invoice_status = "to_invoice" if so.state == "sale" else "no"
            for sol in so.order_lines:
                sol.qty_invoiced = 0.0

    # Si es factura de compra publicada, revertir la entrada de inventario asociada
    if inv.move_type == "in_invoice":
        in_pickings = db.query(StockPicking).filter(StockPicking.origin == inv.name, StockPicking.picking_type == "incoming").all()
        for pk in in_pickings:
            for mv in pk.move_lines:
                if mv.state == "done" and mv.quantity_done > 0:
                    prod = db.query(ProductProduct).filter(ProductProduct.id == mv.product_id).first()
                    if prod:
                        prod.qty_available = max(0.0, round(float(prod.qty_available or 0.0) - float(mv.quantity_done), 4))
                db.delete(mv)
            db.delete(pk)

    # Si es factura de venta directa (sin pedido previo), revertir la salida de inventario asociada
    if inv.move_type == "out_invoice" and not inv.sale_order_id:
        out_pickings = db.query(StockPicking).filter(StockPicking.origin == inv.name, StockPicking.picking_type == "outgoing").all()
        for pk in out_pickings:
            for mv in pk.move_lines:
                if mv.state == "done" and mv.quantity_done > 0:
                    prod = db.query(ProductProduct).filter(ProductProduct.id == mv.product_id).first()
                    if prod:
                        prod.qty_available = round(float(prod.qty_available or 0.0) + float(mv.quantity_done), 4)
                db.delete(mv)
            db.delete(pk)

    inv_name = inv.name
    db.delete(inv)
    db.commit()

    return {"message": f"Documento {inv_name} eliminado con éxito", "id": invoice_id}
