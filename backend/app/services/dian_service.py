"""
Motor de Facturación Electrónica DIAN (Software Propio - Anexo Técnico v1.9 / UBL 2.1)
Soporta:
  - Factura Electrónica de Venta (Invoice - 01)
  - Nota Crédito Electrónica (CreditNote - 91)
  - Nota Débito Electrónica (DebitNote - 92)
  - Cálculo oficial de CUFE / CUDE (SHA-384) y Dígito de Verificación (DV) DIAN
  - Firma Digital XAdES-EPES (RSA-SHA256) con certificado .p12/.pfx
  - Empaquetado ZIP + Transmisión SOAP 1.2 WS-Security directa a Web Services DIAN
    (Habilitación: SendTestSetAsync / GetStatusZip; Producción: SendBillSync / GetStatus)
  - Generación de AttachedDocument XML oficial para entrega al cliente
  - Modo Simulación Local (sin certificado .p12 ni costos) para pruebas completas
"""

import base64
import datetime
import hashlib
import io
import logging
import re
import uuid
import zipfile
from typing import Any, Dict, Optional, Tuple

logger = logging.getLogger(__name__)

import requests
from lxml import etree
from sqlalchemy.orm import Session

from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding, rsa
from cryptography.hazmat.primitives.serialization import pkcs12
from cryptography.x509.oid import NameOID

from backend.app.core.crypto import decrypt_secret
from backend.app.models.models import AccountMove, DianConfig, DianInvoiceStamp

# Endpoints oficiales Web Services DIAN Colombia
DIAN_WS_HAB_URL = "https://vpfe-hab.dian.gov.co/WcfDianCustomerServices.svc"
DIAN_WS_PROD_URL = "https://vpfe.dian.gov.co/WcfDianCustomerServices.svc"

DIAN_QR_HAB_BASE = "https://catalogo-vpfe-hab.dian.gov.co/document/searchqr?documentkey="
DIAN_QR_PROD_BASE = "https://catalogo-vpfe.dian.gov.co/document/searchqr?documentkey="

# Política de Firma DIAN v2 oficial
DIAN_SIGNATURE_POLICY_URL = "https://facturaelectronica.dian.gov.co/politicadefirma/v2/politicadefirmav2.pdf"
DIAN_SIGNATURE_POLICY_HASH_SHA256 = "dMoMvtcG5aIzgYo0tIsSQeVJBDnUnfSOfBpxXrmor0Y="

# Namespaces UBL 2.1 / DIAN / XMLDSig / XAdES
NS_CAC = "urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2"
NS_CBC = "urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2"
NS_EXT = "urn:oasis:names:specification:ubl:schema:xsd:CommonExtensionComponents-2"
NS_STS = "dian:gov:co:facturaelectronica:Structures-2-1"
NS_DS = "http://www.w3.org/2000/09/xmldsig#"
NS_XADES = "http://uri.etsi.org/01903/v1.3.2#"
NS_XADES141 = "http://uri.etsi.org/01903/v1.4.1#"
NS_XSI = "http://www.w3.org/2001/XMLSchema-instance"

NS_INVOICE = "urn:oasis:names:specification:ubl:schema:xsd:Invoice-2"
NS_CREDIT_NOTE = "urn:oasis:names:specification:ubl:schema:xsd:CreditNote-2"
NS_DEBIT_NOTE = "urn:oasis:names:specification:ubl:schema:xsd:DebitNote-2"
NS_ATTACHED = "urn:oasis:names:specification:ubl:schema:xsd:AttachedDocument-2"
NS_APP_RESP = "urn:oasis:names:specification:ubl:schema:xsd:ApplicationResponse-2"

# Zona horaria oficial Colombia (UTC-5)
COLOMBIA_TZ = datetime.timezone(datetime.timedelta(hours=-5))

# Mapeo de presentaciones a códigos de unidad de medida UN/ECE DIAN
UOM_DIAN_MAP = {
    "unidad": "94",
    "unidades": "94",
    "tambor": "DR",
    "balde": "BJ",
    "garrafa": "GLL",
    "galon": "GLL",
    "galón": "GLL",
    "caja": "BX",
    "cuarto": "QT",
    "litro": "LTR",
    "servicio": "E48",
}

# Catálogo oficial de códigos de concepto DIAN
NC_CONCEPTS = {
    "1": "Devolución parcial de los bienes y/o no aceptación parcial del servicio",
    "2": "Anulación de factura electrónica",
    "3": "Rebaja o descuento parcial o total",
    "4": "Ajuste de precio",
    "5": "Otros",
}

ND_CONCEPTS = {
    "1": "Intereses",
    "2": "Gastos por cobrar",
    "3": "Cambio del valor",
    "4": "Otros",
}

PAYMENT_MEANS_LABELS = {
    "10": "Efectivo",
    "42": "Consignación bancaria",
    "47": "Transferencia Débito Bancaria",
    "48": "Tarjeta Crédito",
    "49": "Tarjeta Débito",
    "ZZZ": "Acuerdo mutuo",
}


# ==============================================================================
# UTILIDADES FISCALES DIAN
# ==============================================================================

def clean_nit(raw_nit: Optional[str]) -> Tuple[str, str]:
    """
    Extrae NIT numérico limpio (sin puntos ni DV) y calcula el dígito de verificación oficial DIAN.
    Ejemplo: '901.458.921-3' -> ('901458921', '3')
    """
    if not raw_nit:
        return "222222222222", "0"
    cleaned = raw_nit.strip()
    if "-" in cleaned:
        left, _ = cleaned.split("-", 1)
        digits = re.sub(r"\D", "", left)
    else:
        digits = re.sub(r"\D", "", cleaned)
    if not digits:
        return "222222222222", "0"
    return digits, calculate_dian_dv(digits)


def calculate_dian_dv(nit: str) -> str:
    """Algoritmo oficial Módulo 11 de la DIAN para Dígito de Verificación (DV)."""
    digits = re.sub(r"\D", "", nit or "")
    if not digits:
        return "0"
    factors = [3, 7, 13, 17, 19, 23, 29, 37, 41, 43, 47, 53, 59, 67, 71]
    total = 0
    for idx, ch in enumerate(reversed(digits)):
        if idx >= len(factors):
            break
        total += int(ch) * factors[idx]
    remainder = total % 11
    return str(remainder) if remainder in (0, 1) else str(11 - remainder)


def map_uom_to_dian(uom_name: Optional[str]) -> str:
    if not uom_name:
        return "94"
    low = uom_name.lower()
    for key, code in UOM_DIAN_MAP.items():
        if key in low:
            return code
    return "94"


def get_or_create_dian_config(db: Session) -> DianConfig:
    config = db.query(DianConfig).first()
    if not config:
        config = DianConfig(
            provider="dian_direct",
            is_sandbox=True,
            operation_mode="simulation",
            company_nit="901458921",
            company_dv="3",
            company_name="Pedro Ramón Albarracín - Lubricantes & Filtros",
            company_trade_name="Lubricantes & Filtros Santander",
            company_type_organization="1",
            company_type_regime="48",
            company_tax_level_code="O-48",
            company_address="Carrera 15 # 22-45, Vía Palenque",
            company_city_code="68001",
            company_city_name="Bucaramanga",
            company_department_code="68",
            company_department_name="Santander",
            company_email="facturacion@empresa.com",
            company_phone="+57 315 000 0000",
            company_merchant_registration="0000000-00",
            resolution_number="18760000001",
            resolution_date="2026-01-01",
            resolution_date_from="2026-01-01",
            resolution_date_to="2028-01-01",
            resolution_prefix="SETP",
            resolution_from=990000000,
            resolution_to=995000000,
            resolution_current=990000001,
            technical_key="fc8eac422eba16e22ffd8c6f94b3f40a6e38162c",
            nc_prefix="NC",
            nc_current=1,
            nd_prefix="ND",
            nd_current=1,
        )
        db.add(config)
        db.commit()
        db.refresh(config)
    return config


# ==============================================================================
# GESTIÓN DE CERTIFICADO DIGITAL (.p12 / .pfx)
# ==============================================================================

def inspect_p12_certificate(p12_bytes: bytes, password: str) -> Dict[str, Any]:
    """Valida un archivo .p12/.pfx y extrae metadatos del titular, emisor y vigencia."""
    try:
        pwd_bytes = password.encode("utf-8") if password else None
        private_key, cert, _additional = pkcs12.load_key_and_certificates(p12_bytes, pwd_bytes)
        if not private_key or not cert:
            raise ValueError("El archivo no contiene llave privada y certificado X.509 válidos.")
    except Exception as e:
        raise ValueError(f"No se pudo abrir el certificado .p12/.pfx (verifica la contraseña): {str(e)}")

    subject = cert.subject.rfc4514_string()
    issuer = cert.issuer.rfc4514_string()
    valid_until = cert.not_valid_after_utc.strftime("%Y-%m-%d")
    is_expired = cert.not_valid_after_utc < datetime.datetime.now(datetime.timezone.utc)

    return {
        "valid": not is_expired,
        "expired": is_expired,
        "subject": subject,
        "issuer": issuer,
        "valid_until": valid_until,
        "serial_number": str(cert.serial_number),
    }


