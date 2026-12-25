"""
Validador Fiscal Pre-DIAN y Exportador Contable Excel (.xlsx) / CSV para Contador
Replica el flujo de validación previa y libros auxiliares de facturación de Siigo.
"""

import csv
import datetime
import io
from typing import Any, Dict, List, Optional

from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter
from sqlalchemy.orm import Session

from backend.app.models.models import AccountMove, DianConfig, DianInvoiceStamp
from backend.app.services.dian_service import PAYMENT_MEANS_LABELS, clean_nit


# ==============================================================================
# VALIDADOR FISCAL PRE-DIAN (ANTI-RECHAZO)
# ==============================================================================

def validate_invoice_preflight(config: DianConfig, move: AccountMove) -> Dict[str, Any]:
    """
    Revisa requisitos fiscales del emisor, cliente, líneas y credenciales DIAN
    antes de firmar/transmitir el documento para prevenir rechazos en DIAN.
    """
    errors: List[str] = []
    warnings: List[str] = []
    infos: List[str] = []

    mode = (config.operation_mode or "simulation").lower()

    # 1. Validaciones del Emisor
    nit_clean, _ = clean_nit(config.company_nit)
    if not nit_clean or nit_clean == "222222222222":
        errors.append("Falta configurar un NIT válido del emisor en Configuración DIAN.")
    if not config.company_name:
        errors.append("Falta la Razón Social del emisor en Configuración DIAN.")
    if not config.company_address:
        warnings.append("El emisor no tiene dirección fiscal registrada.")
    if not config.resolution_number or not config.resolution_prefix:
        errors.append("Falta configurar la Resolución de Numeración DIAN (número y prefijo).")
    if config.resolution_to and (config.resolution_current or 0) > config.resolution_to:
        errors.append(f"Se agotó el rango autorizado de numeración ({config.resolution_from} - {config.resolution_to}).")
    elif config.resolution_to and (config.resolution_to - (config.resolution_current or 0)) <= 20:
        warnings.append(
            f"Quedan pocos consecutivos en la resolución DIAN ({config.resolution_to - (config.resolution_current or 0)} disponibles)."
        )

    # 2. Validaciones del Cliente / Adquiriente
    partner = move.partner
    if not partner:
        errors.append("El documento no tiene un cliente asignado.")
    else:
        cust_nit, _ = clean_nit(partner.vat)
        if not partner.vat or cust_nit == "222222222222":
            warnings.append(
                f"El cliente '{partner.name}' no tiene NIT/C.C. registrado (se emitirá como Consumidor Final 222222222222)."
            )
        if not partner.email:
            warnings.append(
                f"El cliente '{partner.name}' no tiene correo electrónico (no se podrá enviar el ZIP automáticamente)."
            )
        if not partner.street or not partner.city:
            warnings.append(
                f"Al cliente '{partner.name}' le falta dirección o ciudad en el directorio de Contactos."
            )

    # 3. Validaciones de Líneas e Impuestos
    if not move.invoice_lines:
        errors.append("El documento no tiene líneas de productos o servicios.")
    else:
        exempt_lines = 0
        taxed_lines = 0
        for idx, line in enumerate(move.invoice_lines, 1):
            if (line.quantity or 0) <= 0:
                errors.append(f"Línea #{idx} ('{line.name}') tiene cantidad inválida ({line.quantity}).")
            if (line.price_unit or 0) < 0:
                errors.append(f"Línea #{idx} ('{line.name}') tiene precio negativo.")
            if float(line.tax_percent or 0) == 0.0:
                exempt_lines += 1
            else:
                taxed_lines += 1

        if exempt_lines > 0 and taxed_lines == 0:
            infos.append(f"Todas las líneas ({exempt_lines}) son 0% Sin IVA / Excluidas (Lubricantes).")
        elif exempt_lines > 0 and taxed_lines > 0:
            infos.append(f"Factura mixta: {exempt_lines} línea(s) 0% Sin IVA y {taxed_lines} línea(s) gravadas con IVA.")

    if move.state != "posted":
        warnings.append("El documento está en Borrador. Debes publicarlo antes de enviarlo a la DIAN.")

    # 4. Validaciones específicas de Habilitación / Producción DIAN
    if mode in ("habilitacion", "produccion"):
        if not config.cert_p12_base64:
            errors.append(f"Modo {mode.upper()}: falta cargar el certificado digital (.p12 / .pfx).")
        elif config.cert_valid_until:
            try:
                exp = datetime.date.fromisoformat(config.cert_valid_until)
                if exp < datetime.date.today():
                    errors.append(f"Tu certificado digital venció el {config.cert_valid_until}. Debes renovarlo.")
                elif (exp - datetime.date.today()).days <= 30:
                    warnings.append(f"Tu certificado digital vence pronto ({config.cert_valid_until}).")
            except ValueError:
                warnings.append(f"La fecha de vencimiento del certificado no tiene formato válido: {config.cert_valid_until}.")
        if not config.software_id or not config.software_pin:
            errors.append(f"Modo {mode.upper()}: falta SoftwareID y SoftwarePIN de la DIAN.")
        if mode == "habilitacion" and not config.test_set_id:
            errors.append("Modo HABILITACIÓN: falta ingresar el TestSetId entregado por la DIAN.")
    else:
        infos.append("Modo Simulación Local activo: generará XML UBL 2.1, firma XAdES-EPES de prueba, CUFE y PDF con QR.")

    return {
        "ready": len(errors) == 0,
        "mode": mode,
        "errors": errors,
        "warnings": warnings,
        "infos": infos,
    }


