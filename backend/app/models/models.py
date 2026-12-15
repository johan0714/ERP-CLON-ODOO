from datetime import datetime, date
from typing import List, Optional
from sqlalchemy import (
    Column, Integer, String, Float, Boolean, DateTime, Date, ForeignKey, Text, Enum
)
from sqlalchemy.orm import relationship
from backend.app.core.database import Base


class IrSequence(Base):
    __tablename__ = "ir_sequence"

    id = Column(Integer, primary_key=True, index=True)
    code = Column(String(64), unique=True, index=True, nullable=False)
    name = Column(String(128), nullable=False)
    prefix = Column(String(32), default="")
    padding = Column(Integer, default=4)
    next_number = Column(Integer, default=1)

    @classmethod
    def get_next(cls, db, code: str) -> str:
        seq = db.query(cls).filter(cls.code == code).with_for_update().first()
        if not seq:
            # Fallback default sequence
            seq = cls(code=code, name=code, prefix=code[:3].upper() + "-", padding=4, next_number=1)
            db.add(seq)
            db.flush()
        num_str = str(seq.next_number).zfill(seq.padding)
        result = f"{seq.prefix}{num_str}"
        seq.next_number += 1
        db.commit()
        return result


class ResUser(Base):
    __tablename__ = "res_users"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(128), nullable=False)
    email = Column(String(255), unique=True, index=True, nullable=False)
    hashed_password = Column(String(255), nullable=False)
    role = Column(String(32), default="employee")  # 'admin' o 'employee'
    active = Column(Boolean, default=True)
    city = Column(String(128), nullable=True)  # Ciudad/Sede desde donde opera
    avatar_color = Column(String(32), default="bg-indigo-600")
    created_at = Column(DateTime, default=datetime.utcnow)


class ResPartner(Base):
    __tablename__ = "res_partner"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(255), nullable=False, index=True)
    is_company = Column(Boolean, default=False)
    email = Column(String(255), nullable=True)
    phone = Column(String(64), nullable=True)
    vat = Column(String(64), nullable=True)  # Tax ID / CIF / RUT / RFC
    street = Column(String(255), nullable=True)
    city = Column(String(128), nullable=True)
    country = Column(String(64), default="Colombia")
    is_customer = Column(Boolean, default=True)
    is_supplier = Column(Boolean, default=False)
    active = Column(Boolean, default=True)
    comment = Column(Text, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)

    # Relationships
    sale_orders = relationship("SaleOrder", back_populates="partner")
    pickings = relationship("StockPicking", back_populates="partner")
    invoices = relationship("AccountMove", back_populates="partner")


class ProductProduct(Base):
    __tablename__ = "product_product"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(255), nullable=False, index=True)
    default_code = Column(String(64), nullable=True, index=True)  # SKU
    barcode = Column(String(64), nullable=True)
    type = Column(String(32), default="product")  # 'product' (almacenable), 'service', 'consu'
    list_price = Column(Float, default=0.0)  # Precio de venta
    standard_price = Column(Float, default=0.0)  # Coste
    qty_available = Column(Float, default=0.0)  # Stock actual disponible
    uom_name = Column(String(32), default="Unidades")
    default_tax_percent = Column(Float, default=0.0)  # IVA por defecto (0% lubricantes, 19% filtros/servicios, 5% reducido)
    active = Column(Boolean, default=True)
    description = Column(Text, nullable=True)
    image_url = Column(String(500), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)


class StockPicking(Base):
    __tablename__ = "stock_picking"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(64), unique=True, index=True)  # WH/OUT/0001
    partner_id = Column(Integer, ForeignKey("res_partner.id"), nullable=True)
    picking_type = Column(String(32), default="outgoing")  # 'outgoing' (entrega a cliente), 'incoming' (recepción)
    origin = Column(String(64), nullable=True, index=True)  # 'SO-0001'
    state = Column(String(32), default="draft")  # draft, waiting, assigned (listo), done (transferido), cancel
    scheduled_date = Column(DateTime, default=datetime.utcnow)
    date_done = Column(DateTime, nullable=True)
    note = Column(Text, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)

    partner = relationship("ResPartner", back_populates="pickings")
    move_lines = relationship("StockMove", back_populates="picking", cascade="all, delete-orphan")


