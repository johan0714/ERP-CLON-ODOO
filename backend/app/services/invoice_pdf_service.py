"""
Generador de Representación Gráfica PDF estilo Siigo conforme a DIAN Colombia:
  - Factura Electrónica de Venta, Nota Crédito Electrónica y Nota Débito Electrónica
  - Logo de empresa proporcional en encabezado
  - Valor total en letras (COP M/CTE)
  - Datos bancarios / medios de pago y cláusula legal de Título Valor (Art. 774 C.Co.)
  - Código QR oficial escaneable (qrcode + PIL)
  - CUFE / CUDE completo, Resolución de Numeración, desglose de IVA por tarifa (0%, 5%, 19%)
  - Paquete ZIP de entrega al cliente (PDF + AttachedDocument XML)
"""

import base64
import io
import zipfile
from typing import Optional

import qrcode
from PIL import Image as PILImage
from reportlab.lib import colors
from reportlab.lib.pagesizes import letter
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import cm, mm
from reportlab.platypus import (
    Image,
    Paragraph,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)

from backend.app.models.models import AccountMove, DianConfig
from backend.app.services.dian_service import (
    PAYMENT_MEANS_LABELS,
    clean_nit,
    _group_taxes_by_rate,
)

DEFAULT_LEGAL_FOOTER = (
    "Esta Factura Electrónica de Venta se asimila en todos sus efectos legales a una Letra de Cambio "
    "(Art. 774 del Código de Comercio). El comprador declara haber recibido real y materialmente las "
    "mercancías o servicios descritos. Pasados tres (3) días hábiles desde su recepción sin reclamo, "
    "se entenderá aceptada irrevocablemente (Ley 1231 de 2008)."
)


def _fmt_cop(value: Optional[float]) -> str:
    val = float(value or 0.0)
    formatted = f"{val:,.0f}".replace(",", ".")
    return f"$ {formatted}"


# ==============================================================================
# CONVERSOR EXACTO DE NÚMEROS A LETRAS EN PESOS COLOMBIANOS (COP)
# ==============================================================================

_UNIDADES = (
    "", "UN", "DOS", "TRES", "CUATRO", "CINCO", "SEIS", "SIETE", "OCHO", "NUEVE",
    "DIEZ", "ONCE", "DOCE", "TRECE", "CATORCE", "QUINCE", "DIECISÉIS",
    "DIECISIETE", "DIECIOCHO", "DIECINUEVE", "VEINTE", "VEINTIÚN", "VEINTIDÓS",
    "VEINTITRÉS", "VEINTICUATRO", "VEINTICINCO", "VEINTISÉIS", "VEINTISIETE",
    "VEINTIOCHO", "VEINTINUEVE",
)
_DECENAS = (
    "", "", "", "TREINTA", "CUARENTA", "CINCUENTA",
    "SESENTA", "SETENTA", "OCHENTA", "NOVENTA",
)
_CENTENAS = (
    "", "CIENTO", "DOSCIENTOS", "TRESCIENTOS", "CUATROCIENTOS", "QUINIENTOS",
    "SEISCIENTOS", "SETECIENTOS", "OCHOCIENTOS", "NOVECIENTOS",
)


def _convert_hundreds(n: int) -> str:
    if n == 0:
        return ""
    if n == 100:
        return "CIEN"
    c = n // 100
    rem = n % 100
    parts = []
    if c > 0:
        parts.append(_CENTENAS[c])
    if rem > 0:
        if rem < 30:
            parts.append(_UNIDADES[rem])
        else:
            d = rem // 10
            u = rem % 10
            if u == 0:
                parts.append(_DECENAS[d])
            else:
                parts.append(f"{_DECENAS[d]} Y {_UNIDADES[u]}")
    return " ".join(parts)