# ==============================================================================
# LIBRO CONTABLE DE FACTURACIÓN DIAN (EXCEL .XLSX Y CSV PARA EL CONTADOR)
# ==============================================================================

def _query_moves_for_report(
    db: Session,
    date_from: Optional[datetime.date],
    date_to: Optional[datetime.date],
    move_type: str = "all",
) -> List[AccountMove]:
    q = db.query(AccountMove)
    if move_type == "all":
        q = q.filter(AccountMove.move_type.in_(["out_invoice", "out_refund", "out_debit"]))
    elif move_type:
        q = q.filter(AccountMove.move_type == move_type)
    if date_from:
        q = q.filter(AccountMove.invoice_date >= date_from)
    if date_to:
        q = q.filter(AccountMove.invoice_date <= date_to)
    return q.order_by(AccountMove.invoice_date.asc(), AccountMove.id.asc()).all()


def _breakdown_move_taxes(move: AccountMove) -> Dict[str, float]:
    base_0 = 0.0
    base_5 = 0.0
    base_19 = 0.0
    iva_5 = 0.0
    iva_19 = 0.0

    for line in move.invoice_lines:
        rate = round(float(line.tax_percent if line.tax_percent is not None else 19.0), 2)
        sub = round(float(line.price_subtotal or 0.0), 2)
        tax = round(sub * (rate / 100.0), 2)
        if rate == 0:
            base_0 += sub
        elif rate == 5:
            base_5 += sub
            iva_5 += tax
        else:
            base_19 += sub
            iva_19 += tax

    return {
        "base_0": round(base_0, 2),
        "base_5": round(base_5, 2),
        "base_19": round(base_19, 2),
        "iva_5": round(iva_5, 2),
        "iva_19": round(iva_19, 2),
    }


def _doc_type_label(move_type: str) -> str:
    if move_type == "out_refund":
        return "Nota Crédito (91)"
    if move_type == "out_debit":
        return "Nota Débito (92)"
    return "Factura Venta (01)"


def _payment_state_label(move: AccountMove) -> str:
    if move.move_type == "out_refund":
        return "Aplicada"
    return {"paid": "Pagada", "partial": "Parcial"}.get(move.payment_state, "Pendiente")


