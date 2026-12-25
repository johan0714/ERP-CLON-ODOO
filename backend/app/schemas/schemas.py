from datetime import datetime, date
from typing import List, Optional
from pydantic import BaseModel, Field


# --- PARTNERS / CONTACTS ---
class PartnerBase(BaseModel):
    name: str
    is_company: bool = False
    email: Optional[str] = None
    phone: Optional[str] = None
    vat: Optional[str] = None
    street: Optional[str] = None
    city: Optional[str] = None
    country: str = "Colombia"
    is_customer: bool = True
    is_supplier: bool = False
    comment: Optional[str] = None


class PartnerCreate(PartnerBase):
    pass


class PartnerOut(PartnerBase):
    id: int
    active: bool
    created_at: datetime

    class Config:
        from_attributes = True


# --- PRODUCTS ---
class ProductBase(BaseModel):
    name: str
    default_code: Optional[str] = None
    barcode: Optional[str] = None
    type: str = "product"
    list_price: float = Field(default=0.0, ge=0)
    standard_price: float = Field(default=0.0, ge=0)
    uom_name: str = "Unidades"
    default_tax_percent: Optional[float] = 0.0
    description: Optional[str] = None
    image_url: Optional[str] = None


class ProductCreate(ProductBase):
    initial_qty: Optional[float] = 0.0
    qty_available: Optional[float] = None


class ProductOut(ProductBase):
    id: int
    qty_available: float
    active: bool
    created_at: datetime

    class Config:
        from_attributes = True


# --- STOCK MOVES & PICKING ---
class StockMoveOut(BaseModel):
    id: int
    product_id: int
    name: str
    product_uom_qty: float
    quantity_done: float
    state: str
    product: Optional[ProductOut] = None

    class Config:
        from_attributes = True


class StockPickingOut(BaseModel):
    id: int
    name: str
    partner_id: Optional[int] = None
    picking_type: str
    origin: Optional[str] = None
    state: str
    scheduled_date: datetime
    date_done: Optional[datetime] = None
    note: Optional[str] = None
    created_at: datetime
    partner: Optional[PartnerOut] = None
    move_lines: List[StockMoveOut] = []

    class Config:
        from_attributes = True


class StockPickingValidate(BaseModel):
    lines: Optional[List[dict]] = None


# --- SALE ORDER ---
class SaleOrderLineCreate(BaseModel):
    product_id: int
    name: Optional[str] = None
    uom_name: Optional[str] = None
    product_uom_qty: float = Field(default=1.0, gt=0)
    price_unit: float
    tax_percent: float = 19.0


class SaleOrderLineOut(BaseModel):
    id: int
    product_id: int
    name: str
    uom_name: Optional[str] = None
    product_uom_qty: float
    qty_delivered: float
    qty_invoiced: float
    price_unit: float
    tax_percent: float
    price_subtotal: float
    price_total: float
    product: Optional[ProductOut] = None

    class Config:
        from_attributes = True


class SaleOrderCreate(BaseModel):
    partner_id: int
    note: Optional[str] = None
    auto_confirm: bool = False
    lines: List[SaleOrderLineCreate]


class SaleOrderOut(BaseModel):
    id: int
    name: str
    partner_id: int
    date_order: datetime
    state: str
    invoice_status: str
    delivery_status: str
    amount_untaxed: float
    amount_tax: float
    amount_total: float
    note: Optional[str] = None
    created_at: datetime
    partner: Optional[PartnerOut] = None
    order_lines: List[SaleOrderLineOut] = []
    
    # Counts for smart buttons
    pickings_count: int = 0
    invoices_count: int = 0

    class Config:
        from_attributes = True


# --- INVOICE & PAYMENTS ---
class AccountMoveLineCreate(BaseModel):
    product_id: Optional[int] = None
    name: str
    uom_name: Optional[str] = "Unidades"
    quantity: float = Field(default=1.0, gt=0)
    price_unit: float
    tax_percent: float = 19.0


class AccountMoveCreate(BaseModel):
    partner_id: int
    move_type: str = "out_invoice"  # out_invoice, out_refund, out_debit, in_invoice
    invoice_date: Optional[date] = None
    invoice_date_due: Optional[date] = None
    payment_form: str = "1"  # 1: Contado, 2: Crédito
    payment_means_code: str = "10"  # 10: Efectivo, 42: Transferencia, 48: Tarjeta Crédito, 49: Tarjeta Débito
    invoice_origin: Optional[str] = None  # Referencia externa (ej. N° factura proveedor)
    narration: Optional[str] = None
    auto_post: bool = False
    update_product_cost: bool = True  # Para compras: actualizar costo estándar en inventario
    lines: List[AccountMoveLineCreate]


class CreditDebitNoteCreate(BaseModel):
    note_type: str = "out_refund"  # out_refund (Nota Crédito) o out_debit (Nota Débito)
    discrepancy_code: str = "2"  # NC: 1=Devolución parcial, 2=Anulación, 3=Rebaja/Descuento, 4=Ajuste precio, 5=Otros; ND: 1=Intereses, 2=Gastos por cobrar, 3=Cambio del valor, 4=Otros
    discrepancy_reason: str = "Anulación de factura electrónica"
    lines: Optional[List[AccountMoveLineCreate]] = None  # Si se omite en NC, toma todas las líneas de la factura original
    auto_post: bool = True