def number_to_cop_words(amount: Optional[float]) -> str:
    """Convierte un valor monetario en COP a texto oficial para factura colombiana."""
    val = int(round(abs(float(amount or 0.0))))
    if val == 0:
        return "CERO PESOS M/CTE"

    billions = val // 1_000_000_000
    rem = val % 1_000_000_000
    millions = rem // 1_000_000
    rem = rem % 1_000_000
    thousands = rem // 1_000
    hundreds = rem % 1_000

    parts = []
    if billions > 0:
        if billions == 1:
            parts.append("MIL MILLONES")
        else:
            parts.append(f"{_convert_hundreds(billions)} MIL MILLONES")
    if millions > 0:
        if millions == 1:
            parts.append("UN MILLÓN")
        else:
            parts.append(f"{_convert_hundreds(millions)} MILLONES")
    if thousands > 0:
        if thousands == 1:
            parts.append("MIL")
        else:
            parts.append(f"{_convert_hundreds(thousands)} MIL")
    if hundreds > 0:
        parts.append(_convert_hundreds(hundreds))

    words = " ".join(parts).strip()
    # Regla gramatical: "DE PESOS" cuando termina en MILLÓN / MILLONES exactos
    if (millions > 0 or billions > 0) and thousands == 0 and hundreds == 0:
        return f"{words} DE PESOS M/CTE"
    if val == 1:
        return "UN PESO M/CTE"
    return f"{words} PESOS M/CTE"


def generate_qr_png_bytes(qr_data: str) -> bytes:
    """Genera una imagen PNG en memoria del código QR oficial DIAN."""
    qr = qrcode.QRCode(
        version=None,
        error_correction=qrcode.constants.ERROR_CORRECT_M,
        box_size=8,
        border=2,
    )
    qr.add_data(qr_data or "https://catalogo-vpfe.dian.gov.co/")
    qr.make(fit=True)
    img = qr.make_image(fill_color="black", back_color="white")
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def _build_logo_flowable(config: DianConfig, max_w_cm: float = 3.0, max_h_cm: float = 2.0) -> Optional[Image]:
    """Decodifica el logo en Base64 y lo escala proporcionalmente sin deformarlo."""
    if not config.company_logo_base64:
        return None
    try:
        raw = base64.b64decode(config.company_logo_base64)
        pil_img = PILImage.open(io.BytesIO(raw))
        # Convertir a PNG en memoria para compatibilidad total con ReportLab (incluyendo WEBP/RGBA)
        out_buf = io.BytesIO()
        if pil_img.mode not in ("RGB", "RGBA"):
            pil_img = pil_img.convert("RGBA")
        pil_img.save(out_buf, format="PNG")
        out_buf.seek(0)

        w_px, h_px = pil_img.size
        if w_px <= 0 or h_px <= 0:
            return None

        ratio = min((max_w_cm * cm) / w_px, (max_h_cm * cm) / h_px)
        return Image(out_buf, width=w_px * ratio, height=h_px * ratio)
    except Exception:
        return None