def build_accounting_report_xlsx(
    db: Session,
    config: DianConfig,
    date_from: Optional[datetime.date] = None,
    date_to: Optional[datetime.date] = None,
    move_type: str = "all",
) -> bytes:
    """Genera libro Excel (.xlsx) de 2 hojas listo para el contador: Detalle DIAN + Resumen Fiscal."""
    moves = _query_moves_for_report(db, date_from, date_to, move_type)

    wb = Workbook()
    ws = wb.active
    ws.title = "Libro Facturación DIAN"

    # Estilos
    header_fill = PatternFill("solid", fgColor="1D4ED8")
    sub_fill = PatternFill("solid", fgColor="EFF6FF")
    total_fill = PatternFill("solid", fgColor="E2E8F0")
    nc_fill = PatternFill("solid", fgColor="FFF1F2")

    f_title = Font(name="Calibri", size=13, bold=True, color="0F172A")
    f_sub = Font(name="Calibri", size=10, italic=True, color="475569")
    f_th = Font(name="Calibri", size=10, bold=True, color="FFFFFF")
    f_bold = Font(name="Calibri", size=10, bold=True, color="0F172A")
    f_norm = Font(name="Calibri", size=10, color="0F172A")

    thin = Side(style="thin", color="CBD5E1")
    border = Border(left=thin, right=thin, top=thin, bottom=thin)
    cop_fmt = '"$ "#,##0'

    period_txt = f"{date_from or 'Inicio'} a {date_to or 'Hoy'}"
    ws["A1"] = f"LIBRO AUXILIAR DE FACTURACIÓN ELECTRÓNICA DIAN — {config.company_name}"
    ws["A1"].font = f_title
    ws["A2"] = f"NIT: {config.company_nit}-{config.company_dv or ''} · Período: {period_txt} · Generado: {datetime.datetime.now().strftime('%Y-%m-%d %H:%M')}"
    ws["A2"].font = f_sub

    headers = [
        "Consecutivo DIAN",
        "Ref. Interna",
        "Tipo Documento",
        "Fecha",
        "Vencimiento",
        "Cliente / Adquiriente",
        "NIT / C.C.",
        "Forma Pago",
        "Medio Pago",
        "Base Sin IVA 0% (Lubricantes)",
        "Base Gravada 19%",
        "Base Gravada 5%",
        "Subtotal",
        "IVA 19%",
        "IVA 5%",
        "Total IVA",
        "Total Documento",
        "Saldo Pendiente",
        "Estado Cobro",
        "Estado Doc.",
        "Estado DIAN",
        "Ambiente",
        "CUFE / CUDE",
    ]

    header_row = 4
    for col_idx, text in enumerate(headers, 1):
        cell = ws.cell(row=header_row, column=col_idx, value=text)
        cell.font = f_th
        cell.fill = header_fill
        cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
        cell.border = border
    ws.row_dimensions[header_row].height = 28

    # Acumuladores para Hoja 2 (Resumen Contable)
    stats = {
        "inv_count": 0, "nc_count": 0, "nd_count": 0,
        "dian_accepted": 0,
        "net_base_0": 0.0, "net_base_19": 0.0, "net_base_5": 0.0,
        "net_iva_19": 0.0, "net_iva_5": 0.0, "net_total": 0.0,
        "pending_receivable": 0.0,
    }

    row_idx = header_row + 1
    for m in moves:
        b = _breakdown_move_taxes(m)
        is_nc = m.move_type == "out_refund"
        sign = -1.0 if is_nc else 1.0

        if is_nc:
            stats["nc_count"] += 1
        elif m.move_type == "out_debit":
            stats["nd_count"] += 1
        else:
            stats["inv_count"] += 1
            if m.state == "posted":
                stats["pending_receivable"] += float(m.amount_residual or 0.0)

        if m.dian_stamp and m.dian_stamp.status == "accepted":
            stats["dian_accepted"] += 1

        stats["net_base_0"] += sign * b["base_0"]
        stats["net_base_19"] += sign * b["base_19"]
        stats["net_base_5"] += sign * b["base_5"]
        stats["net_iva_19"] += sign * b["iva_19"]
        stats["net_iva_5"] += sign * b["iva_5"]
        stats["net_total"] += sign * float(m.amount_total or 0.0)

        stamp = m.dian_stamp
        row_values = [
            stamp.dian_number if stamp and stamp.dian_number else m.name,
            m.name,
            _doc_type_label(m.move_type),
            str(m.invoice_date),
            str(m.invoice_date_due or m.invoice_date),
            m.partner.name if m.partner else "Consumidor Final",
            m.partner.vat if m.partner and m.partner.vat else "",
            "Crédito" if (m.payment_form or "1") == "2" else "Contado",
            PAYMENT_MEANS_LABELS.get(m.payment_means_code or "10", "Efectivo"),
            sign * b["base_0"],
            sign * b["base_19"],
            sign * b["base_5"],
            sign * float(m.amount_untaxed or 0.0),
            sign * b["iva_19"],
            sign * b["iva_5"],
            sign * float(m.amount_tax or 0.0),
            sign * float(m.amount_total or 0.0),
            0.0 if is_nc else float(m.amount_residual or 0.0),
            _payment_state_label(m),
            "Publicada" if m.state == "posted" else "Borrador",
            stamp.status.upper() if stamp else "PENDIENTE",
            stamp.environment.upper() if stamp and stamp.environment else "-",
            stamp.cufe if stamp and stamp.cufe else "",
        ]

        for col_idx, val in enumerate(row_values, 1):
            c = ws.cell(row=row_idx, column=col_idx, value=val)
            c.font = f_norm
            c.border = border
            if is_nc:
                c.fill = nc_fill
            if 10 <= col_idx <= 18:
                c.number_format = cop_fmt
                c.alignment = Alignment(horizontal="right")
        row_idx += 1

    # Fila de Totales Netos (con fórmulas Excel =SUM)
    last_data_row = row_idx - 1
    if last_data_row >= header_row + 1:
        ws.cell(row=row_idx, column=1, value="TOTALES NETOS DEL PERÍODO").font = f_bold
        for col_idx in range(1, len(headers) + 1):
            c = ws.cell(row=row_idx, column=col_idx)
            c.fill = total_fill
            c.border = border
            if 10 <= col_idx <= 18:
                col_ltr = get_column_letter(col_idx)
                c.value = f"=SUM({col_ltr}{header_row + 1}:{col_ltr}{last_data_row})"
                c.font = f_bold
                c.number_format = cop_fmt
                c.alignment = Alignment(horizontal="right")

    ws.auto_filter.ref = f"A{header_row}:{get_column_letter(len(headers))}{max(header_row, last_data_row)}"
    ws.freeze_panes = f"A{header_row + 1}"

    col_widths = [18, 16, 18, 12, 12, 32, 16, 11, 20, 20, 18, 16, 16, 15, 14, 15, 18, 16, 13, 12, 14, 14, 42]
    for idx, w in enumerate(col_widths, 1):
        ws.column_dimensions[get_column_letter(idx)].width = w

    # HOJA 2: Resumen Contable y Tributario para el Contador
    ws2 = wb.create_sheet(title="Resumen Contable")
    ws2["A1"] = "RESUMEN CONTABLE Y FISCAL DE IVA — REPORTE PARA CONTADOR"
    ws2["A1"].font = f_title
    ws2["A2"] = f"{config.company_name} (NIT {config.company_nit}-{config.company_dv or ''}) · Período: {period_txt}"
    ws2["A2"].font = f_sub

    summary_rows = [
        ("Concepto Contable / Tributario", "Valor / Cantidad"),
        ("Total Facturas de Venta", stats["inv_count"]),
        ("Total Notas Crédito (restan en ventas netas)", stats["nc_count"]),
        ("Total Notas Débito", stats["nd_count"]),
        ("Documentos Validados DIAN", stats["dian_accepted"]),
        ("Base Neta Sin IVA 0% (Lubricantes / Excluidos)", round(stats["net_base_0"], 2)),
        ("Base Neta Gravada IVA 19% (Filtros / Servicios)", round(stats["net_base_19"], 2)),
        ("Base Neta Gravada IVA 5%", round(stats["net_base_5"], 2)),
        ("IVA Generado Tarifa 19%", round(stats["net_iva_19"], 2)),
        ("IVA Generado Tarifa 5%", round(stats["net_iva_5"], 2)),
        ("TOTAL IVA GENERADO DEL PERÍODO", round(stats["net_iva_19"] + stats["net_iva_5"], 2)),
        ("VENTAS NETAS TOTALES (INC. IVA)", round(stats["net_total"], 2)),
        ("CARTERA PENDIENTE POR COBRAR", round(stats["pending_receivable"], 2)),
    ]

    for r_offset, (k, v) in enumerate(summary_rows, start=4):
        c1 = ws2.cell(row=r_offset, column=1, value=k)
        c2 = ws2.cell(row=r_offset, column=2, value=v)
        c1.border = border
        c2.border = border
        if r_offset == 4:
            c1.font = f_th
            c2.font = f_th
            c1.fill = header_fill
            c2.fill = header_fill
        elif r_offset >= 14:
            c1.font = f_bold
            c2.font = f_bold
            c1.fill = sub_fill
            c2.fill = sub_fill
        else:
            c1.font = f_norm
            c2.font = f_bold
        if r_offset >= 9:
            c2.number_format = cop_fmt
            c2.alignment = Alignment(horizontal="right")

    ws2.column_dimensions["A"].width = 48
    ws2.column_dimensions["B"].width = 24

    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def build_accounting_report_csv(
    db: Session,
    date_from: Optional[datetime.date] = None,
    date_to: Optional[datetime.date] = None,
    move_type: str = "all",
) -> bytes:
    """Genera archivo CSV con BOM UTF-8 (abre con tildes exactas en Excel)."""
    moves = _query_moves_for_report(db, date_from, date_to, move_type)
    buf = io.StringIO()
    writer = csv.writer(buf, delimiter=";")
    writer.writerow([
        "Consecutivo DIAN", "Ref. Interna", "Tipo", "Fecha", "Cliente", "NIT/CC",
        "Base Sin IVA 0%", "Base Gravada 19%", "Base Gravada 5%",
        "IVA 19%", "IVA 5%", "Total IVA", "Total Documento", "Saldo Pendiente",
        "Estado Cobro", "Estado DIAN", "CUFE/CUDE",
    ])
    for m in moves:
        b = _breakdown_move_taxes(m)
        is_nc = m.move_type == "out_refund"
        sign = -1.0 if is_nc else 1.0
        stamp = m.dian_stamp
        writer.writerow([
            stamp.dian_number if stamp and stamp.dian_number else m.name,
            m.name,
            _doc_type_label(m.move_type),
            str(m.invoice_date),
            m.partner.name if m.partner else "Consumidor Final",
            m.partner.vat if m.partner and m.partner.vat else "",
            f"{sign * b['base_0']:.2f}",
            f"{sign * b['base_19']:.2f}",
            f"{sign * b['base_5']:.2f}",
            f"{sign * b['iva_19']:.2f}",
            f"{sign * b['iva_5']:.2f}",
            f"{sign * float(m.amount_tax or 0.0):.2f}",
            f"{sign * float(m.amount_total or 0.0):.2f}",
            f"{0.0 if is_nc else float(m.amount_residual or 0.0):.2f}",
            _payment_state_label(m),
            stamp.status.upper() if stamp else "PENDIENTE",
            stamp.cufe if stamp and stamp.cufe else "",
        ])
    return ("\ufeff" + buf.getvalue()).encode("utf-8")