def _load_or_create_signing_credentials(config: DianConfig) -> Tuple[Any, x509.Certificate, bool]:
    """
    Carga el certificado real .p12/.pfx guardado en DianConfig.
    Si no existe (solo permitido en modo simulación local), genera un certificado X.509 de pruebas en memoria.
    Retorna: (private_key, certificate, is_signed_real)
    """
    if config.cert_p12_base64:
        raw_p12_b64 = decrypt_secret(config.cert_p12_base64)
        raw_cert_pwd = decrypt_secret(config.cert_password) or ""
        p12_bytes = base64.b64decode(raw_p12_b64)
        pwd_bytes = raw_cert_pwd.encode("utf-8") if raw_cert_pwd else None
        private_key, cert, _ = pkcs12.load_key_and_certificates(p12_bytes, pwd_bytes)
        if private_key and cert:
            return private_key, cert, True

    if config.operation_mode in ("habilitacion", "produccion"):
        raise ValueError(
            "Para emitir en Habilitación o Producción ante la DIAN debes cargar primero tu certificado digital (.p12/.pfx) en Configuración DIAN."
        )

    # Modo simulación local: genera certificado autofirmado RSA-2048 efímero para firmar XML XAdES-EPES de prueba
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    nit_clean, _ = clean_nit(config.company_nit)
    subject = issuer = x509.Name([
        x509.NameAttribute(NameOID.COUNTRY_NAME, "CO"),
        x509.NameAttribute(NameOID.ORGANIZATION_NAME, (config.company_name or "Empresa Pruebas")[:64]),
        x509.NameAttribute(NameOID.COMMON_NAME, f"SIMULACION-LOCAL-NIT-{nit_clean}"),
    ])
    now = datetime.datetime.now(datetime.timezone.utc)
    cert = (
        x509.CertificateBuilder()
        .subject_name(subject)
        .issuer_name(issuer)
        .public_key(key.public_key())
        .serial_number(x509.random_serial_number())
        .not_valid_before(now - datetime.timedelta(days=1))
        .not_valid_after(now + datetime.timedelta(days=365))
        .sign(key, hashes.SHA256())
    )
    return key, cert, False


# ==============================================================================
# CÁLCULO DE CUFE / CUDE / SOFTWARE SECURITY CODE
# ==============================================================================

def compute_cufe(
    num_fac: str,
    fec_fac: str,
    hor_fac: str,
    val_fac: float,
    val_iva: float,
    val_tot: float,
    nit_fe: str,
    num_adq: str,
    technical_key: str,
    env_code: str,
) -> str:
    """
    Algoritmo oficial CUFE DIAN (Anexo Técnico v1.9):
    SHA-384(NumFac + FecFac + HorFac + ValFac + 01 + ValImp1 + 04 + 0.00 + 03 + 0.00 + ValTot + NitFE + NumAdq + ClTec + TipoAmbiente)
    """
    raw = (
        f"{num_fac}{fec_fac}{hor_fac}"
        f"{val_fac:.2f}"
        f"01{val_iva:.2f}"
        f"040.00"
        f"030.00"
        f"{val_tot:.2f}"
        f"{nit_fe}{num_adq}{technical_key}{env_code}"
    )
    return hashlib.sha384(raw.encode("utf-8")).hexdigest()


def compute_cude(
    num_doc: str,
    fec_doc: str,
    hor_doc: str,
    val_doc: float,
    val_iva: float,
    val_tot: float,
    nit_fe: str,
    num_adq: str,
    software_pin: str,
    env_code: str,
) -> str:
    """
    Algoritmo oficial CUDE DIAN para Notas Crédito y Notas Débito:
    SHA-384(NumDoc + FecDoc + HorDoc + ValDoc + 01 + ValImp1 + 04 + 0.00 + 03 + 0.00 + ValTot + NitFE + NumAdq + SoftwarePIN + TipoAmbiente)
    """
    raw = (
        f"{num_doc}{fec_doc}{hor_doc}"
        f"{val_doc:.2f}"
        f"01{val_iva:.2f}"
        f"040.00"
        f"030.00"
        f"{val_tot:.2f}"
        f"{nit_fe}{num_adq}{software_pin}{env_code}"
    )
    return hashlib.sha384(raw.encode("utf-8")).hexdigest()


def compute_software_security_code(software_id: str, software_pin: str, doc_number: str) -> str:
    raw = f"{software_id}{software_pin}{doc_number}"
    return hashlib.sha384(raw.encode("utf-8")).hexdigest()


# ==============================================================================
# CONSTRUCCIÓN DEL XML UBL 2.1 CONFORME ANEXO TÉCNICO DIAN v1.9
# ==============================================================================

def _el(parent, ns: str, tag: str, text: Optional[str] = None, attrib: Optional[Dict[str, str]] = None):
    elem = etree.SubElement(parent, f"{{{ns}}}{tag}", attrib or {})
    if text is not None:
        elem.text = str(text)
    return elem


def _group_taxes_by_rate(lines) -> Dict[float, Tuple[float, float]]:
    """Agrupa base gravable e IVA por tarifa (19.0, 5.0, 0.0)."""
    grouped: Dict[float, Tuple[float, float]] = {}
    for line in lines:
        rate = round(float(line.tax_percent if line.tax_percent is not None else 19.0), 2)
        base = round(float(line.price_subtotal or 0.0), 2)
        tax = round(base * (rate / 100.0), 2)
        prev_base, prev_tax = grouped.get(rate, (0.0, 0.0))
        grouped[rate] = (round(prev_base + base, 2), round(prev_tax + tax, 2))
    return grouped