def generate_invoice_pdf_bytes(
    config: DianConfig,
    move: AccountMove,
    origin_invoice: Optional[AccountMove] = None,
) -> bytes:
    """Genera el PDF de Representación Gráfica estilo Siigo para Factura, Nota Crédito o Nota Débito."""
    buffer = io.BytesIO()
    doc = SimpleDocTemplate(
        buffer,
        pagesize=letter,
        leftMargin=1.4 * cm,
        rightMargin=1.4 * cm,
        topMargin=1.1 * cm,
        bottomMargin=1.1 * cm,
        title=f"Documento Electrónico {move.dian_stamp.dian_number if move.dian_stamp else move.name}",
    )

    styles = getSampleStyleSheet()
    primary = colors.HexColor("#1d4ed8")
    dark = colors.HexColor("#0f172a")
    muted = colors.HexColor("#475569")
    light_bg = colors.HexColor("#f8fafc")
    border_col = colors.HexColor("#cbd5e1")
    accent_emerald = colors.HexColor("#047857")
    accent_amber = colors.HexColor("#b45309")

    s_small = ParagraphStyle("small", parent=styles["Normal"], fontName="Helvetica", fontSize=8, leading=11, textColor=muted)
    s_small_bold = ParagraphStyle("small_bold", parent=styles["Normal"], fontName="Helvetica-Bold", fontSize=8, leading=11, textColor=dark)
    s_issuer_name = ParagraphStyle("issuer_name", parent=styles["Normal"], fontName="Helvetica-Bold", fontSize=11, leading=13.5, textColor=dark)
    s_doc_title = ParagraphStyle("doc_title", parent=styles["Normal"], fontName="Helvetica-Bold", fontSize=9.5, leading=12.5, textColor=colors.white, alignment=1)
    s_doc_num = ParagraphStyle("doc_num", parent=styles["Normal"], fontName="Helvetica-Bold", fontSize=13, leading=16, textColor=primary, alignment=1)
    s_th = ParagraphStyle("th", parent=styles["Normal"], fontName="Helvetica-Bold", fontSize=7.5, leading=10, textColor=colors.white)
    s_th_r = ParagraphStyle("th_r", parent=s_th, alignment=2)
    s_td = ParagraphStyle("td", parent=styles["Normal"], fontName="Helvetica", fontSize=8, leading=10.5, textColor=dark)
    s_td_r = ParagraphStyle("td_r", parent=s_td, alignment=2)
    s_td_bold_r = ParagraphStyle("td_b_r", parent=s_small_bold, alignment=2)
    s_legal = ParagraphStyle("legal", parent=styles["Normal"], fontName="Helvetica", fontSize=6.8, leading=9.2, textColor=muted)
    s_footer = ParagraphStyle("footer", parent=styles["Normal"], fontName="Helvetica", fontSize=7, leading=9.5, textColor=muted, alignment=1)

    stamp = move.dian_stamp
    is_nc = move.move_type == "out_refund"
    is_nd = move.move_type == "out_debit"

    if is_nc:
        doc_label = "NOTA CRÉDITO ELECTRÓNICA"
        header_bg = colors.HexColor("#b91c1c")
    elif is_nd:
        doc_label = "NOTA DÉBITO ELECTRÓNICA"
        header_bg = colors.HexColor("#b45309")
    else:
        doc_label = "FACTURA ELECTRÓNICA DE VENTA"
        header_bg = primary

    doc_number = stamp.dian_number if stamp and stamp.dian_number else move.name
    nit_clean, dv_calc = clean_nit(config.company_nit)
    dv = config.company_dv or dv_calc
    regime_text = "Responsable de IVA" if (config.company_type_regime or "48") == "48" else "No Responsable de IVA"

    story = []

    # 1. Banner de entorno si no es producción
    env_mode = (stamp.environment if stamp else config.operation_mode) or "simulation"
    if env_mode != "produccion":
        banner_txt = (
            "MODO SIMULACIÓN LOCAL — REPRESENTACIÓN GRÁFICA DE PRUEBA (SIN VALIDEZ FISCAL ANTE LA DIAN)"
            if env_mode == "simulation"
            else "AMBIENTE DE HABILITACIÓN DIAN — DOCUMENTO DE PRUEBAS"
        )
        banner_tbl = Table(
            [[Paragraph(f"<b>{banner_txt}</b>", ParagraphStyle("b", parent=s_small, textColor=accent_amber, alignment=1))]],
            colWidths=[18.8 * cm],
        )
        banner_tbl.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, -1), colors.HexColor("#fef3c7")),
            ("BOX", (0, 0), (-1, -1), 0.7, colors.HexColor("#f59e0b")),
            ("TOPPADDING", (0, 0), (-1, -1), 4),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
        ]))
        story.append(banner_tbl)
        story.append(Spacer(1, 3.5 * mm))

    # 2. Encabezado: Logo + Emisor (izq) + Caja Documento (der)
    issuer_details_html = (
        f"<b>NIT:</b> {nit_clean}-{dv} · {regime_text} ({config.company_tax_level_code or 'O-48'})<br/>"
        f"{config.company_address or ''} · {config.company_city_name or 'Bucaramanga'}, {config.company_department_name or 'Santander'}<br/>"
        f"Tel: {config.company_phone or '-'} · Email: {config.company_email or '-'}"
    )

    logo_img = _build_logo_flowable(config, max_w_cm=2.9, max_h_cm=2.0)
    issuer_text_block = [
        Paragraph(config.company_name or "Empresa Emisora", s_issuer_name),
        Paragraph(issuer_details_html, s_small),
    ]

    if logo_img:
        left_header = Table([[logo_img, issuer_text_block]], colWidths=[3.2 * cm, 8.2 * cm])
        left_header.setStyle(TableStyle([
            ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
            ("LEFTPADDING", (0, 0), (-1, -1), 0),
            ("RIGHTPADDING", (0, 0), (-1, -1), 4),
            ("TOPPADDING", (0, 0), (-1, -1), 0),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 0),
        ]))
    else:
        left_header = issuer_text_block

    issue_time = stamp.issue_time if stamp and stamp.issue_time else "00:00:00-05:00"
    pay_form_txt = "Contado" if (move.payment_form or "1") == "1" else "Crédito"
    pay_means_txt = PAYMENT_MEANS_LABELS.get(move.payment_means_code or "10", "Efectivo")

    doc_box = Table(
        [
            [Paragraph(doc_label, s_doc_title)],
            [Paragraph(f"N° {doc_number}", s_doc_num)],
            [Paragraph(
                f"<b>Fecha Expedición:</b> {move.invoice_date} {issue_time[:8]}<br/>"
                f"<b>Vencimiento:</b> {move.invoice_date_due or move.invoice_date}<br/>"
                f"<b>Forma Pago:</b> {pay_form_txt} · {pay_means_txt}",
                ParagraphStyle("db", parent=s_small, alignment=1),
            )],
        ],
        colWidths=[7.2 * cm],
    )
    doc_box.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (0, 0), header_bg),
        ("BACKGROUND", (0, 1), (0, 2), light_bg),
        ("BOX", (0, 0), (-1, -1), 0.8, border_col),
        ("TOPPADDING", (0, 0), (-1, -1), 5),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
        ("LEFTPADDING", (0, 0), (-1, -1), 6),
        ("RIGHTPADDING", (0, 0), (-1, -1), 6),
    ]))

    header_tbl = Table([[left_header, doc_box]], colWidths=[11.4 * cm, 7.4 * cm])
    header_tbl.setStyle(TableStyle([
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("LEFTPADDING", (0, 0), (-1, -1), 0),
        ("RIGHTPADDING", (0, 0), (-1, -1), 0),
    ]))
    story.append(header_tbl)
    story.append(Spacer(1, 3.5 * mm))

    # 3. Datos del Cliente (Adquiriente)
    partner = move.partner
    cust_name = partner.name if partner else "Consumidor Final"
    cust_vat = partner.vat if partner and partner.vat else "222222222222"
    cust_addr = partner.street if partner and partner.street else "No registrada"
    cust_city = partner.city if partner and partner.city else "Colombia"
    cust_email = partner.email if partner and partner.email else "-"
    cust_phone = partner.phone if partner and partner.phone else "-"

    client_tbl = Table(
        [
            [
                Paragraph(
                    f"<b>ADQUIRIENTE / CLIENTE:</b> {cust_name}<br/>"
                    f"<b>NIT / C.C.:</b> {cust_vat}<br/>"
                    f"<b>Dirección:</b> {cust_addr} ({cust_city})",
                    s_small,
                ),
                Paragraph(
                    f"<b>Teléfono:</b> {cust_phone}<br/>"
                    f"<b>Correo Electrónico:</b> {cust_email}<br/>"
                    f"<b>Doc. Interno / Origen:</b> {move.name} {f'({move.invoice_origin})' if move.invoice_origin else ''}",
                    s_small,
                ),
            ]
        ],
        colWidths=[10.2 * cm, 8.6 * cm],
    )
    client_tbl.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, -1), light_bg),
        ("BOX", (0, 0), (-1, -1), 0.6, border_col),
        ("TOPPADDING", (0, 0), (-1, -1), 5.5),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 5.5),
        ("LEFTPADDING", (0, 0), (-1, -1), 8),
        ("RIGHTPADDING", (0, 0), (-1, -1), 8),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
    ]))
    story.append(client_tbl)

    # Referencia a factura original si es Nota Crédito o Nota Débito
    if (is_nc or is_nd) and origin_invoice:
        story.append(Spacer(1, 3 * mm))
        orig_num = origin_invoice.dian_stamp.dian_number if origin_invoice.dian_stamp else origin_invoice.name
        orig_cufe = origin_invoice.dian_stamp.cufe if origin_invoice.dian_stamp else "N/A"
        ref_tbl = Table(
            [[Paragraph(
                f"<b>REFERENCIA A FACTURA ORIGINAL:</b> {orig_num} (Fecha: {origin_invoice.invoice_date}) · "
                f"<b>Concepto DIAN ({move.discrepancy_code or '2'}):</b> {move.discrepancy_reason or '-'}<br/>"
                f"<b>CUFE Factura Original:</b> {orig_cufe}",
                s_small,
            )]],
            colWidths=[18.8 * cm],
        )
        ref_tbl.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, -1), colors.HexColor("#fff1f2") if is_nc else colors.HexColor("#fffbeb")),
            ("BOX", (0, 0), (-1, -1), 0.6, colors.HexColor("#fda4af") if is_nc else colors.HexColor("#fcd34d")),
            ("TOPPADDING", (0, 0), (-1, -1), 5),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
            ("LEFTPADDING", (0, 0), (-1, -1), 8),
        ]))
        story.append(ref_tbl)

    story.append(Spacer(1, 3.5 * mm))

    # 4. Tabla de ítems
    table_data = [[
        Paragraph("#", s_th),
        Paragraph("Descripción / Producto", s_th),
        Paragraph("Presentación", s_th),
        Paragraph("Cant.", s_th_r),
        Paragraph("Vlr. Unitario", s_th_r),
        Paragraph("IVA", s_th_r),
        Paragraph("Total Línea", s_th_r),
    ]]

    for idx, line in enumerate(move.invoice_lines, 1):
        rate = float(line.tax_percent if line.tax_percent is not None else 19.0)
        table_data.append([
            Paragraph(str(idx), s_td),
            Paragraph(line.name, s_td),
            Paragraph(line.uom_name or "Unidades", s_td),
            Paragraph(f"{float(line.quantity):g}", s_td_r),
            Paragraph(_fmt_cop(line.price_unit), s_td_r),
            Paragraph("0% Excl." if rate == 0 else f"{rate:g}%", s_td_r),
            Paragraph(_fmt_cop(line.price_total), s_td_bold_r),
        ])

    items_tbl = Table(
        table_data,
        colWidths=[0.8 * cm, 6.9 * cm, 2.7 * cm, 1.3 * cm, 2.5 * cm, 1.6 * cm, 3.0 * cm],
        repeatRows=1,
    )
    items_tbl.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), dark),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, light_bg]),
        ("GRID", (0, 0), (-1, -1), 0.4, border_col),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("TOPPADDING", (0, 0), (-1, -1), 5),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
        ("LEFTPADDING", (0, 0), (-1, -1), 4),
        ("RIGHTPADDING", (0, 0), (-1, -1), 4),
    ]))
    story.append(items_tbl)
    story.append(Spacer(1, 3.5 * mm))

    # 5. Desglose de Impuestos (izq) + Resumen Totales (der)
    grouped = _group_taxes_by_rate(move.invoice_lines)
    tax_rows = [[
        Paragraph("<b>Tarifa IVA</b>", s_small_bold),
        Paragraph("<b>Base Gravable</b>", s_td_bold_r),
        Paragraph("<b>Valor IVA</b>", s_td_bold_r),
    ]]
    for rate, (b_amt, t_amt) in sorted(grouped.items(), reverse=True):
        label_r = "Sin IVA / Excluido (0%)" if rate == 0 else f"IVA {rate:g}%"
        tax_rows.append([
            Paragraph(label_r, s_small),
            Paragraph(_fmt_cop(b_amt), s_td_r),
            Paragraph(_fmt_cop(t_amt), s_td_r),
        ])

    tax_tbl = Table(tax_rows, colWidths=[3.9 * cm, 3.2 * cm, 2.9 * cm])
    tax_tbl.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#e2e8f0")),
        ("GRID", (0, 0), (-1, -1), 0.4, border_col),
        ("TOPPADDING", (0, 0), (-1, -1), 4),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
        ("LEFTPADDING", (0, 0), (-1, -1), 5),
        ("RIGHTPADDING", (0, 0), (-1, -1), 5),
    ]))

    totals_rows = [
        [Paragraph("Subtotal (Base Imponible):", s_small), Paragraph(_fmt_cop(move.amount_untaxed), s_td_bold_r)],
        [Paragraph("Total Impuestos (IVA):", s_small), Paragraph(_fmt_cop(move.amount_tax), s_td_bold_r)],
        [
            Paragraph("<b>TOTAL A PAGAR (COP):</b>", ParagraphStyle("t", parent=s_small_bold, fontSize=8.6, textColor=colors.white)),
            Paragraph(f"<b>{_fmt_cop(move.amount_total)}</b>", ParagraphStyle("tv", parent=s_td_bold_r, fontSize=9.5, textColor=colors.white)),
        ],
    ]
    if move.amount_residual is not None and not is_nc:
        totals_rows.append([
            Paragraph("Saldo Pendiente:", s_small),
            Paragraph(
                _fmt_cop(move.amount_residual),
                ParagraphStyle("sr", parent=s_td_bold_r, textColor=accent_emerald if move.amount_residual <= 0 else colors.HexColor("#dc2626")),
            ),
        ])

    totals_tbl = Table(totals_rows, colWidths=[4.7 * cm, 3.3 * cm])
    totals_tbl.setStyle(TableStyle([
        ("BACKGROUND", (0, 2), (-1, 2), header_bg),
        ("BOX", (0, 0), (-1, -1), 0.6, border_col),
        ("LINEBELOW", (0, 0), (-1, 1), 0.4, border_col),
        ("TOPPADDING", (0, 0), (-1, -1), 4.5),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 4.5),
        ("LEFTPADDING", (0, 0), (-1, -1), 6),
        ("RIGHTPADDING", (0, 0), (-1, -1), 6),
    ]))

    summary_tbl = Table([[tax_tbl, "", totals_tbl]], colWidths=[10.2 * cm, 0.6 * cm, 8.0 * cm])
    summary_tbl.setStyle(TableStyle([
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("LEFTPADDING", (0, 0), (-1, -1), 0),
        ("RIGHTPADDING", (0, 0), (-1, -1), 0),
    ]))
    story.append(summary_tbl)
    story.append(Spacer(1, 3 * mm))

    # 6. Valor en Letras (COP) — Estándar Siigo / Facturación Colombia
    words_cop = number_to_cop_words(move.amount_total)
    words_tbl = Table(
        [[Paragraph(f"<b>VALOR EN LETRAS:</b> SON {words_cop}", s_small_bold)]],
        colWidths=[18.8 * cm],
    )
    words_tbl.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, -1), light_bg),
        ("BOX", (0, 0), (-1, -1), 0.5, border_col),
        ("TOPPADDING", (0, 0), (-1, -1), 4.5),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 4.5),
        ("LEFTPADDING", (0, 0), (-1, -1), 8),
    ]))
    story.append(words_tbl)

    # 7. Observaciones y Datos Bancarios (si existen)
    if move.narration or config.bank_info:
        story.append(Spacer(1, 3 * mm))
        extra_parts = []
        if move.narration:
            extra_parts.append(f"<b>Observaciones:</b> {move.narration}")
        if config.bank_info:
            bank_html = config.bank_info.replace("\n", "<br/>")
            extra_parts.append(f"<b>Información Bancaria / Medios de Pago:</b><br/>{bank_html}")
        extra_tbl = Table([[Paragraph("<br/><br/>".join(extra_parts), s_small)]], colWidths=[18.8 * cm])
        extra_tbl.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, -1), colors.HexColor("#eff6ff")),
            ("BOX", (0, 0), (-1, -1), 0.5, colors.HexColor("#bfdbfe")),
            ("TOPPADDING", (0, 0), (-1, -1), 5),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
            ("LEFTPADDING", (0, 0), (-1, -1), 8),
            ("RIGHTPADDING", (0, 0), (-1, -1), 8),
        ]))
        story.append(extra_tbl)

    story.append(Spacer(1, 4 * mm))

    # 8. Bloque Legal DIAN: Código QR + CUFE/CUDE + Resolución de Numeración
    res_text = (
        f"<b>Resolución de Facturación Electrónica DIAN N° {config.resolution_number or '18760000001'}</b> "
        f"de fecha {config.resolution_date or '2026-01-01'} · "
        f"Prefijo <b>{config.resolution_prefix or 'SETP'}</b> · "
        f"Rango autorizado del {config.resolution_from or 990000000} al {config.resolution_to or 995000000} · "
        f"Vigencia: {config.resolution_date_from or '2026-01-01'} a {config.resolution_date_to or '2028-01-01'}."
    )

    if stamp and stamp.cufe:
        qr_png = generate_qr_png_bytes(stamp.qr_data or f"https://catalogo-vpfe.dian.gov.co/document/searchqr?documentkey={stamp.cufe}")
        qr_img = Image(io.BytesIO(qr_png), width=3.0 * cm, height=3.0 * cm)
        code_label = "CUDE (Código Único de Documento Electrónico)" if (is_nc or is_nd) else "CUFE (Código Único de Factura Electrónica)"
        sig_label = "Firma Digital XAdES-EPES (.p12 Oficial)" if stamp.is_signed_real else "Firma Digital XAdES-EPES (Prueba Local)"

        dian_info = (
            f"<b>Estado DIAN:</b> {stamp.status.upper()} (Cód. {stamp.dian_status_code or '00'}) · {sig_label}<br/>"
            f"<b>{code_label}:</b><br/>"
            f"<font name='Courier' size='6.7'>{stamp.cufe}</font><br/><br/>"
            f"{res_text}"
        )
        dian_box = Table([[qr_img, Paragraph(dian_info, s_small)]], colWidths=[3.4 * cm, 15.4 * cm])
        dian_box.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, -1), colors.HexColor("#f0fdf4") if env_mode == "produccion" else light_bg),
            ("BOX", (0, 0), (-1, -1), 0.7, accent_emerald if env_mode == "produccion" else border_col),
            ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
            ("TOPPADDING", (0, 0), (-1, -1), 6),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
            ("LEFTPADDING", (0, 0), (-1, -1), 6),
            ("RIGHTPADDING", (0, 0), (-1, -1), 6),
        ]))
        story.append(dian_box)
    else:
        story.append(Paragraph(f"<i>Documento en borrador/pendiente de transmisión electrónica a la DIAN.</i><br/>{res_text}", s_small))

    # 9. Cláusula Legal Título Valor + Pie
    story.append(Spacer(1, 3.5 * mm))
    legal_note = (config.invoice_footer_note or "").strip() or DEFAULT_LEGAL_FOOTER
    story.append(Paragraph(legal_note, s_legal))
    story.append(Spacer(1, 2.5 * mm))
    story.append(Paragraph(
        f"Representación Gráfica de Documento Electrónico · Software Propio ERP DIAN UBL 2.1 · {config.company_name}",
        s_footer,
    ))

    doc.build(story)
    return buffer.getvalue()


def build_client_delivery_zip(
    config: DianConfig,
    move: AccountMove,
    origin_invoice: Optional[AccountMove] = None,
) -> bytes:
    """Empaqueta el archivo .ZIP oficial para enviar al cliente (PDF + AttachedDocument XML)."""
    stamp = move.dian_stamp
    doc_num = (stamp.dian_number if stamp and stamp.dian_number else move.name).replace("/", "-")
    pdf_bytes = generate_invoice_pdf_bytes(config, move, origin_invoice=origin_invoice)

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        zf.writestr(f"RepresentacionGrafica_{doc_num}.pdf", pdf_bytes)
        if stamp and stamp.attached_document_xml:
            zf.writestr(f"AttachedDocument_{doc_num}.xml", stamp.attached_document_xml.encode("utf-8"))
        elif stamp and stamp.xml_content:
            zf.writestr(f"FacturaElectronica_{doc_num}.xml", stamp.xml_content.encode("utf-8"))
    return buf.getvalue()