# ==============================================================================
# MONITOR DEL SET DE PRUEBAS DE HABILITACIÓN DIAN (8 FACTURAS + 1 NC + 1 ND)
# ==============================================================================

def get_habilitacion_progress(db: Session, config: DianConfig) -> Dict[str, Any]:
    """
    Calcula el avance del Set de Pruebas de Habilitación DIAN (estándar: 8 Facturas, 1 NC, 1 ND).
    En modo 'habilitacion' cuenta los documentos aceptados en DIAN Habilitación;
    en modo 'simulation' cuenta los documentos simulados como práctica previa.
    """
    mode = (config.operation_mode or "simulation").lower()
    target_env = "habilitacion" if mode == "habilitacion" else ("produccion" if mode == "produccion" else "simulation")

    stamps = (
        db.query(DianInvoiceStamp)
        .filter(DianInvoiceStamp.environment == target_env, DianInvoiceStamp.status == "accepted")
        .all()
    )

    inv_done = sum(1 for s in stamps if (s.document_type or "Invoice") == "Invoice")
    nc_done = sum(1 for s in stamps if s.document_type == "CreditNote")
    nd_done = sum(1 for s in stamps if s.document_type == "DebitNote")

    inv_target, nc_target, nd_target = 8, 1, 1
    total_target = inv_target + nc_target + nd_target
    total_done = min(inv_done, inv_target) + min(nc_done, nc_target) + min(nd_done, nd_target)
    percent = round((total_done / total_target) * 100)

    requirements = {
        "has_certificate": bool(config.cert_p12_base64),
        "has_software_credentials": bool(config.software_id and config.software_pin),
        "has_test_set_id": bool(config.test_set_id),
        "has_resolution": bool(config.resolution_number and config.resolution_prefix and config.technical_key),
    }

    return {
        "mode": mode,
        "tracked_environment": target_env,
        "percent": percent,
        "completed": inv_done >= inv_target and nc_done >= nc_target and nd_done >= nd_target,
        "invoices": {"done": inv_done, "target": inv_target},
        "credit_notes": {"done": nc_done, "target": nc_target},
        "debit_notes": {"done": nd_done, "target": nd_target},
        "requirements": requirements,
    }