def build_ubl_document(
    config: DianConfig,
    move: AccountMove,
    dian_number: str,
    issue_date_str: str,
    issue_time_str: str,
    cufe_or_cude: str,
    qr_url: str,
    env_code: str,
    origin_invoice: Optional[AccountMove] = None,
) -> etree._Element:
    """Construye el árbol XML UBL 2.1 completo (Invoice, CreditNote o DebitNote) listo para firma XAdES-EPES."""

    is_nc = move.move_type == "out_refund"
    is_nd = move.move_type == "out_debit"

    if is_nc:
        root_ns = NS_CREDIT_NOTE
        root_tag = "CreditNote"
        customization_id = "20"
        profile_id = "DIAN 2.1: Nota Crédito de Factura Electrónica de Venta"
        doc_type_code = "91"
        uuid_scheme = "CUDE-SHA384"
        line_tag = "CreditNoteLine"
        qty_tag = "CreditedQuantity"
        monetary_tag = "LegalMonetaryTotal"
    elif is_nd:
        root_ns = NS_DEBIT_NOTE
        root_tag = "DebitNote"
        customization_id = "30"
        profile_id = "DIAN 2.1: Nota Débito de Factura Electrónica de Venta"
        doc_type_code = "92"
        uuid_scheme = "CUDE-SHA384"
        line_tag = "DebitNoteLine"
        qty_tag = "DebitedQuantity"
        monetary_tag = "RequestedMonetaryTotal"
    else:
        root_ns = NS_INVOICE
        root_tag = "Invoice"
        customization_id = "10"
        profile_id = "DIAN 2.1: Factura Electrónica de Venta"
        doc_type_code = "01"
        uuid_scheme = "CUFE-SHA384"
        line_tag = "InvoiceLine"
        qty_tag = "InvoicedQuantity"
        monetary_tag = "LegalMonetaryTotal"

    nsmap = {
        None: root_ns,
        "cac": NS_CAC,
        "cbc": NS_CBC,
        "ds": NS_DS,
        "ext": NS_EXT,
        "sts": NS_STS,
        "xades": NS_XADES,
        "xades141": NS_XADES141,
        "xsi": NS_XSI,
    }

    root = etree.Element(f"{{{root_ns}}}{root_tag}", nsmap=nsmap)

    nit_emisor, dv_emisor = clean_nit(config.company_nit)
    dv_emisor = config.company_dv or dv_emisor
    software_id = config.software_id or "00000000-0000-0000-0000-000000000000"
    software_pin = decrypt_secret(config.software_pin) or "12345"
    sw_security_code = compute_software_security_code(software_id, software_pin, dian_number)

    # 1. ext:UBLExtensions
    ubl_exts = _el(root, NS_EXT, "UBLExtensions")

    # Extension 1: DianExtensions
    ext1 = _el(ubl_exts, NS_EXT, "UBLExtension")
    ext1_content = _el(ext1, NS_EXT, "ExtensionContent")
    dian_ext = _el(ext1_content, NS_STS, "DianExtensions")

    if not is_nc and not is_nd:
        inv_ctrl = _el(dian_ext, NS_STS, "InvoiceControl")
        _el(inv_ctrl, NS_STS, "InvoiceAuthorization", config.resolution_number or "18760000001")
        auth_period = _el(inv_ctrl, NS_STS, "AuthorizationPeriod")
        _el(auth_period, NS_CBC, "StartDate", config.resolution_date_from or "2026-01-01")
        _el(auth_period, NS_CBC, "EndDate", config.resolution_date_to or "2028-01-01")
        auth_invs = _el(inv_ctrl, NS_STS, "AuthorizedInvoices")
        _el(auth_invs, NS_STS, "Prefix", config.resolution_prefix or "SETP")
        _el(auth_invs, NS_STS, "From", str(config.resolution_from or 990000000))
        _el(auth_invs, NS_STS, "To", str(config.resolution_to or 995000000))

    inv_source = _el(dian_ext, NS_STS, "InvoiceSource")
    _el(inv_source, NS_CBC, "IdentificationCode", "CO", {
        "listAgencyID": "6",
        "listAgencyName": "United Nations Economic Commission for Europe",
        "listSchemeURI": "urn:oasis:names:specification:ubl:codelist:gc:CountryIdentificationCode-2.1",
    })

    sw_prov = _el(dian_ext, NS_STS, "SoftwareProvider")
    _el(sw_prov, NS_STS, "ProviderID", nit_emisor, {
        "schemeAgencyID": "195",
        "schemeAgencyName": "CO, DIAN (Dirección de Impuestos y Aduanas Nacionales)",
        "schemeID": dv_emisor,
        "schemeName": "31",
    })
    _el(sw_prov, NS_STS, "SoftwareID", software_id, {
        "schemeAgencyID": "195",
        "schemeAgencyName": "CO, DIAN (Dirección de Impuestos y Aduanas Nacionales)",
    })

    _el(dian_ext, NS_STS, "SoftwareSecurityCode", sw_security_code, {
        "schemeAgencyID": "195",
        "schemeAgencyName": "CO, DIAN (Dirección de Impuestos y Aduanas Nacionales)",
    })

    auth_prov = _el(dian_ext, NS_STS, "AuthorizationProvider")
    _el(auth_prov, NS_STS, "AuthorizationProviderID", "800197268", {
        "schemeAgencyID": "195",
        "schemeAgencyName": "CO, DIAN (Dirección de Impuestos y Aduanas Nacionales)",
        "schemeID": "4",
        "schemeName": "31",
    })

    _el(dian_ext, NS_STS, "QRCode", qr_url)

    # Extension 2: Espacio reservado para Firma XAdES-EPES
    ext2 = _el(ubl_exts, NS_EXT, "UBLExtension")
    _el(ext2, NS_EXT, "ExtensionContent")  # Será poblado por sign_xml_xades_epes()

    # 2. Cabecera UBL 2.1
    _el(root, NS_CBC, "UBLVersionID", "UBL 2.1")
    _el(root, NS_CBC, "CustomizationID", customization_id)
    _el(root, NS_CBC, "ProfileID", profile_id)
    _el(root, NS_CBC, "ProfileExecutionID", env_code)
    _el(root, NS_CBC, "ID", dian_number)
    _el(root, NS_CBC, "UUID", cufe_or_cude, {"schemeID": env_code, "schemeName": uuid_scheme})
    _el(root, NS_CBC, "IssueDate", issue_date_str)
    _el(root, NS_CBC, "IssueTime", issue_time_str)

    if not is_nc and not is_nd:
        _el(root, NS_CBC, "InvoiceTypeCode", doc_type_code)
    elif is_nc:
        _el(root, NS_CBC, "CreditNoteTypeCode", doc_type_code)

    if move.narration:
        _el(root, NS_CBC, "Note", move.narration[:500])

    _el(root, NS_CBC, "DocumentCurrencyCode", "COP")
    _el(root, NS_CBC, "LineCountNumeric", str(len(move.invoice_lines)))

    # 3. Referencias obligatorias para Nota Crédito / Nota Débito
    if (is_nc or is_nd) and origin_invoice:
        orig_num = origin_invoice.dian_stamp.dian_number if origin_invoice.dian_stamp else origin_invoice.name
        orig_cufe = origin_invoice.dian_stamp.cufe if origin_invoice.dian_stamp else ""
        orig_date = str(origin_invoice.invoice_date)

        disc = _el(root, NS_CAC, "DiscrepancyResponse")
        _el(disc, NS_CBC, "ReferenceID", orig_num)
        _el(disc, NS_CBC, "ResponseCode", move.discrepancy_code or "2")
        _el(disc, NS_CBC, "Description", move.discrepancy_reason or "Ajuste a factura electrónica")

        bill_ref = _el(root, NS_CAC, "BillingReference")
        inv_doc_ref = _el(bill_ref, NS_CAC, "InvoiceDocumentReference")
        _el(inv_doc_ref, NS_CBC, "ID", orig_num)
        if orig_cufe:
            _el(inv_doc_ref, NS_CBC, "UUID", orig_cufe, {"schemeName": "CUFE-SHA384"})
        _el(inv_doc_ref, NS_CBC, "IssueDate", orig_date)

    # 4. Emisor (AccountingSupplierParty)
    sup_party = _el(root, NS_CAC, "AccountingSupplierParty")
    _el(sup_party, NS_CBC, "AdditionalAccountID", config.company_type_organization or "1")
    party = _el(sup_party, NS_CAC, "Party")

    party_name = _el(party, NS_CAC, "PartyName")
    _el(party_name, NS_CBC, "Name", config.company_trade_name or config.company_name)

    phys_loc = _el(party, NS_CAC, "PhysicalLocation")
    addr = _el(phys_loc, NS_CAC, "Address")
    _el(addr, NS_CBC, "ID", config.company_city_code or "68001")
    _el(addr, NS_CBC, "CityName", config.company_city_name or "Bucaramanga")
    _el(addr, NS_CBC, "CountrySubentity", config.company_department_name or "Santander")
    _el(addr, NS_CBC, "CountrySubentityCode", config.company_department_code or "68")
    addr_line = _el(addr, NS_CAC, "AddressLine")
    _el(addr_line, NS_CBC, "Line", config.company_address or "Carrera 15 # 22-45")
    country = _el(addr, NS_CAC, "Country")
    _el(country, NS_CBC, "IdentificationCode", "CO")
    _el(country, NS_CBC, "Name", "Colombia", {"languageID": "es"})

    tax_scheme_party = _el(party, NS_CAC, "PartyTaxScheme")
    _el(tax_scheme_party, NS_CBC, "RegistrationName", config.company_name)
    _el(tax_scheme_party, NS_CBC, "CompanyID", nit_emisor, {
        "schemeAgencyID": "195",
        "schemeAgencyName": "CO, DIAN (Dirección de Impuestos y Aduanas Nacionales)",
        "schemeID": dv_emisor,
        "schemeName": "31",
    })
    _el(tax_scheme_party, NS_CBC, "TaxLevelCode", config.company_tax_level_code or "O-48", {
        "listName": config.company_type_regime or "48",
    })
    reg_addr = _el(tax_scheme_party, NS_CAC, "RegistrationAddress")
    _el(reg_addr, NS_CBC, "ID", config.company_city_code or "68001")
    _el(reg_addr, NS_CBC, "CityName", config.company_city_name or "Bucaramanga")
    _el(reg_addr, NS_CBC, "CountrySubentity", config.company_department_name or "Santander")
    _el(reg_addr, NS_CBC, "CountrySubentityCode", config.company_department_code or "68")
    reg_addr_line = _el(reg_addr, NS_CAC, "AddressLine")
    _el(reg_addr_line, NS_CBC, "Line", config.company_address or "Carrera 15 # 22-45")
    reg_country = _el(reg_addr, NS_CAC, "Country")
    _el(reg_country, NS_CBC, "IdentificationCode", "CO")
    _el(reg_country, NS_CBC, "Name", "Colombia", {"languageID": "es"})
    t_scheme = _el(tax_scheme_party, NS_CAC, "TaxScheme")
    _el(t_scheme, NS_CBC, "ID", "01")
    _el(t_scheme, NS_CBC, "Name", "IVA")

    legal_entity = _el(party, NS_CAC, "PartyLegalEntity")
    _el(legal_entity, NS_CBC, "RegistrationName", config.company_name)
    _el(legal_entity, NS_CBC, "CompanyID", nit_emisor, {
        "schemeAgencyID": "195",
        "schemeAgencyName": "CO, DIAN (Dirección de Impuestos y Aduanas Nacionales)",
        "schemeID": dv_emisor,
        "schemeName": "31",
    })
    corp_reg = _el(legal_entity, NS_CAC, "CorporateRegistrationScheme")
    _el(corp_reg, NS_CBC, "ID", config.resolution_prefix or "SETP")
    _el(corp_reg, NS_CBC, "Name", config.company_merchant_registration or "0000000-00")

    sup_contact = _el(party, NS_CAC, "Contact")
    _el(sup_contact, NS_CBC, "Telephone", config.company_phone or "+57 315 000 0000")
    _el(sup_contact, NS_CBC, "ElectronicMail", config.company_email or "facturacion@empresa.com")

    # 5. Adquiriente / Cliente (AccountingCustomerParty)
    partner = move.partner
    cust_name = partner.name if partner else "Consumidor Final"
    cust_nit, cust_dv = clean_nit(partner.vat if partner else None)
    cust_is_company = bool(partner.is_company) if partner else False
    cust_org_type = "1" if cust_is_company else "2"
    cust_id_scheme = "31" if cust_is_company else "13"

    cust_party = _el(root, NS_CAC, "AccountingCustomerParty")
    _el(cust_party, NS_CBC, "AdditionalAccountID", cust_org_type)
    c_party = _el(cust_party, NS_CAC, "Party")

    c_party_name = _el(c_party, NS_CAC, "PartyName")
    _el(c_party_name, NS_CBC, "Name", cust_name)

    c_phys_loc = _el(c_party, NS_CAC, "PhysicalLocation")
    c_addr = _el(c_phys_loc, NS_CAC, "Address")
    _el(c_addr, NS_CBC, "ID", config.company_city_code or "68001")
    _el(c_addr, NS_CBC, "CityName", (partner.city if partner and partner.city else config.company_city_name) or "Bucaramanga")
    _el(c_addr, NS_CBC, "CountrySubentity", config.company_department_name or "Santander")
    _el(c_addr, NS_CBC, "CountrySubentityCode", config.company_department_code or "68")
    c_addr_line = _el(c_addr, NS_CAC, "AddressLine")
    _el(c_addr_line, NS_CBC, "Line", (partner.street if partner and partner.street else "Dirección no registrada"))
    c_country = _el(c_addr, NS_CAC, "Country")
    _el(c_country, NS_CBC, "IdentificationCode", "CO")
    _el(c_country, NS_CBC, "Name", "Colombia", {"languageID": "es"})

    c_tax_party = _el(c_party, NS_CAC, "PartyTaxScheme")
    _el(c_tax_party, NS_CBC, "RegistrationName", cust_name)
    c_id_attrs = {
        "schemeAgencyID": "195",
        "schemeAgencyName": "CO, DIAN (Dirección de Impuestos y Aduanas Nacionales)",
        "schemeName": cust_id_scheme,
    }
    if cust_id_scheme == "31":
        c_id_attrs["schemeID"] = cust_dv
    _el(c_tax_party, NS_CBC, "CompanyID", cust_nit, c_id_attrs)
    _el(c_tax_party, NS_CBC, "TaxLevelCode", "O-48" if cust_is_company else "R-99-PN", {"listName": "48" if cust_is_company else "49"})
    c_t_scheme = _el(c_tax_party, NS_CAC, "TaxScheme")
    _el(c_t_scheme, NS_CBC, "ID", "01")
    _el(c_t_scheme, NS_CBC, "Name", "IVA")

    c_legal = _el(c_party, NS_CAC, "PartyLegalEntity")
    _el(c_legal, NS_CBC, "RegistrationName", cust_name)
    _el(c_legal, NS_CBC, "CompanyID", cust_nit, c_id_attrs)

    c_contact = _el(c_party, NS_CAC, "Contact")
    _el(c_contact, NS_CBC, "Telephone", (partner.phone if partner and partner.phone else "0000000"))
    _el(c_contact, NS_CBC, "ElectronicMail", (partner.email if partner and partner.email else "cliente@sinregistro.com"))

    # 6. Forma y Medio de Pago (PaymentMeans)
    pay_means = _el(root, NS_CAC, "PaymentMeans")
    _el(pay_means, NS_CBC, "ID", move.payment_form or "1")
    _el(pay_means, NS_CBC, "PaymentMeansCode", move.payment_means_code or "10")
    if (move.payment_form or "1") == "2":
        due_date = str(move.invoice_date_due or (move.invoice_date + datetime.timedelta(days=30)))
        _el(pay_means, NS_CBC, "PaymentDueDate", due_date)

    # 7. Impuestos Totales (TaxTotal) agrupados por tarifa IVA
    grouped_taxes = _group_taxes_by_rate(move.invoice_lines)
    total_iva = round(sum(t for _, t in grouped_taxes.values()), 2)

    tax_total = _el(root, NS_CAC, "TaxTotal")
    _el(tax_total, NS_CBC, "TaxAmount", f"{total_iva:.2f}", {"currencyID": "COP"})

    for rate, (base_amt, tax_amt) in sorted(grouped_taxes.items(), reverse=True):
        sub = _el(tax_total, NS_CAC, "TaxSubtotal")
        _el(sub, NS_CBC, "TaxableAmount", f"{base_amt:.2f}", {"currencyID": "COP"})
        _el(sub, NS_CBC, "TaxAmount", f"{tax_amt:.2f}", {"currencyID": "COP"})
        cat = _el(sub, NS_CAC, "TaxCategory")
        _el(cat, NS_CBC, "Percent", f"{rate:.2f}")
        scheme = _el(cat, NS_CAC, "TaxScheme")
        _el(scheme, NS_CBC, "ID", "01")
        _el(scheme, NS_CBC, "Name", "IVA")

    # 8. Totales Monetarios (LegalMonetaryTotal / RequestedMonetaryTotal)
    mon = _el(root, NS_CAC, monetary_tag)
    _el(mon, NS_CBC, "LineExtensionAmount", f"{move.amount_untaxed:.2f}", {"currencyID": "COP"})
    _el(mon, NS_CBC, "TaxExclusiveAmount", f"{move.amount_untaxed:.2f}", {"currencyID": "COP"})
    _el(mon, NS_CBC, "TaxInclusiveAmount", f"{move.amount_total:.2f}", {"currencyID": "COP"})
    _el(mon, NS_CBC, "PayableAmount", f"{move.amount_total:.2f}", {"currencyID": "COP"})

    # 9. Líneas de Documento (InvoiceLine / CreditNoteLine / DebitNoteLine)
    for idx, line in enumerate(move.invoice_lines, 1):
        uom_code = map_uom_to_dian(line.uom_name)
        rate = round(float(line.tax_percent if line.tax_percent is not None else 19.0), 2)
        line_sub = round(float(line.price_subtotal or 0.0), 2)
        line_tax = round(line_sub * (rate / 100.0), 2)
        sku = (line.product.default_code if line.product and line.product.default_code else f"ITEM-{idx:03d}")

        l_el = _el(root, NS_CAC, line_tag)
        _el(l_el, NS_CBC, "ID", str(idx))
        _el(l_el, NS_CBC, qty_tag, f"{float(line.quantity):.2f}", {"unitCode": uom_code})
        _el(l_el, NS_CBC, "LineExtensionAmount", f"{line_sub:.2f}", {"currencyID": "COP"})

        l_tax_total = _el(l_el, NS_CAC, "TaxTotal")
        _el(l_tax_total, NS_CBC, "TaxAmount", f"{line_tax:.2f}", {"currencyID": "COP"})
        l_tax_sub = _el(l_tax_total, NS_CAC, "TaxSubtotal")
        _el(l_tax_sub, NS_CBC, "TaxableAmount", f"{line_sub:.2f}", {"currencyID": "COP"})
        _el(l_tax_sub, NS_CBC, "TaxAmount", f"{line_tax:.2f}", {"currencyID": "COP"})
        l_tax_cat = _el(l_tax_sub, NS_CAC, "TaxCategory")
        _el(l_tax_cat, NS_CBC, "Percent", f"{rate:.2f}")
        l_tax_sch = _el(l_tax_cat, NS_CAC, "TaxScheme")
        _el(l_tax_sch, NS_CBC, "ID", "01")
        _el(l_tax_sch, NS_CBC, "Name", "IVA")

        item = _el(l_el, NS_CAC, "Item")
        _el(item, NS_CBC, "Description", line.name)
        std_id = _el(item, NS_CAC, "StandardItemIdentification")
        _el(std_id, NS_CBC, "ID", sku, {"schemeID": "999", "schemeName": "Estándar de adopción del contribuyente"})

        price = _el(l_el, NS_CAC, "Price")
        _el(price, NS_CBC, "PriceAmount", f"{float(line.price_unit):.2f}", {"currencyID": "COP"})
        _el(price, NS_CBC, "BaseQuantity", "1.00", {"unitCode": uom_code})

    return root


