"""
Servicio de envío de Factura Electrónica por Correo Electrónico (SMTP)
Envía al cliente un correo profesional HTML con el paquete ZIP adjunto (PDF + AttachedDocument XML),
replicando el flujo oficial de entrega al adquiriente de Siigo / DIAN.
"""

import datetime
import smtplib
from email.mime.application import MIMEApplication
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from typing import Dict, Optional

from sqlalchemy.orm import Session

from backend.app.core.crypto import decrypt_secret
from backend.app.models.models import AccountMove, DianConfig
from backend.app.services.invoice_pdf_service import _fmt_cop, build_client_delivery_zip


def test_smtp_connection(config: DianConfig) -> Dict[str, object]:
    """Verifica conexión y autenticación contra el servidor SMTP configurado."""
    if not config.smtp_host or not config.smtp_user or not config.smtp_password:
        return {
            "success": False,
            "message": "Debes configurar Servidor SMTP, Usuario y Contraseña de aplicación para probar el correo.",
        }
    port = int(config.smtp_port or 587)
    try:
        if port == 465:
            server = smtplib.SMTP_SSL(config.smtp_host, port, timeout=12)
        else:
            server = smtplib.SMTP(config.smtp_host, port, timeout=12)
            if config.smtp_use_tls:
                server.starttls()
        server.login(config.smtp_user, decrypt_secret(config.smtp_password) or "")
        server.quit()
        return {
            "success": True,
            "message": f"Conexión SMTP exitosa con {config.smtp_host}:{port} como {config.smtp_user}.",
        }
    except Exception as e:
        return {
            "success": False,
            "message": f"Error conectando a SMTP ({config.smtp_host}:{port}): {str(e)}",
        }


def send_electronic_invoice_email(
    db: Session,
    config: DianConfig,
    move: AccountMove,
    recipient_email: Optional[str] = None,
    custom_message: Optional[str] = None,
    origin_invoice: Optional[AccountMove] = None,
) -> Dict[str, object]:
    """Envía el correo con PDF + AttachedDocument XML en un archivo .ZIP al cliente."""
    to_email = (recipient_email or (move.partner.email if move.partner else None) or "").strip()
    if not to_email:
        raise ValueError("El cliente no tiene un correo electrónico registrado. Ingresa uno para enviar la factura.")

    if not config.smtp_host or not config.smtp_user or not config.smtp_password:
        raise ValueError(
            "El servidor de correo SMTP no está configurado. Configura tu correo (ej. Gmail con contraseña de aplicación) en Configuración DIAN > Correo SMTP."
        )

    stamp = move.dian_stamp
    doc_num = stamp.dian_number if stamp and stamp.dian_number else move.name
    is_nc = move.move_type == "out_refund"
    is_nd = move.move_type == "out_debit"
    doc_title = "Nota Crédito Electrónica" if is_nc else ("Nota Débito Electrónica" if is_nd else "Factura Electrónica de Venta")

    zip_bytes = build_client_delivery_zip(config, move, origin_invoice=origin_invoice)
    zip_filename = f"{doc_num.replace('/', '-')}_DIAN.zip"

    from_name = config.smtp_from_name or config.company_name or "Facturación Electrónica"
    subject = f"{config.company_nit};{config.company_name};{doc_num};01;{config.company_name}" if not (is_nc or is_nd) else f"{doc_title} {doc_num} - {config.company_name}"

    cufe_block = (
        f"<p style='font-size:11px;color:#475569;word-break:break-all;'><b>{'CUDE' if (is_nc or is_nd) else 'CUFE'}:</b> {stamp.cufe}</p>"
        if stamp and stamp.cufe
        else ""
    )
    extra_msg = f"<p style='color:#334155;'>{custom_message}</p>" if custom_message else ""

    html_body = f"""
    <div style="font-family:Arial,sans-serif;max-width:620px;margin:0 auto;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">
      <div style="background:#1d4ed8;color:#ffffff;padding:20px 24px;">
        <h2 style="margin:0;font-size:18px;">{config.company_name}</h2>
        <p style="margin:4px 0 0;font-size:12px;opacity:0.9;">{doc_title} N° {doc_num}</p>
      </div>
      <div style="padding:22px 24px;color:#0f172a;font-size:14px;line-height:1.5;">
        <p>Estimado(a) <b>{move.partner.name if move.partner else 'Cliente'}</b>,</p>
        <p>Adjunto encontrará el paquete electrónico oficial (.ZIP) con la <b>Representación Gráfica (PDF)</b> y el <b>AttachedDocument XML UBL 2.1</b> de su {doc_title.lower()}.</p>
        {extra_msg}
        <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:14px;margin:16px 0;">
          <p style="margin:0 0 6px;"><b>Documento:</b> {doc_num}</p>
          <p style="margin:0 0 6px;"><b>Fecha de Expedición:</b> {move.invoice_date}</p>
          <p style="margin:0;"><b>Valor Total:</b> <span style="color:#1d4ed8;font-weight:bold;">{_fmt_cop(move.amount_total)} COP</span></p>
        </div>
        {cufe_block}
        <p style="font-size:12px;color:#64748b;margin-top:20px;">Este correo fue generado automáticamente desde el ERP de Facturación Electrónica DIAN.</p>
      </div>
    </div>
    """

    msg = MIMEMultipart("mixed")
    msg["Subject"] = subject
    msg["From"] = f"{from_name} <{config.smtp_user}>"
    msg["To"] = to_email

    msg.attach(MIMEText(html_body, "html", "utf-8"))

    part = MIMEApplication(zip_bytes, _subtype="zip")
    part.add_header("Content-Disposition", "attachment", filename=zip_filename)
    msg.attach(part)

    port = int(config.smtp_port or 587)
    if port == 465:
        server = smtplib.SMTP_SSL(config.smtp_host, port, timeout=15)
    else:
        server = smtplib.SMTP(config.smtp_host, port, timeout=15)
        if config.smtp_use_tls:
            server.starttls()

    server.login(config.smtp_user, decrypt_secret(config.smtp_password) or "")
    server.sendmail(config.smtp_user, [to_email], msg.as_string())
    server.quit()

    if stamp:
        stamp.email_sent = True
        stamp.email_sent_to = to_email
        stamp.email_sent_at = datetime.datetime.utcnow()
        db.commit()

    return {
        "success": True,
        "sent_to": to_email,
        "attachment": zip_filename,
        "message": f"Factura electrónica enviada exitosamente a {to_email} con PDF + AttachedDocument XML.",
    }