class StockMove(Base):
    __tablename__ = "stock_move"

    id = Column(Integer, primary_key=True, index=True)
    picking_id = Column(Integer, ForeignKey("stock_picking.id"), nullable=False)
    product_id = Column(Integer, ForeignKey("product_product.id"), nullable=False)
    name = Column(String(255), nullable=False)
    uom_name = Column(String(64), nullable=True)
    product_uom_qty = Column(Float, default=1.0)  # Cantidad demandada
    quantity_done = Column(Float, default=0.0)  # Cantidad entregada/recibida
    state = Column(String(32), default="draft")

    picking = relationship("StockPicking", back_populates="move_lines")
    product = relationship("ProductProduct")


class SaleOrder(Base):
    __tablename__ = "sale_order"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(64), unique=True, index=True)  # SO-0001
    partner_id = Column(Integer, ForeignKey("res_partner.id"), nullable=False)
    date_order = Column(DateTime, default=datetime.utcnow)
    state = Column(String(32), default="draft")  # draft (presupuesto), sent, sale (pedido de venta), done, cancel
    invoice_status = Column(String(32), default="no")  # 'no', 'to_invoice', 'invoiced'
    delivery_status = Column(String(32), default="pending")  # 'pending', 'partial', 'delivered'
    
    amount_untaxed = Column(Float, default=0.0)
    amount_tax = Column(Float, default=0.0)
    amount_total = Column(Float, default=0.0)
    note = Column(Text, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)

    partner = relationship("ResPartner", back_populates="sale_orders")
    order_lines = relationship("SaleOrderLine", back_populates="order", cascade="all, delete-orphan")
    invoices = relationship("AccountMove", back_populates="sale_order")


class SaleOrderLine(Base):
    __tablename__ = "sale_order_line"

    id = Column(Integer, primary_key=True, index=True)
    order_id = Column(Integer, ForeignKey("sale_order.id"), nullable=False)
    product_id = Column(Integer, ForeignKey("product_product.id"), nullable=False)
    name = Column(String(255), nullable=False)
    uom_name = Column(String(64), nullable=True)
    product_uom_qty = Column(Float, default=1.0)
    qty_delivered = Column(Float, default=0.0)
    qty_invoiced = Column(Float, default=0.0)
    price_unit = Column(Float, default=0.0)
    tax_percent = Column(Float, default=19.0)
    price_subtotal = Column(Float, default=0.0)
    price_total = Column(Float, default=0.0)

    order = relationship("SaleOrder", back_populates="order_lines")
    product = relationship("ProductProduct")


class AccountMove(Base):
    __tablename__ = "account_move"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(64), unique=True, index=True)  # INV-2026-0001 / SETP990000001 / NC-0001 / ND-0001
    move_type = Column(String(32), default="out_invoice")  # out_invoice, out_refund (Nota Crédito), out_debit (Nota Débito), in_invoice
    partner_id = Column(Integer, ForeignKey("res_partner.id"), nullable=False)
    sale_order_id = Column(Integer, ForeignKey("sale_order.id"), nullable=True)
    origin_invoice_id = Column(Integer, ForeignKey("account_move.id"), nullable=True)
    invoice_date = Column(Date, default=date.today)
    invoice_date_due = Column(Date, nullable=True)
    
    state = Column(String(32), default="draft")  # draft, posted, cancel
    payment_state = Column(String(32), default="not_paid")  # not_paid, partial, paid
    payment_form = Column(String(8), default="1")  # 1: Contado, 2: Crédito
    payment_means_code = Column(String(8), default="10")  # 10: Efectivo, 42: Consignación/Transferencia, 48: Tarjeta Crédito, 49: Tarjeta Débito
    
    amount_untaxed = Column(Float, default=0.0)
    amount_tax = Column(Float, default=0.0)
    amount_total = Column(Float, default=0.0)
    amount_residual = Column(Float, default=0.0)  # Monto pendiente de cobro
    
    invoice_origin = Column(String(64), nullable=True)
    discrepancy_code = Column(String(8), nullable=True)  # Código concepto DIAN NC/ND (1..5)
    discrepancy_reason = Column(String(255), nullable=True)  # Motivo de Nota Crédito/Débito
    narration = Column(Text, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)

    partner = relationship("ResPartner", back_populates="invoices")
    sale_order = relationship("SaleOrder", back_populates="invoices")
    origin_invoice = relationship("AccountMove", remote_side=[id], foreign_keys=[origin_invoice_id])
    invoice_lines = relationship("AccountMoveLine", back_populates="move", cascade="all, delete-orphan")
    payments = relationship("AccountPayment", back_populates="move", cascade="all, delete-orphan")
    dian_stamp = relationship("DianInvoiceStamp", back_populates="move", uselist=False, cascade="all, delete-orphan")