# ==============================================================================
# FIRMA DIGITAL XAdES-EPES (XMLDSig RSA-SHA256) EXIGIDA POR LA DIAN
# ==============================================================================

def _c14n(
    elem: etree._Element,
    exclusive: bool = False,
    inclusive_ns_prefixes: Optional[list] = None,
) -> bytes:
    return etree.tostring(
        elem,
        method="c14n",
        exclusive=exclusive,
        with_comments=False,
        inclusive_ns_prefixes=inclusive_ns_prefixes,
    )


def _sha256_b64(data: bytes) -> str:
    return base64.b64encode(hashlib.sha256(data).digest()).decode("ascii")


def sign_xml_xades_epes(root: etree._Element, private_key, cert: x509.Certificate) -> str:
    """
    Inserta firma digital XAdES-EPES (política DIAN v2) en el segundo ext:UBLExtension.
    Retorna el XML completo serializado UTF-8.
    """
    sig_id = f"xmldsig-{uuid.uuid4()}"
    key_info_id = f"{sig_id}-keyinfo"
    signed_props_id = f"{sig_id}-signedprops"
    sig_val_id = f"{sig_id}-sigvalue"
    ref_doc_id = f"{sig_id}-ref0"

    cert_der = cert.public_bytes(serialization.Encoding.DER)
    cert_b64 = base64.b64encode(cert_der).decode("ascii")
    cert_digest_b64 = _sha256_b64(cert_der)
    issuer_name = cert.issuer.rfc4514_string()
    serial_number = str(cert.serial_number)
    signing_time = datetime.datetime.now(COLOMBIA_TZ).strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "-05:00"

    # 1. Digest del documento sin ds:Signature (Enveloped Signature Transform)
    doc_digest_b64 = _sha256_b64(_c14n(root))

    # Ubicar el segundo ext:ExtensionContent
    ext_contents = root.findall(f"{{{NS_EXT}}}UBLExtensions/{{{NS_EXT}}}UBLExtension/{{{NS_EXT}}}ExtensionContent")
    target_ext_content = ext_contents[1]

    # 2. Construir ds:Signature
    sig_el = _el(target_ext_content, NS_DS, "Signature", attrib={"Id": sig_id})

    signed_info = _el(sig_el, NS_DS, "SignedInfo")
    _el(signed_info, NS_DS, "CanonicalizationMethod", attrib={"Algorithm": "http://www.w3.org/TR/2001/REC-xml-c14n-20010315"})
    _el(signed_info, NS_DS, "SignatureMethod", attrib={"Algorithm": "http://www.w3.org/2001/04/xmldsig-more#rsa-sha256"})

    # Referencia 1: Documento completo
    ref0 = _el(signed_info, NS_DS, "Reference", attrib={"Id": ref_doc_id, "URI": ""})
    transforms = _el(ref0, NS_DS, "Transforms")
    _el(transforms, NS_DS, "Transform", attrib={"Algorithm": "http://www.w3.org/2000/09/xmldsig#enveloped-signature"})
    _el(ref0, NS_DS, "DigestMethod", attrib={"Algorithm": "http://www.w3.org/2001/04/xmlenc#sha256"})
    _el(ref0, NS_DS, "DigestValue", doc_digest_b64)

    # Referencia 2: KeyInfo (placeholder DigestValue)
    ref_ki = _el(signed_info, NS_DS, "Reference", attrib={"URI": f"#{key_info_id}"})
    _el(ref_ki, NS_DS, "DigestMethod", attrib={"Algorithm": "http://www.w3.org/2001/04/xmlenc#sha256"})
    ki_digest_el = _el(ref_ki, NS_DS, "DigestValue", "")

    # Referencia 3: SignedProperties (placeholder DigestValue)
    ref_sp = _el(signed_info, NS_DS, "Reference", attrib={
        "Type": "http://uri.etsi.org/01903#SignedProperties",
        "URI": f"#{signed_props_id}",
    })
    _el(ref_sp, NS_DS, "DigestMethod", attrib={"Algorithm": "http://www.w3.org/2001/04/xmlenc#sha256"})
    sp_digest_el = _el(ref_sp, NS_DS, "DigestValue", "")

    # SignatureValue placeholder
    sig_val_el = _el(sig_el, NS_DS, "SignatureValue", "", attrib={"Id": sig_val_id})

    # KeyInfo
    key_info_el = _el(sig_el, NS_DS, "KeyInfo", attrib={"Id": key_info_id})
    x509_data = _el(key_info_el, NS_DS, "X509Data")
    _el(x509_data, NS_DS, "X509Certificate", cert_b64)

    # ds:Object -> xades:QualifyingProperties
    obj_el = _el(sig_el, NS_DS, "Object")
    qual_props = _el(obj_el, NS_XADES, "QualifyingProperties", attrib={"Target": f"#{sig_id}"})
    signed_props = _el(qual_props, NS_XADES, "SignedProperties", attrib={"Id": signed_props_id})

    signed_sig_props = _el(signed_props, NS_XADES, "SignedSignatureProperties")
    _el(signed_sig_props, NS_XADES, "SigningTime", signing_time)

    signing_cert = _el(signed_sig_props, NS_XADES, "SigningCertificate")
    cert_el = _el(signing_cert, NS_XADES, "Cert")
    cert_dig = _el(cert_el, NS_XADES, "CertDigest")
    _el(cert_dig, NS_DS, "DigestMethod", attrib={"Algorithm": "http://www.w3.org/2001/04/xmlenc#sha256"})
    _el(cert_dig, NS_DS, "DigestValue", cert_digest_b64)
    iss_ser = _el(cert_el, NS_XADES, "IssuerSerial")
    _el(iss_ser, NS_DS, "X509IssuerName", issuer_name)
    _el(iss_ser, NS_DS, "X509SerialNumber", serial_number)

    sig_policy = _el(signed_sig_props, NS_XADES, "SignaturePolicyIdentifier")
    sig_policy_id = _el(sig_policy, NS_XADES, "SignaturePolicyId")
    policy_id_el = _el(sig_policy_id, NS_XADES, "SigPolicyId")
    _el(policy_id_el, NS_XADES, "Identifier", DIAN_SIGNATURE_POLICY_URL)
    policy_hash = _el(sig_policy_id, NS_XADES, "SigPolicyHash")
    _el(policy_hash, NS_DS, "DigestMethod", attrib={"Algorithm": "http://www.w3.org/2001/04/xmlenc#sha256"})
    _el(policy_hash, NS_DS, "DigestValue", DIAN_SIGNATURE_POLICY_HASH_SHA256)

    signer_role = _el(signed_sig_props, NS_XADES, "SignerRole")
    claimed_roles = _el(signer_role, NS_XADES, "ClaimedRoles")
    _el(claimed_roles, NS_XADES, "ClaimedRole", "supplier")

    # 3. Calcular digests de KeyInfo y SignedProperties (ya insertados en el árbol para heredar namespaces)
    ki_digest_el.text = _sha256_b64(_c14n(key_info_el))
    sp_digest_el.text = _sha256_b64(_c14n(signed_props))

    # 4. Firmar SignedInfo con RSA-SHA256
    signed_info_c14n = _c14n(signed_info)
    signature_bytes = private_key.sign(signed_info_c14n, padding.PKCS1v15(), hashes.SHA256())
    sig_val_el.text = base64.b64encode(signature_bytes).decode("ascii")

    return etree.tostring(root, xml_declaration=True, encoding="UTF-8", pretty_print=False).decode("utf-8")