# ==============================================================================
# CARTERA POR CLIENTE (CUENTAS POR COBRAR + EDADES DE MORA)
# ==============================================================================

def get_customer_receivables(db: Session, partner_id: Optional[int] = None) -> Dict[str, Any]:
    """Agrupa las facturas pendientes de cobro por cliente, calculando saldo al día y en mora."""
    today = datetime.date.today()
    q = db.query(AccountMove).filter(
        AccountMove.move_type.in_(["out_invoice", "out_debit"]),
        AccountMove.state == "posted",
        AccountMove.payment_state != "paid",
        AccountMove.amount_residual > 0.01,
    )
    if partner_id:
        q = q.filter(AccountMove.partner_id == partner_id)

    open_moves = q.order_by(AccountMove.invoice_date.asc(), AccountMove.id.asc()).all()

    by_partner: Dict[int, Dict[str, Any]] = {}
    total_receivable = 0.0
    total_overdue = 0.0
    total_current = 0.0
    overdue_invoices_count = 0

    for m in open_moves:
        pid = m.partner_id
        partner = m.partner
        due = m.invoice_date_due or m.invoice_date or today
        days_overdue = max(0, (today - due).days)
        residual = round(float(m.amount_residual or 0.0), 2)
        paid = round(max(0.0, float(m.amount_total or 0.0) - residual), 2)

        total_receivable += residual
        if days_overdue > 0:
            total_overdue += residual
            overdue_invoices_count += 1
        else:
            total_current += residual

        if pid not in by_partner:
            by_partner[pid] = {
                "partner_id": pid,
                "partner_name": partner.name if partner else "Cliente",
                "partner_vat": partner.vat if partner else "",
                "partner_phone": partner.phone if partner else "",
                "partner_email": partner.email if partner else "",
                "partner_city": partner.city if partner else "",
                "invoices_count": 0,
                "overdue_count": 0,
                "max_days_overdue": 0,
                "current_amount": 0.0,
                "overdue_amount": 0.0,
                "total_receivable": 0.0,
                "invoices": [],
            }

        entry = by_partner[pid]
        entry["invoices_count"] += 1
        entry["total_receivable"] = round(entry["total_receivable"] + residual, 2)
        if days_overdue > 0:
            entry["overdue_count"] += 1
            entry["overdue_amount"] = round(entry["overdue_amount"] + residual, 2)
            entry["max_days_overdue"] = max(entry["max_days_overdue"], days_overdue)
        else:
            entry["current_amount"] = round(entry["current_amount"] + residual, 2)

        entry["invoices"].append({
            "id": m.id,
            "name": m.name,
            "dian_number": m.dian_stamp.dian_number if m.dian_stamp and m.dian_stamp.dian_number else m.name,
            "invoice_date": str(m.invoice_date),
            "invoice_date_due": str(due),
            "days_overdue": days_overdue,
            "amount_total": round(float(m.amount_total or 0.0), 2),
            "amount_paid": paid,
            "amount_residual": residual,
            "payment_state": m.payment_state,
        })

    customers_list = sorted(by_partner.values(), key=lambda x: (-x["overdue_amount"], -x["total_receivable"]))

    return {
        "as_of_date": str(today),
        "summary": {
            "total_receivable": round(total_receivable, 2),
            "total_overdue": round(total_overdue, 2),
            "total_current": round(total_current, 2),
            "customers_count": len(customers_list),
            "open_invoices_count": len(open_moves),
            "overdue_invoices_count": overdue_invoices_count,
        },
        "customers": customers_list,
    }
