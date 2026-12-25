import os
from sqlalchemy import create_engine, inspect, text
from sqlalchemy.orm import declarative_base, sessionmaker

DATABASE_URL = os.getenv("DATABASE_URL", "sqlite:///./erp_odoo.db")

# Forzar el dialecto psycopg2 compatible para PostgreSQL en la nube
if DATABASE_URL.startswith("postgres://"):
    DATABASE_URL = DATABASE_URL.replace("postgres://", "postgresql+psycopg2://", 1)
elif DATABASE_URL.startswith("postgresql://") and not DATABASE_URL.startswith("postgresql+"):
    DATABASE_URL = DATABASE_URL.replace("postgresql://", "postgresql+psycopg2://", 1)

connect_args = {"check_same_thread": False} if DATABASE_URL.startswith("sqlite") else {}

engine = create_engine(
    DATABASE_URL,
    connect_args=connect_args,
    echo=False
)

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

Base = declarative_base()

def apply_migrations():
    """Garantiza automáticamente que las columnas añadidas existan en SQLite y PostgreSQL sin fallar."""
    try:
        inspector = inspect(engine)
        tables = inspector.get_table_names()
        migrations = [
            ("sale_order_line", "uom_name", "VARCHAR(64)"),
            ("account_move_line", "uom_name", "VARCHAR(64)"),
            ("stock_move", "uom_name", "VARCHAR(64)"),
            ("sale_order_line", "tax_percent", "FLOAT DEFAULT 19.0"),
            ("account_move_line", "tax_percent", "FLOAT DEFAULT 19.0"),
            # AccountMove DIAN extensions
            ("account_move", "origin_invoice_id", "INTEGER"),
            ("account_move", "payment_form", "VARCHAR(8) DEFAULT '1'"),
            ("account_move", "payment_means_code", "VARCHAR(8) DEFAULT '10'"),
            ("account_move", "discrepancy_code", "VARCHAR(8)"),
            ("account_move", "discrepancy_reason", "VARCHAR(255)"),
            # DianInvoiceStamp extensions
            ("dian_invoice_stamp", "document_type", "VARCHAR(32) DEFAULT 'Invoice'"),
            ("dian_invoice_stamp", "environment", "VARCHAR(32) DEFAULT 'simulation'"),
            ("dian_invoice_stamp", "issue_time", "VARCHAR(32)"),
            ("dian_invoice_stamp", "xml_content", "TEXT"),
            ("dian_invoice_stamp", "attached_document_xml", "TEXT"),
            ("dian_invoice_stamp", "dian_track_id", "VARCHAR(128)"),
            ("dian_invoice_stamp", "dian_status_code", "VARCHAR(32)"),
            ("dian_invoice_stamp", "dian_status_message", "TEXT"),
            ("dian_invoice_stamp", "dian_application_response", "TEXT"),
            ("dian_invoice_stamp", "is_signed_real", "BOOLEAN DEFAULT FALSE"),
            ("dian_invoice_stamp", "email_sent", "BOOLEAN DEFAULT FALSE"),
            ("dian_invoice_stamp", "email_sent_to", "VARCHAR(255)"),
            ("dian_invoice_stamp", "email_sent_at", "TIMESTAMP"),
            # DianConfig Software Propio DIAN + Resolución + Certificado + SMTP
            ("dian_config", "operation_mode", "VARCHAR(32) DEFAULT 'simulation'"),
            ("dian_config", "company_dv", "VARCHAR(4) DEFAULT '3'"),
            ("dian_config", "company_trade_name", "VARCHAR(255)"),
            ("dian_config", "company_type_organization", "VARCHAR(8) DEFAULT '1'"),
            ("dian_config", "company_type_regime", "VARCHAR(8) DEFAULT '48'"),
            ("dian_config", "company_tax_level_code", "VARCHAR(32) DEFAULT 'O-48'"),
            ("dian_config", "company_address", "VARCHAR(255) DEFAULT 'Carrera 15 # 22-45, Vía Palenque'"),
            ("dian_config", "company_city_code", "VARCHAR(16) DEFAULT '68001'"),
            ("dian_config", "company_city_name", "VARCHAR(128) DEFAULT 'Bucaramanga'"),
            ("dian_config", "company_department_code", "VARCHAR(8) DEFAULT '68'"),
            ("dian_config", "company_department_name", "VARCHAR(128) DEFAULT 'Santander'"),
            ("dian_config", "company_email", "VARCHAR(255) DEFAULT 'facturacion@empresa.com'"),
            ("dian_config", "company_phone", "VARCHAR(64) DEFAULT '+57 315 000 0000'"),
            ("dian_config", "company_merchant_registration", "VARCHAR(64) DEFAULT '0000000-00'"),
            ("dian_config", "software_id", "VARCHAR(128)"),
            ("dian_config", "software_pin", "VARCHAR(16)"),
            ("dian_config", "test_set_id", "VARCHAR(128)"),
            ("dian_config", "resolution_number", "VARCHAR(64) DEFAULT '18760000001'"),
            ("dian_config", "resolution_date", "VARCHAR(16) DEFAULT '2026-01-01'"),
            ("dian_config", "resolution_date_from", "VARCHAR(16) DEFAULT '2026-01-01'"),
            ("dian_config", "resolution_date_to", "VARCHAR(16) DEFAULT '2028-01-01'"),
            ("dian_config", "resolution_prefix", "VARCHAR(16) DEFAULT 'SETP'"),
            ("dian_config", "resolution_from", "INTEGER DEFAULT 990000000"),
            ("dian_config", "resolution_to", "INTEGER DEFAULT 995000000"),
            ("dian_config", "resolution_current", "INTEGER DEFAULT 990000001"),
            ("dian_config", "technical_key", "VARCHAR(255) DEFAULT 'fc8eac422eba16e22ffd8c6f94b3f40a6e38162c'"),
            ("dian_config", "nc_prefix", "VARCHAR(16) DEFAULT 'NC'"),
            ("dian_config", "nc_current", "INTEGER DEFAULT 1"),
            ("dian_config", "nd_prefix", "VARCHAR(16) DEFAULT 'ND'"),
            ("dian_config", "nd_current", "INTEGER DEFAULT 1"),
            ("dian_config", "cert_filename", "VARCHAR(255)"),
            ("dian_config", "cert_p12_base64", "TEXT"),
            ("dian_config", "cert_password", "VARCHAR(255)"),
            ("dian_config", "cert_subject", "VARCHAR(500)"),
            ("dian_config", "cert_issuer", "VARCHAR(500)"),
            ("dian_config", "cert_valid_until", "VARCHAR(32)"),
            ("dian_config", "smtp_host", "VARCHAR(255)"),
            ("dian_config", "smtp_port", "INTEGER DEFAULT 587"),
            ("dian_config", "smtp_user", "VARCHAR(255)"),
            ("dian_config", "smtp_password", "VARCHAR(255)"),
            ("dian_config", "smtp_from_name", "VARCHAR(255)"),
            ("dian_config", "smtp_use_tls", "BOOLEAN DEFAULT TRUE"),
            ("dian_config", "default_tax_percent", "FLOAT DEFAULT 0.0"),
            ("dian_config", "company_logo_base64", "TEXT"),
            ("dian_config", "company_logo_mime", "VARCHAR(64)"),
            ("dian_config", "bank_info", "TEXT"),
            ("dian_config", "invoice_footer_note", "TEXT"),
            # IVA por defecto configurable por producto (0% lubricantes, 19% filtros/servicios)
            ("product_product", "default_tax_percent", "FLOAT DEFAULT 19.0"),
        ]
        preparer = engine.dialect.identifier_preparer
        for tbl, col, col_type in migrations:
            if tbl in tables:
                cols = [c["name"] for c in inspector.get_columns(tbl)]
                if col not in cols:
                    print(f"[MIGRATION] Agregando columna {col} a {tbl}...")
                    safe_tbl = preparer.quote(tbl)
                    safe_col = preparer.quote(col)
                    if not col_type or ";" in col_type or "--" in col_type:
                        raise ValueError(f"Definición de tipo de columna no permitida: {col_type}")
                    with engine.begin() as conn:
                        conn.execute(text("ALTER TABLE " + safe_tbl + " ADD COLUMN " + safe_col + " " + col_type))
                        # Clasificación inicial automática (solo una vez al crear la columna):
                        # Lubricantes/aceites/grasas en Colombia no llevan IVA (0%)
                        if tbl == "product_product" and col == "default_tax_percent":
                            conn.execute(text("""
                                UPDATE product_product
                                SET default_tax_percent = 0.0
                                WHERE (
                                       LOWER(name) LIKE '%aceite%'
                                    OR LOWER(name) LIKE '%lubricante%'
                                    OR LOWER(name) LIKE '%grasa%'
                                    OR LOWER(name) LIKE '%hidraul%'
                                    OR LOWER(name) LIKE '%hidrául%'
                                    OR LOWER(name) LIKE '%transmisi%'
                                    OR LOWER(name) LIKE '%atf%'
                                    OR LOWER(name) LIKE '%valvulina%'
                                    OR LOWER(name) LIKE '%refrigerante%'
                                    OR LOWER(COALESCE(default_code, '')) LIKE 'lub-%'
                                    OR LOWER(COALESCE(default_code, '')) LIKE 'grs-%'
                                    OR LOWER(COALESCE(default_code, '')) LIKE 'atf%'
                                )
                                AND LOWER(name) NOT LIKE '%filtro%'
                                AND LOWER(name) NOT LIKE '%servicio%'
                                AND LOWER(COALESCE(default_code, '')) NOT LIKE 'flt-%'
                                AND LOWER(COALESCE(default_code, '')) NOT LIKE 'srv-%'
                            """))
                    print(f"[MIGRATION] Columna {col} agregada exitosamente a {tbl}.")
    except Exception as e:
        print(f"[MIGRATION WARNING] {e}")

def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