# ==============================================================================
# TRANSMISIÓN SOAP 1.2 + WS-SECURITY DIRECTA A WEB SERVICES DIAN
# ==============================================================================

def _build_wsse_soap_envelope(
    action_url: str,
    endpoint_url: str,
    body_xml_inner: str,
    private_key,
    cert: x509.Certificate,
) -> bytes:
    """Construye sobre SOAP 1.2 firmado con WS-Security X.509 BinarySecurityToken para WcfDianCustomerServices."""
    now = datetime.datetime.now(datetime.timezone.utc)
    created = now.strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"
    expires = (now + datetime.timedelta(minutes=5)).strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"

    cert_der = cert.public_bytes(serialization.Encoding.DER)
    cert_b64 = base64.b64encode(cert_der).decode("ascii")

    ts_id = f"TS-{uuid.uuid4().hex[:16]}"
    bst_id = f"X509-{uuid.uuid4().hex[:16]}"
    to_id = f"TO-{uuid.uuid4().hex[:16]}"

    ns_soap = "http://www.w3.org/2003/05/soap-envelope"
    ns_wsa = "http://www.w3.org/2005/08/addressing"
    ns_wsse = "http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-secext-1.0.xsd"
    ns_wsu = "http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-utility-1.0.xsd"
    ns_ec = "http://www.w3.org/2001/10/xml-exc-c14n#"
    ns_wcf = "http://wcf.dian.colombia"

    env = etree.Element(
        f"{{{ns_soap}}}Envelope",
        nsmap={"soap": ns_soap, "wcf": ns_wcf},
    )
    header = etree.SubElement(env, f"{{{ns_soap}}}Header", nsmap={"wsa": ns_wsa})

    sec = etree.SubElement(
        header,
        f"{{{ns_wsse}}}Security",
        nsmap={"wsse": ns_wsse, "wsu": ns_wsu},
        attrib={f"{{{ns_soap}}}mustUnderstand": "true"},
    )
    ts = etree.SubElement(sec, f"{{{ns_wsu}}}Timestamp", attrib={f"{{{ns_wsu}}}Id": ts_id})
    etree.SubElement(ts, f"{{{ns_wsu}}}Created").text = created
    etree.SubElement(ts, f"{{{ns_wsu}}}Expires").text = expires

    bst = etree.SubElement(
        sec,
        f"{{{ns_wsse}}}BinarySecurityToken",
        attrib={
            "EncodingType": "http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-soap-message-security-1.0#Base64Binary",
            "ValueType": "http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-x509-token-profile-1.0#X509v3",
            f"{{{ns_wsu}}}Id": bst_id,
        },
    )
    bst.text = cert_b64

    wsa_action = etree.SubElement(
        header,
        f"{{{ns_wsa}}}Action",
        attrib={f"{{{ns_soap}}}mustUnderstand": "1"},
    )
    wsa_action.text = action_url
    wsa_to = etree.SubElement(
        header,
        f"{{{ns_wsa}}}To",
        nsmap={"wsu": ns_wsu},
        attrib={f"{{{ns_wsu}}}Id": to_id, f"{{{ns_soap}}}mustUnderstand": "1"},
    )
    wsa_to.text = endpoint_url

    # Digest de wsu:Timestamp y wsa:To con Exc-C14N
    ts_digest = _sha256_b64(_c14n(ts, exclusive=True))
    to_digest = _sha256_b64(_c14n(wsa_to, exclusive=True))

    sig = etree.SubElement(sec, f"{{{NS_DS}}}Signature", nsmap={"ds": NS_DS})
    si = etree.SubElement(sig, f"{{{NS_DS}}}SignedInfo")
    # Exc-C14N puro (sin InclusiveNamespaces) para que lxml y WCF DIAN coincidan byte a byte
    etree.SubElement(si, f"{{{NS_DS}}}CanonicalizationMethod", attrib={"Algorithm": ns_ec})
    etree.SubElement(si, f"{{{NS_DS}}}SignatureMethod", attrib={"Algorithm": "http://www.w3.org/2001/04/xmldsig-more#rsa-sha256"})

    for uri, digest in ((f"#{ts_id}", ts_digest), (f"#{to_id}", to_digest)):
        ref = etree.SubElement(si, f"{{{NS_DS}}}Reference", attrib={"URI": uri})
        tr = etree.SubElement(ref, f"{{{NS_DS}}}Transforms")
        etree.SubElement(tr, f"{{{NS_DS}}}Transform", attrib={"Algorithm": ns_ec})
        etree.SubElement(ref, f"{{{NS_DS}}}DigestMethod", attrib={"Algorithm": "http://www.w3.org/2001/04/xmlenc#sha256"})
        etree.SubElement(ref, f"{{{NS_DS}}}DigestValue").text = digest

    si_c14n = _c14n(si, exclusive=True)
    sig_bytes = private_key.sign(si_c14n, padding.PKCS1v15(), hashes.SHA256())
    etree.SubElement(sig, f"{{{NS_DS}}}SignatureValue").text = base64.b64encode(sig_bytes).decode("ascii")

    ki = etree.SubElement(sig, f"{{{NS_DS}}}KeyInfo")
    str_ref = etree.SubElement(ki, f"{{{ns_wsse}}}SecurityTokenReference")
    etree.SubElement(
        str_ref,
        f"{{{ns_wsse}}}Reference",
        attrib={
            "URI": f"#{bst_id}",
            "ValueType": "http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-x509-token-profile-1.0#X509v3",
        },
    )

    body = etree.SubElement(env, f"{{{ns_soap}}}Body")
    body.append(etree.fromstring(body_xml_inner.encode("utf-8")))

    return etree.tostring(env, xml_declaration=True, encoding="UTF-8")


