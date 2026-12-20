"""
Suite de pruebas automáticas para los flujos críticos del ERP Grupo Soluciones.
Usa una base de datos SQLite en memoria aislada (no toca PostgreSQL ni erp_odoo.db).

Ejecutar con:
    python -m unittest discover -s backend/tests -v
o con pytest:
    pytest backend/tests -v
"""
import unittest
from datetime import date, datetime

from fastapi import HTTPException
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from backend.app.core.auth import (
    create_access_token,
    decode_token,
    hash_password,
    require_admin,
    verify_password,
)
from backend.app.core.crypto import ENC_PREFIX, decrypt_secret, encrypt_secret
from backend.app.core.database import Base
from backend.app.models.models import (
    AccountMove,
    DianConfig,
    IrSequence,
    ProductProduct,
    ResPartner,
    ResUser,
    SaleOrder,
    StockPicking,
)
from backend.app.modules.invoicing.router import (
    _serialize_dian_config,
    create_direct_invoice,
    delete_invoice,
    post_invoice,
)
from backend.app.schemas.schemas import AccountMoveCreate, AccountMoveLineCreate
from backend.app.services.dian_service import (
    calculate_dian_dv,
    clean_nit,
    compute_software_security_code,
)


def _make_test_session():
    engine = create_engine("sqlite:///:memory:", connect_args={"check_same_thread": False})
    Base.metadata.create_all(bind=engine)
    Session = sessionmaker(bind=engine, autocommit=False, autoflush=False)
    db = Session()

    # Secuencias mínimas necesarias
    for code, prefix in [
        ("account.move.out", "INV-2026-"),
        ("account.move.nc", "NC-2026-"),
        ("account.move.nd", "ND-2026-"),
        ("account.move.in", "COMP-2026-"),
        ("stock.picking.out", "REM/OUT/"),
        ("stock.picking.in", "REM/IN/"),
    ]:
        db.add(IrSequence(code=code, name=code, prefix=prefix, padding=4, next_number=1))
    db.commit()
    return db


class TestSecurityAndCrypto(unittest.TestCase):
    def test_password_hash_and_verify(self):
        hashed = hash_password("ClaveSegura123!")
        self.assertNotEqual(hashed, "ClaveSegura123!")
        self.assertTrue(verify_password("ClaveSegura123!", hashed))
        self.assertFalse(verify_password("OtraClave", hashed))

    def test_jwt_token_roundtrip(self):
        token = create_access_token({"sub": "42", "role": "admin"})
        payload = decode_token(token)
        self.assertEqual(payload["sub"], "42")
        self.assertEqual(payload["role"], "admin")

    def test_jwt_invalid_token_raises_401(self):
        with self.assertRaises(HTTPException) as ctx:
            decode_token("token.invalido.falso")
        self.assertEqual(ctx.exception.status_code, 401)

    def test_require_admin_allows_admin_and_blocks_employee(self):
        admin_user = ResUser(id=1, name="Administrador", email="admin@empresa.com", role="admin", active=True)
        emp_user = ResUser(id=2, name="Usuario", email="empleado@empresa.com", role="employee", active=True)
        self.assertIs(require_admin(admin_user), admin_user)
        with self.assertRaises(HTTPException) as ctx:
            require_admin(emp_user)
        self.assertEqual(ctx.exception.status_code, 403)

    def test_fernet_encryption_roundtrip_and_legacy_compat(self):
        self.assertEqual(decrypt_secret("valor-legado-texto-plano"), "valor-legado-texto-plano")
        enc = encrypt_secret("07145")
        self.assertTrue(enc.startswith(ENC_PREFIX))
        self.assertNotIn("07145", enc)
        self.assertEqual(decrypt_secret(enc), "07145")
        # Idempotente: no cifra dos veces
        self.assertEqual(encrypt_secret(enc), enc)

    def test_dian_config_serialization_masks_secrets(self):
        cfg = DianConfig(
            id=1,
            provider="dian_direct",
            operation_mode="simulation",
            is_sandbox=True,
            company_nit="901982865",
            company_dv="5",
            company_name="GRUPO COLOMBIA SOLUCIONES S.A.S.",
            software_pin=encrypt_secret("07145"),
            smtp_user="grupocolombiasolucionessas@gmail.com",
            smtp_password=encrypt_secret("abcdefghijklmnop"),
            resolution_prefix="SETP",
            resolution_from=990000000,
            resolution_to=995000000,
            resolution_current=990000001,
            updated_at=datetime.now(),
        )
        out = _serialize_dian_config(cfg)
        self.assertEqual(out.smtp_password, "")
        self.assertEqual(out.software_pin, "")
        self.assertTrue(out.has_smtp_password)


class TestDianCalculations(unittest.TestCase):
    def test_calculate_dian_dv_for_company_nit(self):
        nit, dv = clean_nit("901.982.865-5")
        self.assertEqual(nit, "901982865")
        self.assertEqual(dv, "5")
        self.assertEqual(calculate_dian_dv("901982865"), "5")

    def test_software_security_code_is_sha384_hex(self):
        code = compute_software_security_code(
            "b6ce885a-794b-4c3d-8ced-558153ee6664",
            "07145",
            "SETP990000001",
        )
        self.assertEqual(len(code), 96)  # SHA-384 hex length


