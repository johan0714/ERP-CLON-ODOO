from datetime import date
from fastapi import APIRouter, Depends
from sqlalchemy import func
from sqlalchemy.orm import Session
from backend.app.core.database import get_db
from backend.app.models.models import (
    AccountMove,
    AccountPayment,
    DianConfig,
    DianInvoiceStamp,
    ProductProduct,
    ResPartner,
    SaleOrder,
    StockPicking,
)

router = APIRouter(prefix="/dashboard", tags=["Dashboard"])

MONTH_NAMES_ES = ["", "Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"]


def _last_n_months(today: date, n: int = 6):
    res = []
    y, m = today.year, today.month
    for _ in range(n):
        res.append((y, m))
        m -= 1
        if m == 0:
            m = 12
            y -= 1
    return list(reversed(res))


@router.get("/metrics")
def get_dashboard_metrics(db: Session = Depends(get_db)):
    today = date.today()
    month_start = date(today.year, today.month, 1)

    total_sales = db.query(func.sum(SaleOrder.amount_total)).filter(SaleOrder.state.in_(["sale", "done"])).scalar() or 0.0
    pending_orders_count = db.query(SaleOrder).filter(SaleOrder.state == "draft").count()
    confirmed_orders_count = db.query(SaleOrder).filter(SaleOrder.state == "sale").count()

    total_products = db.query(ProductProduct).filter(ProductProduct.active == True).count()
    total_customers = db.query(ResPartner).filter(ResPartner.active == True, ResPartner.is_customer == True).count()
    pending_deliveries = db.query(StockPicking).filter(StockPicking.picking_type == "outgoing", StockPicking.state != "done").count()

    # Cartera por cobrar (CxC) y Mora
    open_sales_invoices = db.query(AccountMove).filter(
        AccountMove.move_type.in_(["out_invoice", "out_debit"]),
        AccountMove.state == "posted",
        AccountMove.payment_state != "paid",
        AccountMove.amount_residual > 0.01,
    ).all()

    unpaid_invoices_amount = sum(float(i.amount_residual or 0.0) for i in open_sales_invoices)
    unpaid_invoices_count = len(open_sales_invoices)
    overdue_receivables_amount = sum(
        float(i.amount_residual or 0.0)
        for i in open_sales_invoices
        if (i.invoice_date_due or i.invoice_date or today) < today
    )
    overdue_invoices_count = sum(
        1 for i in open_sales_invoices if (i.invoice_date_due or i.invoice_date or today) < today
    )

    # Cuentas por pagar (CxP) a Proveedores
    open_purchases = db.query(AccountMove).filter(
        AccountMove.move_type == "in_invoice",
        AccountMove.state == "posted",
        AccountMove.payment_state != "paid",
        AccountMove.amount_residual > 0.01,
    ).all()
    accounts_payable_amount = sum(float(p.amount_residual or 0.0) for p in open_purchases)
    accounts_payable_count = len(open_purchases)

    # Todos los documentos contables para métricas de facturación, compras y serie de 6 meses
    all_moves = db.query(AccountMove).all()
    all_payments = db.query(AccountPayment).all()

    billed_sales_total = 0.0
    billed_this_month = 0.0
    purchases_total = 0.0
    purchases_this_month = 0.0
    customer_totals = {}

    months_keys = _last_n_months(today, 6)
    monthly_map = {
        f"{y:04d}-{m:02d}": {"month": f"{y:04d}-{m:02d}", "label": f"{MONTH_NAMES_ES[m]} {str(y)[2:]}", "sales": 0.0, "purchases": 0.0, "collected": 0.0}
        for y, m in months_keys
    }

    for mv in all_moves:
        amt = float(mv.amount_total or 0.0)
        m_date = mv.invoice_date or today
        ym = f"{m_date.year:04d}-{m_date.month:02d}"

        if mv.move_type in ("out_invoice", "out_debit"):
            billed_sales_total += amt
            if m_date >= month_start:
                billed_this_month += amt
            if ym in monthly_map:
                monthly_map[ym]["sales"] += amt
            pid = mv.partner_id
            if pid not in customer_totals:
                customer_totals[pid] = {
                    "partner_id": pid,
                    "name": mv.partner.name if mv.partner else "Cliente",
                    "vat": mv.partner.vat if mv.partner else "",
                    "total": 0.0,
                    "invoices_count": 0,
                }
            customer_totals[pid]["total"] += amt
            customer_totals[pid]["invoices_count"] += 1
        elif mv.move_type == "out_refund":
            billed_sales_total -= amt
            if m_date >= month_start:
                billed_this_month -= amt
            if ym in monthly_map:
                monthly_map[ym]["sales"] -= amt
        elif mv.move_type == "in_invoice":
            purchases_total += amt
            if m_date >= month_start:
                purchases_this_month += amt
            if ym in monthly_map:
                monthly_map[ym]["purchases"] += amt

    collected_this_month = 0.0
    for pay in all_payments:
        if pay.move and pay.move.move_type in ("out_invoice", "out_debit"):
            p_date = pay.payment_date or today
            p_amt = float(pay.amount or 0.0)
            if p_date >= month_start:
                collected_this_month += p_amt
            ym = f"{p_date.year:04d}-{p_date.month:02d}"
            if ym in monthly_map:
                monthly_map[ym]["collected"] += p_amt

    monthly_series = []
    for y, m in months_keys:
        row = monthly_map[f"{y:04d}-{m:02d}"]
        monthly_series.append({
            "month": row["month"],
            "label": row["label"],
            "sales": round(max(0.0, row["sales"]), 2),
            "purchases": round(row["purchases"], 2),
            "collected": round(row["collected"], 2),
        })

    top_customers = sorted(customer_totals.values(), key=lambda x: -x["total"])[:5]
    for tc in top_customers:
        tc["total"] = round(tc["total"], 2)

    dian_accepted_count = db.query(DianInvoiceStamp).filter(DianInvoiceStamp.status == "accepted").count()
    dian_cfg = db.query(DianConfig).first()
    dian_mode = (dian_cfg.operation_mode if dian_cfg and dian_cfg.operation_mode else "simulation")

    return {
        "total_sales": round(total_sales, 2),
        "pending_orders_count": pending_orders_count,
        "confirmed_orders_count": confirmed_orders_count,
        "total_products": total_products,
        "total_customers": total_customers,
        "pending_deliveries": pending_deliveries,
        "unpaid_invoices_amount": round(unpaid_invoices_amount, 2),
        "unpaid_invoices_count": unpaid_invoices_count,
        "overdue_receivables_amount": round(overdue_receivables_amount, 2),
        "overdue_invoices_count": overdue_invoices_count,
        "accounts_payable_amount": round(accounts_payable_amount, 2),
        "accounts_payable_count": accounts_payable_count,
        "billed_sales_total": round(billed_sales_total, 2),
        "billed_this_month": round(billed_this_month, 2),
        "collected_this_month": round(collected_this_month, 2),
        "purchases_total": round(purchases_total, 2),
        "purchases_this_month": round(purchases_this_month, 2),
        "net_cash_margin_month": round(billed_this_month - purchases_this_month, 2),
        "dian_accepted_count": dian_accepted_count,
        "dian_mode": dian_mode,
        "monthly_series": monthly_series,
        "top_customers": top_customers,
    }