def _send_dian_soap(
    endpoint_url: str,
    action_url: str,
    body_xml_inner: str,
    private_key,
    cert: x509.Certificate,
) -> Dict[str, Any]:
    """Envía petición SOAP 1.2 a los Web Services de la DIAN y parsea el resultado."""
    envelope_bytes = _build_wsse_soap_envelope(action_url, endpoint_url, body_xml_inner, private_key, cert)
    headers = {
        "Content-Type": f'application/soap+xml; charset=utf-8; action="{action_url}"',
        "Accept": "application/soap+xml, text/xml",
    }
    resp = requests.post(endpoint_url, data=envelope_bytes, headers=headers, timeout=30)
    raw_text = resp.text

    parsed = {
        "http_status": resp.status_code,
        "is_valid": False,
        "status_code": str(resp.status_code),
        "status_description": "",
        "status_message": "",
        "track_id": None,
        "xml_base64_bytes": None,
        "errors": [],
        "raw_response": raw_text[:4000],
    }

    try:
        xml_root = etree.fromstring(resp.content)
        # Extraer campos independientemente del prefijo de namespace
        def _find_text(local_name: str) -> Optional[str]:
            nodes = xml_root.xpath(f"//*[local-name()='{local_name}']")
            return nodes[0].text.strip() if nodes and nodes[0].text else None

        is_valid_str = _find_text("IsValid")
        parsed["is_valid"] = (is_valid_str or "").lower() == "true"
        parsed["status_code"] = _find_text("StatusCode") or str(resp.status_code)
        parsed["status_description"] = _find_text("StatusDescription") or ""
        parsed["status_message"] = _find_text("StatusMessage") or ""
        parsed["track_id"] = _find_text("ZipKey") or _find_text("XmlDocumentKey")
        parsed["xml_base64_bytes"] = _find_text("XmlBase64Bytes")

        err_nodes = xml_root.xpath("//*[local-name()='ErrorMessage']/*[local-name()='string']")
        parsed["errors"] = [n.text.strip() for n in err_nodes if n.text and n.text.strip()]

        fault_text = _find_text("Text") or _find_text("faultstring")
        if fault_text and not parsed["status_message"]:
            parsed["status_message"] = fault_text
    except Exception as e:
        parsed["status_message"] = f"Error interpretando respuesta DIAN ({resp.status_code}): {str(e)}"

    return parsed


def _create_dian_zip_b64(xml_filename: str, xml_content: str) -> str:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        zf.writestr(xml_filename, xml_content.encode("utf-8"))
    return base64.b64encode(buf.getvalue()).decode("ascii")


# ==============================================================================
# ATTACHED DOCUMENT XML (SOBRE OFICIAL PARA EL CLIENTE)
# ==============================================================================

def build_attached_document_xml(
    config: DianConfig,
    move: AccountMove,
    dian_number: str,
    issue_date_str: str,
    issue_time_str: str,
    cufe_or_cude: str,
    signed_invoice_xml: str,
    app_response_xml: Optional[str] = None,
) -> str:
    """
    Construye el AttachedDocument UBL 2.1 oficial de la DIAN (el archivo XML que se envía al cliente
    junto con la Representación Gráfica PDF).
    """
    nit_emisor, dv_emisor = clean_nit(config.company_nit)
    dv_emisor = config.company_dv or dv_emisor
    partner = move.partner
    cust_name = partner.name if partner else "Consumidor Final"
    cust_nit, cust_dv = clean_nit(partner.vat if partner else None)
    cust_is_company = bool(partner.is_company) if partner else False

    if not app_response_xml:
        app_response_xml = f"""<?xml version="1.0" encoding="UTF-8"?>
<ApplicationResponse xmlns="{NS_APP_RESP}" xmlns:cac="{NS_CAC}" xmlns:cbc="{NS_CBC}">
  <cbc:UBLVersionID>UBL 2.1</cbc:UBLVersionID>
  <cbc:CustomizationID>1</cbc:CustomizationID>
  <cbc:ProfileID>DIAN 2.1</cbc:ProfileID>
  <cbc:ID>{uuid.uuid4().hex[:16]}</cbc:ID>
  <cbc:IssueDate>{issue_date_str}</cbc:IssueDate>
  <cbc:IssueTime>{issue_time_str}</cbc:IssueTime>
  <cac:DocumentResponse>
    <cac:Response>
      <cbc:ResponseCode>02</cbc:ResponseCode>
      <cbc:Description>Documento validado por la DIAN</cbc:Description>
    </cac:Response>
    <cac:DocumentReference>
      <cbc:ID>{dian_number}</cbc:ID>
      <cbc:UUID schemeName="CUFE-SHA384">{cufe_or_cude}</cbc:UUID>
    </cac:DocumentReference>
  </cac:DocumentResponse>
</ApplicationResponse>"""

    safe_inv = signed_invoice_xml.replace("]]>", "]]]]><![CDATA[>")
    safe_app = app_response_xml.replace("]]>", "]]]]><![CDATA[>")

    return f"""<?xml version="1.0" encoding="UTF-8"?>
<AttachedDocument xmlns="{NS_ATTACHED}" xmlns:cac="{NS_CAC}" xmlns:cbc="{NS_CBC}">
  <cbc:UBLVersionID>UBL 2.1</cbc:UBLVersionID>
  <cbc:CustomizationID>Documentos adjuntos</cbc:CustomizationID>
  <cbc:ProfileID>Factura Electrónica de Venta</cbc:ProfileID>
  <cbc:ProfileExecutionID>{"1" if config.operation_mode == "produccion" else "2"}</cbc:ProfileExecutionID>
  <cbc:ID>ad{dian_number}</cbc:ID>
  <cbc:IssueDate>{issue_date_str}</cbc:IssueDate>
  <cbc:IssueTime>{issue_time_str}</cbc:IssueTime>
  <cbc:DocumentType>Contenedor de Factura Electrónica</cbc:DocumentType>
  <cbc:ParentDocumentID>{dian_number}</cbc:ParentDocumentID>
  <cac:SenderParty>
    <cac:PartyTaxScheme>
      <cbc:RegistrationName>{config.company_name}</cbc:RegistrationName>
      <cbc:CompanyID schemeAgencyID="195" schemeID="{dv_emisor}" schemeName="31">{nit_emisor}</cbc:CompanyID>
      <cbc:TaxLevelCode listName="{config.company_type_regime or '48'}">{config.company_tax_level_code or 'O-48'}</cbc:TaxLevelCode>
      <cac:TaxScheme><cbc:ID>01</cbc:ID><cbc:Name>IVA</cbc:Name></cac:TaxScheme>
    </cac:PartyTaxScheme>
  </cac:SenderParty>
  <cac:ReceiverParty>
    <cac:PartyTaxScheme>
      <cbc:RegistrationName>{cust_name}</cbc:RegistrationName>
      <cbc:CompanyID schemeAgencyID="195" schemeID="{cust_dv}" schemeName="{'31' if cust_is_company else '13'}">{cust_nit}</cbc:CompanyID>
      <cbc:TaxLevelCode listName="{'48' if cust_is_company else '49'}">{'O-48' if cust_is_company else 'R-99-PN'}</cbc:TaxLevelCode>
      <cac:TaxScheme><cbc:ID>01</cbc:ID><cbc:Name>IVA</cbc:Name></cac:TaxScheme>
    </cac:PartyTaxScheme>
  </cac:ReceiverParty>
  <cac:Attachment>
    <cac:ExternalReference>
      <cbc:MimeCode>text/xml</cbc:MimeCode>
      <cbc:EncodingCode>UTF-8</cbc:EncodingCode>
      <cbc:Description><![CDATA[{safe_inv}]]></cbc:Description>
    </cac:ExternalReference>
  </cac:Attachment>
  <cac:ParentDocumentLineReference>
    <cbc:LineID>1</cbc:LineID>
    <cac:DocumentReference>
      <cbc:ID>{dian_number}</cbc:ID>
      <cbc:UUID schemeName="CUFE-SHA384">{cufe_or_cude}</cbc:UUID>
      <cbc:IssueDate>{issue_date_str}</cbc:IssueDate>
      <cbc:DocumentType>ApplicationResponse</cbc:DocumentType>
      <cac:Attachment>
        <cac:ExternalReference>
          <cbc:MimeCode>text/xml</cbc:MimeCode>
          <cbc:EncodingCode>UTF-8</cbc:EncodingCode>
          <cbc:Description><![CDATA[{safe_app}]]></cbc:Description>
        </cac:ExternalReference>
      </cac:Attachment>
    </cac:DocumentReference>
  </cac:ParentDocumentLineReference>
</AttachedDocument>"""


# ==============================================================================
# FLUJO PRINCIPAL DE EMISIÓN Y CONSULTA DIAN (SOFTWARE PROPIO)
# ==============================================================================

def _allocate_dian_number(db: Session, config: DianConfig, move: AccountMove) -> str:
    """Asigna el consecutivo oficial DIAN según resolución (Factura) o consecutivo NC/ND."""
    if move.move_type == "out_refund":
        prefix = (config.nc_prefix or "NC").strip()
        num = config.nc_current or 1
        config.nc_current = num + 1
        return f"{prefix}{num}"
    if move.move_type == "out_debit":
        prefix = (config.nd_prefix or "ND").strip()
        num = config.nd_current or 1
        config.nd_current = num + 1
        return f"{prefix}{num}"

    # Factura electrónica: respetar rango de resolución DIAN
    prefix = (config.resolution_prefix or "SETP").strip()
    current = config.resolution_current or config.resolution_from or 990000001
    if config.resolution_to and current > config.resolution_to:
        raise ValueError(
            f"Has agotado el rango de numeración autorizado en la resolución ({config.resolution_from} - {config.resolution_to}). Actualiza la resolución DIAN."
        )
    config.resolution_current = current + 1
    return f"{prefix}{current}"