class AccountMoveLine(Base):
    __tablename__ = "account_move_line"

    id = Column(Integer, primary_key=True, index=True)
    move_id = Column(Integer, ForeignKey("account_move.id"), nullable=False)
    product_id = Column(Integer, ForeignKey("product_product.id"), nullable=True)
    name = Column(String(255), nullable=False)
    uom_name = Column(String(64), nullable=True)
    quantity = Column(Float, default=1.0)
    price_unit = Column(Float, default=0.0)
    tax_percent = Column(Float, default=19.0)
    price_subtotal = Column(Float, default=0.0)
    price_total = Column(Float, default=0.0)

    move = relationship("AccountMove", back_populates="invoice_lines")
    product = relationship("ProductProduct")


class AccountPayment(Base):
    __tablename__ = "account_payment"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(64), unique=True, index=True)  # PAY-0001
    move_id = Column(Integer, ForeignKey("account_move.id"), nullable=False)
    partner_id = Column(Integer, ForeignKey("res_partner.id"), nullable=False)
    amount = Column(Float, default=0.0)
    payment_date = Column(Date, default=date.today)
    payment_method = Column(String(32), default="transfer")  # transfer, cash, card
    memo = Column(String(255), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)

    move = relationship("AccountMove", back_populates="payments")


class DianInvoiceStamp(Base):
    __tablename__ = "dian_invoice_stamp"

    id = Column(Integer, primary_key=True, index=True)
    move_id = Column(Integer, ForeignKey("account_move.id"), unique=True, index=True, nullable=False)
    document_type = Column(String(32), default="Invoice")  # Invoice, CreditNote, DebitNote
    environment = Column(String(32), default="simulation")  # simulation, habilitacion, produccion
    status = Column(String(32), default="accepted")  # accepted, pending, rejected, simulated
    cufe = Column(String(128), nullable=True, index=True)  # CUFE (Factura) o CUDE (NC/ND)
    dian_number = Column(String(64), nullable=True)
    issue_time = Column(String(32), nullable=True)  # HH:MM:SS-05:00
    qr_data = Column(Text, nullable=True)
    pdf_url = Column(String(500), nullable=True)
    xml_url = Column(String(500), nullable=True)
    xml_content = Column(Text, nullable=True)  # XML UBL 2.1 firmado (XAdES-EPES)
    attached_document_xml = Column(Text, nullable=True)  # Sobre AttachedDocument oficial DIAN
    dian_track_id = Column(String(128), nullable=True)  # TrackId / ZipKey DIAN
    dian_status_code = Column(String(32), nullable=True)  # 00 = Aceptada, 99 = Rechazada
    dian_status_message = Column(Text, nullable=True)
    dian_application_response = Column(Text, nullable=True)
    is_signed_real = Column(Boolean, default=False)
    email_sent = Column(Boolean, default=False)
    email_sent_to = Column(String(255), nullable=True)
    email_sent_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)

    move = relationship("AccountMove", back_populates="dian_stamp")