class AccountMoveLineOut(BaseModel):
    id: int
    product_id: Optional[int] = None
    name: str
    uom_name: Optional[str] = None
    quantity: float
    price_unit: float
    tax_percent: float
    price_subtotal: float
    price_total: float
    product: Optional[ProductOut] = None

    class Config:
        from_attributes = True


class AccountPaymentCreate(BaseModel):
    amount: float = Field(..., gt=0)
    payment_method: str = "transfer"
    memo: Optional[str] = None


class AccountPaymentOut(BaseModel):
    id: int
    name: str
    move_id: int
    partner_id: int
    amount: float
    payment_date: date
    payment_method: str
    memo: Optional[str] = None
    created_at: datetime

    class Config:
        from_attributes = True


class DianInvoiceStampOut(BaseModel):
    id: int
    document_type: Optional[str] = "Invoice"
    environment: Optional[str] = "simulation"
    status: str
    cufe: Optional[str] = None
    dian_number: Optional[str] = None
    issue_time: Optional[str] = None
    qr_data: Optional[str] = None
    pdf_url: Optional[str] = None
    xml_url: Optional[str] = None
    dian_track_id: Optional[str] = None
    dian_status_code: Optional[str] = None
    dian_status_message: Optional[str] = None
    is_signed_real: Optional[bool] = False
    email_sent: Optional[bool] = False
    email_sent_to: Optional[str] = None
    email_sent_at: Optional[datetime] = None
    created_at: datetime

    class Config:
        from_attributes = True


class AccountMoveOut(BaseModel):
    id: int
    name: str
    move_type: str
    partner_id: int
    sale_order_id: Optional[int] = None
    origin_invoice_id: Optional[int] = None
    invoice_date: date
    invoice_date_due: Optional[date] = None
    state: str
    payment_state: str
    payment_form: Optional[str] = "1"
    payment_means_code: Optional[str] = "10"
    amount_untaxed: float
    amount_tax: float
    amount_total: float
    amount_residual: float
    invoice_origin: Optional[str] = None
    discrepancy_code: Optional[str] = None
    discrepancy_reason: Optional[str] = None
    narration: Optional[str] = None
    created_at: datetime
    partner: Optional[PartnerOut] = None
    invoice_lines: List[AccountMoveLineOut] = []
    payments: List[AccountPaymentOut] = []
    dian_stamp: Optional[DianInvoiceStampOut] = None

    class Config:
        from_attributes = True


class DianConfigIn(BaseModel):
    provider: str = "dian_direct"
    is_sandbox: bool = True
    operation_mode: str = "simulation"  # simulation, habilitacion, produccion
    client_id: Optional[str] = None
    client_secret: Optional[str] = None
    token: Optional[str] = None
    company_nit: Optional[str] = "901458921"
    company_dv: Optional[str] = "3"
    company_name: Optional[str] = "Pedro Ramón Albarracín - Lubricantes & Filtros"
    company_trade_name: Optional[str] = None
    company_type_organization: Optional[str] = "1"
    company_type_regime: Optional[str] = "48"
    company_tax_level_code: Optional[str] = "O-48"
    company_address: Optional[str] = "Carrera 15 # 22-45, Vía Palenque"
    company_city_code: Optional[str] = "68001"
    company_city_name: Optional[str] = "Bucaramanga"
    company_department_code: Optional[str] = "68"
    company_department_name: Optional[str] = "Santander"
    company_email: Optional[str] = "facturacion@empresa.com"
    company_phone: Optional[str] = "+57 315 000 0000"
    company_merchant_registration: Optional[str] = "0000000-00"
    software_id: Optional[str] = None
    software_pin: Optional[str] = None
    test_set_id: Optional[str] = None
    resolution_number: Optional[str] = "18760000001"
    resolution_date: Optional[str] = "2026-01-01"
    resolution_date_from: Optional[str] = "2026-01-01"
    resolution_date_to: Optional[str] = "2028-01-01"
    resolution_prefix: Optional[str] = "SETP"
    resolution_from: Optional[int] = 990000000
    resolution_to: Optional[int] = 995000000
    resolution_current: Optional[int] = 990000001
    technical_key: Optional[str] = "fc8eac422eba16e22ffd8c6f94b3f40a6e38162c"
    nc_prefix: Optional[str] = "NC"
    nc_current: Optional[int] = 1
    nd_prefix: Optional[str] = "ND"
    nd_current: Optional[int] = 1
    smtp_host: Optional[str] = None
    smtp_port: Optional[int] = 587
    smtp_user: Optional[str] = None
    smtp_password: Optional[str] = None
    smtp_from_name: Optional[str] = None
    smtp_use_tls: Optional[bool] = True
    default_tax_percent: Optional[float] = 0.0
    bank_info: Optional[str] = None
    invoice_footer_note: Optional[str] = None


class SmtpConfigIn(BaseModel):
    smtp_host: Optional[str] = None
    smtp_port: Optional[int] = 587
    smtp_user: Optional[str] = None
    smtp_password: Optional[str] = None
    smtp_from_name: Optional[str] = None
    smtp_use_tls: Optional[bool] = True


class DianConfigOut(DianConfigIn):
    id: int
    cert_filename: Optional[str] = None
    cert_subject: Optional[str] = None
    cert_issuer: Optional[str] = None
    cert_valid_until: Optional[str] = None
    has_certificate: bool = False
    has_logo: bool = False
    has_smtp_password: bool = False
    updated_at: datetime

    class Config:
        from_attributes = True


class SendInvoiceEmailIn(BaseModel):
    recipient_email: Optional[str] = None
    custom_message: Optional[str] = None