def test_dian_readiness(config: DianConfig) -> Dict[str, Any]:
    """Verifica el estado de preparación del ERP para emitir por Software Propio ante la DIAN."""
    checks = []
    nit_clean, dv_calc = clean_nit(config.company_nit)

    checks.append({
        "item": "Datos fiscales del emisor (NIT, Razón Social, Dirección)",
        "ok": bool(nit_clean and config.company_name and config.company_address),
        "detail": f"NIT {nit_clean}-{config.company_dv or dv_calc} · {config.company_name}",
    })
    checks.append({
        "item": "Resolución de Numeración DIAN (Prefijo, Rango, Clave Técnica)",
        "ok": bool(config.resolution_number and config.resolution_prefix and config.technical_key),
        "detail": f"Res. {config.resolution_number} · {config.resolution_prefix} ({config.resolution_current} / {config.resolution_to})",
    })
    checks.append({
        "item": "Software Propio DIAN (SoftwareID y PIN)",
        "ok": bool(config.software_id and config.software_pin),
        "detail": "Configurado" if (config.software_id and config.software_pin) else "Pendiente (requerido para Habilitación/Producción)",
    })
    checks.append({
        "item": "Certificado Digital (.p12 / .pfx) para firma XAdES-EPES",
        "ok": bool(config.cert_p12_base64),
        "detail": f"{config.cert_filename} (vence {config.cert_valid_until})" if config.cert_p12_base64 else "No cargado (se usa firma local de prueba en modo Simulación)",
    })
    checks.append({
        "item": "Correo SMTP para envío automático al cliente",
        "ok": bool(config.smtp_host and config.smtp_user and config.smtp_password),
        "detail": f"{config.smtp_user} via {config.smtp_host}" if config.smtp_host else "Opcional (puedes descargar el PDF/ZIP manualmente)",
    })

    mode = config.operation_mode or "simulation"
    if mode == "simulation":
        return {
            "success": True,
            "mode": "simulation",
            "message": "Modo Simulación Local activo: puedes emitir facturas, notas crédito/débito, XML UBL 2.1 firmado, CUFE real y PDF con QR inmediatamente sin certificado .p12.",
            "checks": checks,
        }

    # Para habilitación o producción, validar certificado y conectividad con DIAN
    if not config.cert_p12_base64:
        return {
            "success": False,
            "mode": mode,
            "message": f"Falta cargar tu certificado digital (.p12/.pfx) para conectarte a DIAN en modo {mode}.",
            "checks": checks,
        }
    if not config.software_id or not config.software_pin:
        return {
            "success": False,
            "mode": mode,
            "message": "Falta configurar el SoftwareID y PIN asignados por la DIAN en el portal MUISCA.",
            "checks": checks,
        }
    if mode == "habilitacion" and not config.test_set_id:
        return {
            "success": False,
            "mode": mode,
            "message": "En modo Habilitación debes ingresar el TestSetId entregado por la DIAN.",
            "checks": checks,
        }

    endpoint = DIAN_WS_PROD_URL if mode == "produccion" else DIAN_WS_HAB_URL
    try:
        r = requests.get(f"{endpoint}?wsdl", timeout=10)
        reachable = r.status_code == 200
        return {
            "success": reachable,
            "mode": mode,
            "message": (
                f"Conexión verificada con el Web Service oficial de la DIAN ({'Producción' if mode == 'produccion' else 'Habilitación'}) y certificado .p12 cargado."
                if reachable
                else f"El servidor DIAN respondió HTTP {r.status_code}."
            ),
            "checks": checks,
        }
    except Exception as e:
        return {
            "success": False,
            "mode": mode,
            "message": f"No se pudo contactar al Web Service DIAN ({endpoint}): {str(e)}",
            "checks": checks,
        }


def emit_document_to_dian(db: Session, move: AccountMove) -> DianInvoiceStamp:
    """
    Emite una Factura, Nota Crédito o Nota Débito siguiendo el flujo oficial DIAN (Software Propio):
      1. Asigna consecutivo DIAN.
      2. Calcula CUFE o CUDE (SHA-384).
      3. Construye XML UBL 2.1 completo (Anexo Técnico v1.9).
      4. Firma XML con XAdES-EPES (certificado .p12 real o firma de prueba en modo simulación).
      5. Si modo es habilitación/producción: empaqueta ZIP y transmite vía SOAP WS-Security a DIAN.
      6. Genera AttachedDocument XML y persiste DianInvoiceStamp.
    """
    if move.dian_stamp and move.dian_stamp.status in ("accepted", "simulated"):
        return move.dian_stamp

    config = get_or_create_dian_config(db)
    mode = config.operation_mode or "simulation"
    env_code = "1" if mode == "produccion" else "2"

    is_nc = move.move_type == "out_refund"
    is_nd = move.move_type == "out_debit"
    doc_type = "CreditNote" if is_nc else ("DebitNote" if is_nd else "Invoice")

    origin_invoice = None
    if move.origin_invoice_id:
        origin_invoice = db.query(AccountMove).filter(AccountMove.id == move.origin_invoice_id).first()

    # Reutilizar consecutivo si ya existía un intento rechazado para no quemar numeración
    if move.dian_stamp and move.dian_stamp.dian_number:
        dian_number = move.dian_stamp.dian_number
    else:
        dian_number = _allocate_dian_number(db, config, move)

    now_co = datetime.datetime.now(COLOMBIA_TZ)
    issue_date_str = str(move.invoice_date or now_co.date())
    issue_time_str = now_co.strftime("%H:%M:%S-05:00")

    nit_emisor, _ = clean_nit(config.company_nit)
    cust_nit, _ = clean_nit(move.partner.vat if move.partner else None)

    if is_nc or is_nd:
        cufe_or_cude = compute_cude(
            num_doc=dian_number,
            fec_doc=issue_date_str,
            hor_doc=issue_time_str,
            val_doc=float(move.amount_untaxed or 0.0),
            val_iva=float(move.amount_tax or 0.0),
            val_tot=float(move.amount_total or 0.0),
            nit_fe=nit_emisor,
            num_adq=cust_nit,
            software_pin=decrypt_secret(config.software_pin) or "12345",
            env_code=env_code,
        )
    else:
        cufe_or_cude = compute_cufe(
            num_fac=dian_number,
            fec_fac=issue_date_str,
            hor_fac=issue_time_str,
            val_fac=float(move.amount_untaxed or 0.0),
            val_iva=float(move.amount_tax or 0.0),
            val_tot=float(move.amount_total or 0.0),
            nit_fe=nit_emisor,
            num_adq=cust_nit,
            technical_key=config.technical_key or "fc8eac422eba16e22ffd8c6f94b3f40a6e38162c",
            env_code=env_code,
        )

    qr_base = DIAN_QR_PROD_BASE if mode == "produccion" else DIAN_QR_HAB_BASE
    qr_url = f"{qr_base}{cufe_or_cude}"

    # 1. Construir XML UBL 2.1
    ubl_root = build_ubl_document(
        config=config,
        move=move,
        dian_number=dian_number,
        issue_date_str=issue_date_str,
        issue_time_str=issue_time_str,
        cufe_or_cude=cufe_or_cude,
        qr_url=qr_url,
        env_code=env_code,
        origin_invoice=origin_invoice,
    )

    # 2. Firmar XAdES-EPES
    private_key, cert, is_signed_real = _load_or_create_signing_credentials(config)
    signed_xml = sign_xml_xades_epes(ubl_root, private_key, cert)

    # 3. Transmitir a la DIAN (o validar localmente en modo simulación)
    prefix_file = "nc" if is_nc else ("nd" if is_nd else "fv")
    zip_filename = f"z{nit_emisor.zfill(10)}{move.id:08d}.zip"
    xml_filename = f"{prefix_file}{nit_emisor.zfill(10)}{move.id:08d}.xml"

    status = "accepted"
    dian_track_id = f"SIM-{uuid.uuid4().hex[:12].upper()}"
    dian_status_code = "00"
    dian_status_message = "Validado en Modo Simulación Local (XML UBL 2.1 + XAdES-EPES + CUFE generados)."
    app_response_xml = None

    if mode in ("habilitacion", "produccion"):
        zip_b64 = _create_dian_zip_b64(xml_filename, signed_xml)
        endpoint = DIAN_WS_PROD_URL if mode == "produccion" else DIAN_WS_HAB_URL

        if mode == "habilitacion":
            if not config.test_set_id:
                raise ValueError("Debes configurar tu TestSetId en Configuración DIAN para transmitir a Habilitación.")
            body = f"""<wcf:SendTestSetAsync xmlns:wcf="http://wcf.dian.colombia">
              <wcf:fileName>{zip_filename}</wcf:fileName>
              <wcf:contentFile>{zip_b64}</wcf:contentFile>
              <wcf:testSetId>{config.test_set_id}</wcf:testSetId>
            </wcf:SendTestSetAsync>"""
            res = _send_dian_soap(
                endpoint,
                "http://wcf.dian.colombia/IWcfDianCustomerServices/SendTestSetAsync",
                body,
                private_key,
                cert,
            )
            dian_track_id = res.get("track_id") or cufe_or_cude
            if dian_track_id and not res.get("errors"):
                import time
                # Esperar brevemente y consultar estado con GetStatusZip (hasta 2 intentos)
                res_status = {}
                for attempt in range(2):
                    time.sleep(2 if attempt == 0 else 3)
                    status_body = f"""<wcf:GetStatusZip xmlns:wcf="http://wcf.dian.colombia">
                      <wcf:trackId>{dian_track_id}</wcf:trackId>
                    </wcf:GetStatusZip>"""
                    res_status = _send_dian_soap(
                        endpoint,
                        "http://wcf.dian.colombia/IWcfDianCustomerServices/GetStatusZip",
                        status_body,
                        private_key,
                        cert,
                    )
                    desc_low = (res_status.get("status_description") or res_status.get("status_message") or "").lower()
                    if res_status.get("is_valid") or ("proceso" not in desc_low and res_status.get("status_code") != "98"):
                        break

                dian_status_code = res_status.get("status_code") or "00"
                desc_text = res_status.get("status_description") or res_status.get("status_message") or "Enviado a Habilitación DIAN"
                errs = "; ".join(res_status.get("errors") or [])
                dian_status_message = desc_text + (f" | {errs}" if errs else "")
                desc_low_final = desc_text.lower()
                is_set_accepted = (
                    dian_status_code == "2" and "aceptado" in desc_low_final
                ) or "se encuentra aceptado" in desc_low_final
                is_processing = (
                    dian_status_code == "98"
                    or "en proceso" in desc_low_final
                    or "batch en proceso" in desc_low_final
                )
                status = (
                    "accepted"
                    if (res_status.get("is_valid") or is_set_accepted)
                    else ("pending" if is_processing else "rejected")
                )
                if res_status.get("xml_base64_bytes"):
                    try:
                        app_response_xml = base64.b64decode(res_status["xml_base64_bytes"]).decode("utf-8", errors="ignore")
                    except Exception as exc:
                        logger.warning("No se pudo decodificar ApplicationResponse de Habilitación: %s", exc)
            else:
                status = "rejected"
                dian_status_code = res.get("status_code") or "99"
                dian_status_message = res.get("status_message") or "; ".join(res.get("errors") or ["Error al enviar a DIAN Habilitación"])
        else:
            # Producción síncrona: SendBillSync
            body = f"""<wcf:SendBillSync xmlns:wcf="http://wcf.dian.colombia">
              <wcf:fileName>{zip_filename}</wcf:fileName>
              <wcf:contentFile>{zip_b64}</wcf:contentFile>
            </wcf:SendBillSync>"""
            res = _send_dian_soap(
                endpoint,
                "http://wcf.dian.colombia/IWcfDianCustomerServices/SendBillSync",
                body,
                private_key,
                cert,
            )
            dian_track_id = res.get("track_id") or cufe_or_cude
            dian_status_code = res.get("status_code") or "99"
            errs = "; ".join(res.get("errors") or [])
            dian_status_message = (res.get("status_description") or res.get("status_message") or "") + (f" | {errs}" if errs else "")
            status = "accepted" if res.get("is_valid") else "rejected"
            if res.get("xml_base64_bytes"):
                try:
                    app_response_xml = base64.b64decode(res["xml_base64_bytes"]).decode("utf-8", errors="ignore")
                except Exception as exc:
                    logger.warning("No se pudo decodificar ApplicationResponse de Producción: %s", exc)
    else:
        status = "accepted"

    # 4. Construir AttachedDocument XML oficial
    attached_xml = build_attached_document_xml(
        config=config,
        move=move,
        dian_number=dian_number,
        issue_date_str=issue_date_str,
        issue_time_str=issue_time_str,
        cufe_or_cude=cufe_or_cude,
        signed_invoice_xml=signed_xml,
        app_response_xml=app_response_xml,
    )

    qr_text_payload = (
        f"NumFac: {dian_number}\n"
        f"FecFac: {issue_date_str}\n"
        f"HorFac: {issue_time_str}\n"
        f"NitFac: {nit_emisor}\n"
        f"DocAdq: {cust_nit}\n"
        f"ValFac: {float(move.amount_untaxed or 0.0):.2f}\n"
        f"ValIva: {float(move.amount_tax or 0.0):.2f}\n"
        f"ValOtroIm: 0.00\n"
        f"ValTolFac: {float(move.amount_total or 0.0):.2f}\n"
        f"{'CUDE' if (is_nc or is_nd) else 'CUFE'}: {cufe_or_cude}\n"
        f"{qr_url}"
    )

    # 5. Guardar o actualizar DianInvoiceStamp
    stamp = move.dian_stamp
    if not stamp:
        stamp = DianInvoiceStamp(move_id=move.id)
        db.add(stamp)

    stamp.document_type = doc_type
    stamp.environment = mode
    stamp.status = status
    stamp.cufe = cufe_or_cude
    stamp.dian_number = dian_number
    stamp.issue_time = issue_time_str
    stamp.qr_data = qr_text_payload
    stamp.pdf_url = f"/api/invoicing/{move.id}/pdf"
    stamp.xml_url = f"/api/invoicing/{move.id}/dian-xml"
    stamp.xml_content = signed_xml
    stamp.attached_document_xml = attached_xml
    stamp.dian_track_id = dian_track_id
    stamp.dian_status_code = dian_status_code
    stamp.dian_status_message = dian_status_message
    stamp.dian_application_response = app_response_xml
    stamp.is_signed_real = is_signed_real

    db.commit()
    db.refresh(stamp)
    return stamp