class DianConfig(Base):
    __tablename__ = "dian_config"

    id = Column(Integer, primary_key=True, index=True)
    provider = Column(String(32), default="dian_direct")  # dian_direct (Software Propio)
    is_sandbox = Column(Boolean, default=True)
    operation_mode = Column(String(32), default="simulation")  # simulation, habilitacion, produccion

    # Legacy Factus fields (kept for backward compatibility)
    client_id = Column(String(255), nullable=True)
    client_secret = Column(String(255), nullable=True)
    token = Column(Text, nullable=True)

    # Datos fiscales del Emisor (Empresa / Persona)
    company_nit = Column(String(32), default="901458921")
    company_dv = Column(String(4), default="3")
    company_name = Column(String(255), default="Pedro Ramón Albarracín - Lubricantes & Filtros")
    company_trade_name = Column(String(255), nullable=True)
    company_type_organization = Column(String(8), default="1")  # 1: Persona Jurídica, 2: Persona Natural
    company_type_regime = Column(String(8), default="48")  # 48: Responsable de IVA, 49: No Responsable de IVA
    company_tax_level_code = Column(String(32), default="O-48")  # O-13, O-15, O-23, O-47, O-48, R-99-PN
    company_address = Column(String(255), default="Carrera 15 # 22-45, Vía Palenque")
    company_city_code = Column(String(16), default="68001")  # DANE Bucaramanga
    company_city_name = Column(String(128), default="Bucaramanga")
    company_department_code = Column(String(8), default="68")  # DANE Santander
    company_department_name = Column(String(128), default="Santander")
    company_email = Column(String(255), default="facturacion@empresa.com")
    company_phone = Column(String(64), default="+57 315 000 0000")
    company_merchant_registration = Column(String(64), default="0000000-00")

    # Credenciales Software Propio DIAN (MUISCA)
    software_id = Column(String(128), nullable=True)
    software_pin = Column(String(16), nullable=True)
    test_set_id = Column(String(128), nullable=True)

    # Resolución de Facturación DIAN (Formulario 1876)
    resolution_number = Column(String(64), default="18760000001")
    resolution_date = Column(String(16), default="2026-01-01")
    resolution_date_from = Column(String(16), default="2026-01-01")
    resolution_date_to = Column(String(16), default="2028-01-01")
    resolution_prefix = Column(String(16), default="SETP")
    resolution_from = Column(Integer, default=990000000)
    resolution_to = Column(Integer, default=995000000)
    resolution_current = Column(Integer, default=990000001)
    technical_key = Column(String(255), default="fc8eac422eba16e22ffd8c6f94b3f40a6e38162c")
    nc_prefix = Column(String(16), default="NC")
    nc_current = Column(Integer, default=1)
    nd_prefix = Column(String(16), default="ND")
    nd_current = Column(Integer, default=1)

    # Certificado de Firma Digital (.p12 / .pfx)
    cert_filename = Column(String(255), nullable=True)
    cert_p12_base64 = Column(Text, nullable=True)
    cert_password = Column(String(255), nullable=True)
    cert_subject = Column(String(500), nullable=True)
    cert_issuer = Column(String(500), nullable=True)
    cert_valid_until = Column(String(32), nullable=True)

    # Configuración de Correo SMTP (Envío al Cliente)
    smtp_host = Column(String(255), nullable=True)
    smtp_port = Column(Integer, default=587)
    smtp_user = Column(String(255), nullable=True)
    smtp_password = Column(String(255), nullable=True)
    smtp_from_name = Column(String(255), nullable=True)
    smtp_use_tls = Column(Boolean, default=True)

    # Preferencia fiscal por defecto para líneas libres / nuevos ítems
    default_tax_percent = Column(Float, default=0.0)

    # Personalización de Representación Gráfica PDF (estilo Siigo)
    company_logo_base64 = Column(Text, nullable=True)
    company_logo_mime = Column(String(64), nullable=True)
    bank_info = Column(Text, nullable=True)
    invoice_footer_note = Column(Text, nullable=True)

    updated_at = Column(DateTime, default=datetime.utcnow)