class TestInvoicingAndStockFlows(unittest.TestCase):
    def setUp(self):
        self.db = _make_test_session()
        self.customer = ResPartner(name="Venta mostrador", vat="222222222222", is_customer=True, active=True)
        self.lubricant = ProductProduct(
            name="ACEITE MOBIL DELVAC 15W40 1/4",
            default_code="MOB-15W40",
            type="product",
            list_price=32000.0,
            standard_price=22000.0,
            qty_available=10.0,
            default_tax_percent=0.0,
            uom_name="Cuarto (946 ml)",
            active=True,
        )
        self.filter_prod = ProductProduct(
            name="Filtro de Aceite WIX",
            default_code="FLT-WIX-1",
            type="product",
            list_price=25000.0,
            standard_price=15000.0,
            qty_available=5.0,
            default_tax_percent=19.0,
            uom_name="Unidad",
            active=True,
        )
        self.db.add_all([self.customer, self.lubricant, self.filter_prod])
        self.db.commit()

    def tearDown(self):
        self.db.close()

    def test_direct_invoice_deducts_stock_and_calculates_mixed_iva(self):
        inv_in = AccountMoveCreate(
            partner_id=self.customer.id,
            move_type="out_invoice",
            invoice_date=date.today(),
            auto_post=True,
            lines=[
                AccountMoveLineCreate(
                    product_id=self.lubricant.id,
                    name=self.lubricant.name,
                    quantity=2,
                    price_unit=32000,
                    tax_percent=0,  # Lubricante sin IVA por ley
                ),
                AccountMoveLineCreate(
                    product_id=self.filter_prod.id,
                    name=self.filter_prod.name,
                    quantity=1,
                    price_unit=25000,
                    tax_percent=19,  # Filtro con IVA 19%
                ),
            ],
        )
        move = create_direct_invoice(inv_in, db=self.db)

        self.assertEqual(move.state, "posted")
        self.assertAlmostEqual(move.amount_untaxed, 89000.0)
        self.assertAlmostEqual(move.amount_tax, 4750.0)
        self.assertAlmostEqual(move.amount_total, 93750.0)

        self.db.refresh(self.lubricant)
        self.db.refresh(self.filter_prod)
        self.assertAlmostEqual(self.lubricant.qty_available, 8.0)
        self.assertAlmostEqual(self.filter_prod.qty_available, 4.0)

        # Remisión de salida automática creada
        pick = (
            self.db.query(StockPicking)
            .filter(StockPicking.origin == move.name, StockPicking.picking_type == "outgoing")
            .first()
        )
        self.assertIsNotNone(pick)
        self.assertEqual(pick.state, "done")

        # Al eliminar la factura directa se revierte el stock y se elimina la remisión
        delete_invoice(move.id, db=self.db)
        self.db.refresh(self.lubricant)
        self.db.refresh(self.filter_prod)
        self.assertAlmostEqual(self.lubricant.qty_available, 10.0)
        self.assertAlmostEqual(self.filter_prod.qty_available, 5.0)
        self.assertEqual(
            self.db.query(StockPicking).filter(StockPicking.origin == move.name).count(),
            0,
        )

    def test_draft_invoice_deducts_stock_only_when_posted(self):
        inv_in = AccountMoveCreate(
            partner_id=self.customer.id,
            move_type="out_invoice",
            auto_post=False,
            lines=[
                AccountMoveLineCreate(
                    product_id=self.lubricant.id,
                    name=self.lubricant.name,
                    quantity=3,
                    price_unit=32000,
                    tax_percent=0,
                ),
            ],
        )
        move = create_direct_invoice(inv_in, db=self.db)
        self.db.refresh(self.lubricant)
        self.assertAlmostEqual(self.lubricant.qty_available, 10.0)  # Borrador no descuenta

        post_invoice(move.id, db=self.db)
        self.db.refresh(self.lubricant)
        self.assertAlmostEqual(self.lubricant.qty_available, 7.0)  # Publicada sí descuenta

    def test_invoice_linked_to_sale_order_does_not_double_deduct(self):
        so = SaleOrder(name="SO-9999", partner_id=self.customer.id, state="sale", invoice_status="invoiced")
        self.db.add(so)
        self.db.flush()

        move = AccountMove(
            name="INV-2026-9999",
            move_type="out_invoice",
            partner_id=self.customer.id,
            sale_order_id=so.id,
            state="draft",
            amount_total=32000.0,
            amount_residual=32000.0,
        )
        self.db.add(move)
        self.db.commit()

        post_invoice(move.id, db=self.db)
        self.db.refresh(self.lubricant)
        self.assertAlmostEqual(self.lubricant.qty_available, 10.0)
        self.assertEqual(
            self.db.query(StockPicking).filter(StockPicking.origin == move.name).count(),
            0,
        )


if __name__ == "__main__":
    unittest.main()