def query_dian_status(db: Session, move: AccountMove) -> Dict[str, Any]:
    """Consulta el estado actual de un documento emitido en la DIAN (GetStatus / GetStatusZip)."""
    if not move.dian_stamp:
        raise ValueError("Este documento aún no ha sido emitido a la DIAN.")

    config = get_or_create_dian_config(db)
    stamp = move.dian_stamp
    if stamp.environment == "simulation" or (config.operation_mode or "simulation") == "simulation":
        return {
            "status": stamp.status,
            "dian_status_code": stamp.dian_status_code or "00",
            "message": "Documento validado en Modo Simulación Local. Cuando actives Habilitación o Producción consultará en vivo a la DIAN.",
            "track_id": stamp.dian_track_id,
            "cufe": stamp.cufe,
        }

    private_key, cert, _ = _load_or_create_signing_credentials(config)
    endpoint = DIAN_WS_PROD_URL if config.operation_mode == "produccion" else DIAN_WS_HAB_URL

    # En Habilitación (SendTestSetAsync), DIAN indexa lotes por ZipKey (GetStatusZip), no siempre por CUFE
    use_zip = (
        stamp.environment == "habilitacion"
        and stamp.dian_track_id
        and not str(stamp.dian_track_id).startswith("SIM-")
        and stamp.dian_track_id != stamp.cufe
    )

    if use_zip:
        track_id = stamp.dian_track_id
        body = f"""<wcf:GetStatusZip xmlns:wcf="http://wcf.dian.colombia">
          <wcf:trackId>{track_id}</wcf:trackId>
        </wcf:GetStatusZip>"""
        res = _send_dian_soap(
            endpoint,
            "http://wcf.dian.colombia/IWcfDianCustomerServices/GetStatusZip",
            body,
            private_key,
            cert,
        )
    else:
        track_id = stamp.cufe or stamp.dian_track_id
        body = f"""<wcf:GetStatus xmlns:wcf="http://wcf.dian.colombia">
          <wcf:trackId>{track_id}</wcf:trackId>
        </wcf:GetStatus>"""
        res = _send_dian_soap(
            endpoint,
            "http://wcf.dian.colombia/IWcfDianCustomerServices/GetStatus",
            body,
            private_key,
            cert,
        )

    # Si GetStatusZip no devuelve resultado válido o dice TrackId no existe, intentar con GetStatus (CUFE)
    if use_zip and not res.get("is_valid") and res.get("status_code") == "66" and stamp.cufe:
        fallback_body = f"""<wcf:GetStatus xmlns:wcf="http://wcf.dian.colombia">
          <wcf:trackId>{stamp.cufe}</wcf:trackId>
        </wcf:GetStatus>"""
        res_fb = _send_dian_soap(
            endpoint,
            "http://wcf.dian.colombia/IWcfDianCustomerServices/GetStatus",
            fallback_body,
            private_key,
            cert,
        )
        if res_fb.get("is_valid") or res_fb.get("status_code") != "66":
            res = res_fb
            track_id = stamp.cufe

    stamp.dian_status_code = res.get("status_code") or stamp.dian_status_code
    desc_text = res.get("status_description") or res.get("status_message") or ""
    errs = "; ".join(res.get("errors") or [])
    stamp.dian_status_message = desc_text + (f" | {errs}" if errs else "")
    desc_low_final = desc_text.lower()
    is_set_accepted = (
        str(stamp.dian_status_code) == "2" and "aceptado" in desc_low_final
    ) or "se encuentra aceptado" in desc_low_final
    is_processing = (str(stamp.dian_status_code) == "98") or ("en proceso" in desc_low_final)
    if res.get("is_valid") or is_set_accepted:
        stamp.status = "accepted"
        if res.get("xml_base64_bytes"):
            try:
                stamp.dian_application_response = base64.b64decode(res["xml_base64_bytes"]).decode("utf-8", errors="ignore")
            except Exception as exc:
                logger.warning("No se pudo decodificar ApplicationResponse en GetStatus: %s", exc)
    elif is_processing:
        stamp.status = "pending"
    db.commit()

    return {
        "status": stamp.status,
        "dian_status_code": stamp.dian_status_code,
        "message": stamp.dian_status_message,
        "track_id": track_id,
        "cufe": stamp.cufe,
    }
