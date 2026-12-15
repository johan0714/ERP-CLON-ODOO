"""
Generador de Representación Gráfica PDF estilo Siigo conforme a DIAN Colombia:
  - Factura Electrónica de Venta, Nota Crédito Electrónica y Nota Débito Electrónica
  - Código QR oficial escaneable (qrcode + PIL)
  - CUFE / CUDE completo, Resolución de Numeración, desglose de IVA por tarifa
  - Paquete ZIP de entrega al cliente (PDF + AttachedDocument XML)
"""

import io
import zipfile
from typing import Optional

import qrcode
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


def _fmt_cop(value: Optional[float]) -> str:
    val = float(value or 0.0)
    formatted = f"{val:,.0f}".replace(",", ".")
    return f"$ {formatted}"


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
        topMargin=1.2 * cm,
        bottomMargin=1.2 * cm,
        title=f"Documento Electrónico {move.dian_stamp.dian_number if move.dian_stamp else move.name}",
    )

    styles = getSampleStyleSheet()
    primary = colors.HexColor("#1d4ed8")  # Azul corporativo estilo Siigo / ERP
    dark = colors.HexColor("#0f172a")
    muted = colors.HexColor("#475569")
    light_bg = colors.HexColor("#f8fafc")
    border_col = colors.HexColor("#cbd5e1")
    accent_emerald = colors.HexColor("#047857")
    accent_amber = colors.HexColor("#b45309")

    s_company = ParagraphStyle("company", parent=styles["Normal"], fontName="Helvetica-Bold", fontSize=13, leading=16, textColor=dark)
    s_small = ParagraphStyle("small", parent=styles["Normal"], fontName="Helvetica", fontSize=8, leading=11, textColor=muted)
    s_small_bold = ParagraphStyle("small_bold", parent=styles["Normal"], fontName="Helvetica-Bold", fontSize=8, leading=11, textColor=dark)
    s_doc_title = ParagraphStyle("doc_title", parent=styles["Normal"], fontName="Helvetica-Bold", fontSize=10, leading=13, textColor=colors.white, alignment=1)
    s_doc_num = ParagraphStyle("doc_num", parent=styles["Normal"], fontName="Helvetica-Bold", fontSize=13, leading=16, textColor=primary, alignment=1)
    s_th = ParagraphStyle("th", parent=styles["Normal"], fontName="Helvetica-Bold", fontSize=7.5, leading=10, textColor=colors.white)
    s_th_r = ParagraphStyle("th_r", parent=s_th, alignment=2)
    s_td = ParagraphStyle("td", parent=styles["Normal"], fontName="Helvetica", fontSize=8, leading=10.5, textColor=dark)
    s_td_r = ParagraphStyle("td_r", parent=s_td, alignment=2)
    s_td_bold_r = ParagraphStyle("td_b_r", parent=s_small_bold, alignment=2)
    s_cufe = ParagraphStyle("cufe", parent=styles["Normal"], fontName="Courier", fontSize=6.8, leading=9, textColor=dark)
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
        banner_tbl = Table([[Paragraph(f"<b>{banner_txt}</b>", ParagraphStyle("b", parent=s_small, textColor=accent_amber, alignment=1))]], colWidths=[18.8 * cm])
        banner_tbl.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, -1), colors.HexColor("#fef3c7")),
            ("BOX", (0, 0), (-1, -1), 0.7, colors.HexColor("#f59e0b")),
            ("TOPPADDING", (0, 0), (-1, -1), 4),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
        ]))
        story.append(banner_tbl)
        story.append(Spacer(1, 4 * mm))

    # 2. Encabezado: Emisor (izq) + Caja Documento (der)
    issuer_html = (
        f"<b>{config.company_name}</b><br/>"
        f"<b>NIT:</b> {nit_clean}-{dv} · {regime_text} ({config.company_tax_level_code or 'O-48'})<br/>"
        f"{config.company_address or ''} · {config.company_city_name or 'Bucaramanga'}, {config.company_department_name or 'Santander'}<br/>"
        f"Tel: {config.company_phone or '-'} · Email: {config.company_email or '-'}"
    )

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

    header_tbl = Table(
        [[Paragraph(issuer_html, s_small), doc_box]],
        colWidths=[11.4 * cm, 7.4 * cm],
    )
    header_tbl.setStyle(TableStyle([
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("LEFTPADDING", (0, 0), (-1, -1), 0),
        ("RIGHTPADDING", (0, 0), (-1, -1), 0),
    ]))
    story.append(header_tbl)
    story.append(Spacer(1, 4 * mm))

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
        ("TOPPADDING", (0, 0), (-1, -1), 6),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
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

    story.append(Spacer(1, 4 * mm))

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
            Paragraph(f"{rate:g}%", s_td_r),
            Paragraph(_fmt_cop(line.price_total), s_td_bold_r),
        ])

    items_tbl = Table(
        table_data,
        colWidths=[0.8 * cm, 7.0 * cm, 2.7 * cm, 1.4 * cm, 2.5 * cm, 1.4 * cm, 3.0 * cm],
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
    story.append(Spacer(1, 4 * mm))

    # 5. Desglose de Impuestos (izq) + Resumen Totales (der)
    grouped = _group_taxes_by_rate(move.invoice_lines)
    tax_rows = [[Paragraph("<b>Tarifa IVA</b>", s_small_bold), Paragraph("<b>Base Gravable</b>", s_td_bold_r), Paragraph("<b>Valor IVA</b>", s_td_bold_r)]]
    for rate, (b_amt, t_amt) in sorted(grouped.items(), reverse=True):
        label_r = "Sin IVA / Excluido (0%)" if rate == 0 else f"IVA {rate:g}%"
        tax_rows.append([
            Paragraph(label_r, s_small),
            Paragraph(_fmt_cop(b_amt), s_td_r),
            Paragraph(_fmt_cop(t_amt), s_td_r),
        ])

    tax_tbl = Table(tax_rows, colWidths=[3.8 * cm, 3.2 * cm, 3.0 * cm])
    tax_tbl.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#e2e8f0")),
        ("GRID", (0, 0), (-1, -1), 0.4, border_col),
        ("TOPPADDING", (0, 0), (-1, -1), 4),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
        ("LEFTPADDING", (0, 0), (-1, -1), 5),
        ("RIGHTPADDING", (0, 0), (-1, -1), 5),
    ]))

    totals_rows = [
        [Paragraph("Subtotal (Base Gravable):", s_small), Paragraph(_fmt_cop(move.amount_untaxed), s_td_bold_r)],
        [Paragraph("Total Impuestos (IVA):", s_small), Paragraph(_fmt_cop(move.amount_tax), s_td_bold_r)],
        [
            Paragraph("<b>TOTAL A PAGAR (COP):</b>", ParagraphStyle("t", parent=s_small_bold, fontSize=8.8, textColor=colors.white)),
            Paragraph(f"<b>{_fmt_cop(move.amount_total)}</b>", ParagraphStyle("tv", parent=s_td_bold_r, fontSize=9.5, textColor=colors.white)),
        ],
    ]
    if move.amount_residual is not None and not is_nc:
        totals_rows.append([
            Paragraph("Saldo Pendiente:", s_small),
            Paragraph(_fmt_cop(move.amount_residual), ParagraphStyle("sr", parent=s_td_bold_r, textColor=accent_emerald if move.amount_residual <= 0 else colors.HexColor("#dc2626"))),
        ])

    totals_tbl = Table(totals_rows, colWidths=[4.7 * cm, 3.3 * cm])
    totals_tbl.setStyle(TableStyle([
        ("BACKGROUND", (0, 2), (-1, 2), header_bg),
        ("BOX", (0, 0), (-1, -1), 0.6, border_col),
        ("LINEBELOW", (0, 0), (-1, 1), 0.4, border_col),
        ("TOPPADDING", (0, 0), (-1, -1), 5),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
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

    if move.narration:
        story.append(Spacer(1, 3 * mm))
        story.append(Paragraph(f"<b>Observaciones:</b> {move.narration}", s_small))

    story.append(Spacer(1, 5 * mm))

    # 6. Bloque Legal DIAN: Código QR + CUFE/CUDE + Resolución de Numeración
    res_text = (
        f"<b>Resolución de Facturación Electrónica DIAN N° {config.resolution_number or '18760000001'}</b> "
        f"de fecha {config.resolution_date or '2026-01-01'} · "
        f"Prefijo <b>{config.resolution_prefix or 'SETP'}</b> · "
        f"Rango autorizado del {config.resolution_from or 990000000} al {config.resolution_to or 995000000} · "
        f"Vigencia: {config.resolution_date_from or '2026-01-01'} a {config.resolution_date_to or '2028-01-01'}."
    )

    if stamp and stamp.cufe:
        qr_png = generate_qr_png_bytes(stamp.qr_data or f"https://catalogo-vpfe.dian.gov.co/document/searchqr?documentkey={stamp.cufe}")
        qr_img = Image(io.BytesIO(qr_png), width=3.1 * cm, height=3.1 * cm)
        code_label = "CUDE (Código Único de Documento Electrónico)" if (is_nc or is_nd) else "CUFE (Código Único de Factura Electrónica)"
        sig_label = "Firma Digital XAdES-EPES (.p12 Oficial)" if stamp.is_signed_real else "Firma Digital XAdES-EPES (Prueba Local)"

        dian_info = (
            f"<b>Estado DIAN:</b> {stamp.status.upper()} (Cód. {stamp.dian_status_code or '00'}) · {sig_label}<br/>"
            f"<b>{code_label}:</b><br/>"
            f"<font name='Courier' size='6.8'>{stamp.cufe}</font><br/><br/>"
            f"{res_text}"
        )
        dian_box = Table([[qr_img, Paragraph(dian_info, s_small)]], colWidths=[3.5 * cm, 15.3 * cm])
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

    story.append(Spacer(1, 5 * mm))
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
    """
    Empaqueta el archivo .ZIP oficial para enviar al cliente (exactamente igual que Siigo):
      - RepresentacionGrafica_{numero}.pdf
      - AttachedDocument_{numero}.xml (o XML UBL 2.1 firmado)
    """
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
