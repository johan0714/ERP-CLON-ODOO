import React, { useEffect, useState, useMemo } from 'react';
import api, { getCached } from '../../api/client';
import { formatCOP } from '../../utils/format';
import useAutoSync from '../../hooks/useAutoSync';
import {
  Plus,
  ChevronRight,
  CheckCircle2,
  AlertCircle,
  TrendingUp,
  TrendingDown,
} from 'lucide-react';

/**
 * Mini gráfica SVG de tendencia (sparkline) sin dependencias externas.
 * Solo se dibuja cuando existen datos reales (> 0 en al menos un punto).
 */
function Sparkline({ values = [], stroke = '#0f5f73', fill = 'rgba(15, 95, 115, 0.08)' }) {
  const hasData = values.length >= 2 && values.some((v) => Number(v) > 0);
  if (!hasData) {
    return (
      <div className="h-8 flex items-center text-[11px] text-slate-400">
        Sin serie histórica suficiente
      </div>
    );
  }

  const width = 120;
  const height = 32;
  const pad = 3;
  const nums = values.map((v) => Number(v) || 0);
  const min = Math.min(...nums);
  const max = Math.max(...nums);
  const range = max - min || 1;

  const points = nums.map((val, idx) => {
    const x = pad + (idx / (nums.length - 1)) * (width - pad * 2);
    const y = height - pad - ((val - min) / range) * (height - pad * 2);
    return [x, y];
  });

  const linePath = points.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const areaPath = `${linePath} L${points[points.length - 1][0].toFixed(1)},${height} L${points[0][0].toFixed(1)},${height} Z`;
  const last = points[points.length - 1];

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="w-full h-8 overflow-visible"
      aria-hidden="true"
    >
      <path d={areaPath} fill={fill} />
      <path d={linePath} fill="none" stroke={stroke} strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={last[0]} cy={last[1]} r="2.2" fill={stroke} />
    </svg>
  );
}

/**
 * Calcula variación porcentual real frente al mes anterior únicamente si hay base comparable (> 0).
 */
function computeMoMDelta(series, key) {
  if (!Array.isArray(series) || series.length < 2) return null;
  const current = Number(series[series.length - 1]?.[key] || 0);
  const prev = Number(series[series.length - 2]?.[key] || 0);
  if (prev <= 0) return null;
  const pct = ((current - prev) / prev) * 100;
  return Math.round(pct * 10) / 10;
}

function DeltaIndicator({ delta, invertColor = false, fallback = 'Sin mes previo comparable' }) {
  if (delta === null || delta === undefined) {
    return <span className="text-[11px] text-slate-400">{fallback}</span>;
  }
  const isUp = delta >= 0;
  const isPositiveStyle = invertColor ? !isUp : isUp;
  const colorCls = isPositiveStyle ? 'text-emerald-700' : 'text-rose-700';

  return (
    <span className={`inline-flex items-center gap-0.5 text-[11px] font-semibold tabular-nums ${colorCls}`}>
      {isUp ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
      <span>
        {isUp ? '+' : ''}
        {delta.toLocaleString('es-CO', { maximumFractionDigits: 1 })}% vs. mes ant.
      </span>
    </span>
  );
}

export default function DashboardView({ onNavigateApp, onNewOrder }) {
  const [metrics, setMetrics] = useState({
    total_sales: 0,
    pending_orders_count: 0,
    confirmed_orders_count: 0,
    total_products: 0,
    total_customers: 0,
    pending_deliveries: 0,
    unpaid_invoices_amount: 0,
    unpaid_invoices_count: 0,
    overdue_receivables_amount: 0,
    overdue_invoices_count: 0,
    accounts_payable_amount: 0,
    accounts_payable_count: 0,
    billed_sales_total: 0,
    billed_this_month: 0,
    collected_this_month: 0,
    purchases_total: 0,
    purchases_this_month: 0,
    net_cash_margin_month: 0,
    dian_accepted_count: 0,
    dian_mode: 'simulation',
    monthly_series: [],
    top_customers: [],
  });

  const [salesDocs, setSalesDocs] = useState([]);
  const [receivables, setReceivables] = useState(null);
  const [pendingPickings, setPendingPickings] = useState([]);
  const [purchases, setPurchases] = useState([]);
  const [rejectedDianCount, setRejectedDianCount] = useState(0);
  const [salesInvoices, setSalesInvoices] = useState([]);
  const [inventoryStats, setInventoryStats] = useState({
    low: [],
    out: [],
    healthyCount: 0,
    physicalCount: 0,
    totalValue: 0,
  });
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    loadDashboardData(false);
  }, []);

  useAutoSync(() => loadDashboardData(true), { intervalMs: 12000 });

  const applyInventoryStats = (prods) => {
    const physical = prods.filter((p) => p.type === 'product');
    const out = physical.filter((p) => (p.qty_available || 0) <= 0);
    const low = physical.filter((p) => (p.qty_available || 0) > 0 && (p.qty_available || 0) <= 5);
    const healthyCount = Math.max(0, physical.length - out.length - low.length);
    const totalValue = physical.reduce(
      (sum, p) => sum + Math.max(0, p.qty_available || 0) * (p.standard_price || p.list_price * 0.7),
      0
    );
    setInventoryStats({
      low,
      out,
      healthyCount,
      physicalCount: physical.length,
      totalValue,
    });
  };

  const loadDashboardData = async (silent = false) => {
    const cMetrics = getCached('/dashboard/metrics');
    const cOrders = getCached('/sales/');
    const cProducts = getCached('/inventory/products');
    const cReceivables = getCached('/invoicing/reports/receivables');
    const cPickings = getCached('/inventory/pickings', { picking_type: 'outgoing' });
    const cInvoices = getCached('/invoicing/', { move_type: 'all' });
    const hasCache = Boolean(cMetrics || cInvoices || cProducts);

    if (hasCache && !silent) {
      if (cMetrics) setMetrics((prev) => ({ ...prev, ...cMetrics }));
      if (Array.isArray(cOrders)) setSalesDocs(cOrders);
      if (cReceivables) setReceivables(cReceivables);
      if (Array.isArray(cPickings)) {
        setPendingPickings(cPickings.filter((pk) => pk.state !== 'done' && pk.state !== 'cancel'));
      }
      if (Array.isArray(cInvoices)) {
        setPurchases(cInvoices.filter((inv) => inv.move_type === 'in_invoice'));
        setRejectedDianCount(cInvoices.filter((inv) => inv.dian_stamp?.status === 'rejected').length);
        setSalesInvoices(
          cInvoices.filter((inv) => ['out_invoice', 'out_refund', 'out_debit'].includes(inv.move_type))
        );
      }
      if (Array.isArray(cProducts)) applyInventoryStats(cProducts);
      setLoading(false);
    }

    try {
      if (!silent && !hasCache) setLoading(true);
      const [
        metricsRes,
        ordersRes,
        productsRes,
        receivablesRes,
        pickingsRes,
        invoicesRes,
      ] = await Promise.allSettled([
        api.get('/dashboard/metrics'),
        api.get('/sales/'),
        api.get('/inventory/products'),
        api.get('/invoicing/reports/receivables'),
        api.get('/inventory/pickings', { params: { picking_type: 'outgoing' } }),
        api.get('/invoicing/', { params: { move_type: 'all' } }),
      ]);

      if (metricsRes.status === 'fulfilled' && metricsRes.value.data) {
        setMetrics((prev) => ({ ...prev, ...metricsRes.value.data }));
      }

      if (ordersRes.status === 'fulfilled' && Array.isArray(ordersRes.value.data)) {
        setSalesDocs(ordersRes.value.data);
      }

      if (receivablesRes.status === 'fulfilled' && receivablesRes.value.data) {
        setReceivables(receivablesRes.value.data);
      }

      if (pickingsRes.status === 'fulfilled' && Array.isArray(pickingsRes.value.data)) {
        setPendingPickings(pickingsRes.value.data.filter((pk) => pk.state !== 'done' && pk.state !== 'cancel'));
      }

      if (invoicesRes.status === 'fulfilled' && Array.isArray(invoicesRes.value.data)) {
        const allInv = invoicesRes.value.data;
        setPurchases(allInv.filter((inv) => inv.move_type === 'in_invoice'));
        setRejectedDianCount(allInv.filter((inv) => inv.dian_stamp?.status === 'rejected').length);
        setSalesInvoices(
          allInv.filter((inv) =>
            ['out_invoice', 'out_refund', 'out_debit'].includes(inv.move_type)
          )
        );
      }

      if (productsRes.status === 'fulfilled' && Array.isArray(productsRes.value.data)) {
        applyInventoryStats(productsRes.value.data);
      }
    } catch (err) {
      console.error('Error cargando datos del tablero', err);
    } finally {
      if (!silent) setLoading(false);
    }
  };

  // Construcción priorizada de la lista "Requiere atención" con datos reales existentes
  const attentionItems = useMemo(() => {
    const items = [];
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const in7Days = new Date(today);
    in7Days.setDate(in7Days.getDate() + 7);

    // 1. Facturas vencidas (cartera)
    const overdueCount = metrics.overdue_invoices_count || 0;
    if (overdueCount > 0) {
      const topDebtor = receivables?.customers?.find((c) => c.overdue_count > 0);
      items.push({
        id: 'overdue-invoices',
        severity: 'critical',
        title: `${overdueCount} factura${overdueCount === 1 ? '' : 's'} vencida${overdueCount === 1 ? '' : 's'} en cartera`,
        detail: topDebtor
          ? `${formatCOP(metrics.overdue_receivables_amount)} · mayor mora: ${topDebtor.max_days_overdue} d (${topDebtor.partner_name})`
          : `Saldo vencido total: ${formatCOP(metrics.overdue_receivables_amount)}`,
        actionLabel: 'Gestionar cartera',
        onClick: () => onNavigateApp('invoicing', 'receivables'),
      });
    }

    // 2. Facturas próximas a vencer (<= 7 días)
    if (receivables?.customers?.length) {
      const dueSoon = [];
      receivables.customers.forEach((c) => {
        (c.invoices || []).forEach((inv) => {
          if (inv.days_overdue === 0 && inv.invoice_date_due) {
            const d = new Date(`${inv.invoice_date_due}T00:00:00`);
            if (d >= today && d <= in7Days) dueSoon.push(inv);
          }
        });
      });
      if (dueSoon.length > 0) {
        const sumDueSoon = dueSoon.reduce((acc, i) => acc + (i.amount_residual || 0), 0);
        items.push({
          id: 'due-soon-invoices',
          severity: 'warning',
          title: `${dueSoon.length} factura${dueSoon.length === 1 ? '' : 's'} por vencer en los próximos 7 días`,
          detail: `Monto por vencer: ${formatCOP(sumDueSoon)}`,
          actionLabel: 'Ver vencimientos',
          onClick: () => onNavigateApp('invoicing', 'receivables'),
        });
      }
    }

    // 3. Compras por pagar vencidas o próximas a vencer (<= 7 días)
    const urgentPurchases = purchases.filter((p) => {
      if (p.state !== 'posted' || p.payment_state === 'paid' || (p.amount_residual || 0) <= 0.01) return false;
      const dueStr = p.invoice_date_due || p.invoice_date;
      if (!dueStr) return false;
      const d = new Date(`${dueStr}T00:00:00`);
      return d <= in7Days;
    });
    if (urgentPurchases.length > 0) {
      const sumUrgent = urgentPurchases.reduce((acc, p) => acc + (p.amount_residual || 0), 0);
      items.push({
        id: 'due-purchases',
        severity: 'warning',
        title: `${urgentPurchases.length} compra${urgentPurchases.length === 1 ? '' : 's'} por pagar vencida${urgentPurchases.length === 1 ? '' : 's'} o próxima${urgentPurchases.length === 1 ? '' : 's'} a vencer`,
        detail: `Por pagar: ${formatCOP(sumUrgent)}`,
        actionLabel: 'Ver compras',
        onClick: () => onNavigateApp('invoicing', 'purchases'),
      });
    }

    // 4. Remisiones pendientes de despacho
    if (pendingPickings.length > 0) {
      const firstPick = pendingPickings[0];
      items.push({
        id: 'pending-pickings',
        severity: 'warning',
        title: `${pendingPickings.length} remisión${pendingPickings.length === 1 ? '' : 'es'} pendiente${pendingPickings.length === 1 ? '' : 's'} de despacho`,
        detail: firstPick
          ? `Más reciente: ${firstPick.name}${firstPick.partner?.name ? ` · ${firstPick.partner.name}` : ''}`
          : 'Pendiente de validación en almacén',
        actionLabel: 'Ir a remisiones',
        onClick: () => onNavigateApp('inventory', 'pickings'),
      });
    }

    // 5. Referencias agotadas o con stock bajo
    if (inventoryStats.out.length > 0) {
      const sample = inventoryStats.out
        .slice(0, 2)
        .map((p) => p.name)
        .join(', ');
      items.push({
        id: 'out-of-stock',
        severity: 'critical',
        title: `${inventoryStats.out.length} referencia${inventoryStats.out.length === 1 ? '' : 's'} agotada${inventoryStats.out.length === 1 ? '' : 's'} (stock 0)`,
        detail: `${sample}${inventoryStats.out.length > 2 ? ` y ${inventoryStats.out.length - 2} más` : ''}`,
        actionLabel: 'Revisar inventario',
        onClick: () => onNavigateApp('inventory', 'products', { stockFilter: 'out_of_stock' }),
      });
    }
    if (inventoryStats.low.length > 0) {
      items.push({
        id: 'low-stock',
        severity: 'warning',
        title: `${inventoryStats.low.length} referencia${inventoryStats.low.length === 1 ? '' : 's'} con stock bajo (≤ 5 unidades)`,
        detail: inventoryStats.low
          .slice(0, 2)
          .map((p) => `${p.name} (${p.qty_available})`)
          .join(' · '),
        actionLabel: 'Reponer stock',
        onClick: () => onNavigateApp('inventory', 'products', { stockFilter: 'low_stock' }),
      });
    }

    // 6. Cotizaciones pendientes de respuesta
    const pendingQuotes = salesDocs.filter((o) => o.state === 'draft' || o.state === 'sent');
    if (pendingQuotes.length > 0) {
      const quotesSum = pendingQuotes.reduce((acc, q) => acc + (q.amount_total || 0), 0);
      items.push({
        id: 'pending-quotations',
        severity: 'info',
        title: `${pendingQuotes.length} cotización${pendingQuotes.length === 1 ? '' : 'es'} pendiente${pendingQuotes.length === 1 ? '' : 's'} de respuesta`,
        detail: `Valor cotizado: ${formatCOP(quotesSum)}`,
        actionLabel: 'Ver cotizaciones',
        onClick: () => onNavigateApp('sales', 'quotations'),
      });
    }

    return items;
  }, [metrics, receivables, purchases, pendingPickings, inventoryStats, salesDocs, onNavigateApp]);

  const series = metrics.monthly_series || [];
  const salesDelta = computeMoMDelta(series, 'sales');
  const purchasesDelta = computeMoMDelta(series, 'purchases');
  const maxBarValue = Math.max(
    1,
    ...series.flatMap((s) => [s.sales || 0, s.purchases || 0, s.collected || 0])
  );

  const todayLabel = useMemo(() => {
    const raw = new Date().toLocaleDateString('es-CO', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
    return raw.charAt(0).toUpperCase() + raw.slice(1);
  }, []);

  const currentMonthName = useMemo(
    () => new Date().toLocaleDateString('es-CO', { month: 'long' }),
    []
  );

  // Actividad reciente unificada: cotizaciones, pedidos y facturas (incluye ventas de mostrador sin pedido)
  const recentDocs = useMemo(() => {
    const orderDocs = salesDocs.map((o) => {
      const isQuote = o.state === 'draft' || o.state === 'sent';
      return {
        key: `so-${o.id}`,
        name: o.name,
        partnerName: o.partner?.name,
        date: o.date_order,
        total: o.amount_total,
        kind: isQuote ? 'quote' : 'order',
        sortId: o.id,
        onOpen: () => onNavigateApp('sales', isQuote ? 'quotations' : 'orders'),
      };
    });
    const invoiceDocs = salesInvoices.map((inv) => ({
      key: `inv-${inv.id}`,
      name: inv.dian_stamp?.dian_number || inv.name,
      partnerName: inv.partner?.name,
      date: inv.invoice_date ? `${inv.invoice_date}T12:00:00` : inv.create_date,
      total: inv.amount_total,
      kind: inv.move_type === 'out_refund' ? 'credit' : inv.move_type === 'out_debit' ? 'debit' : 'invoice',
      paid: inv.payment_state === 'paid',
      sortId: inv.id,
      onOpen: () => onNavigateApp('invoicing', 'invoices'),
    }));
    return [...orderDocs, ...invoiceDocs]
      .sort((a, b) => {
        const da = new Date(a.date || 0).getTime();
        const db = new Date(b.date || 0).getTime();
        if (db !== da) return db - da;
        return (b.sortId || 0) - (a.sortId || 0);
      })
      .slice(0, 8);
  }, [salesDocs, salesInvoices, onNavigateApp]);

  const RECENT_KIND_META = {
    quote: { label: 'Cotización', text: 'text-slate-600', dot: 'bg-slate-400' },
    order: { label: 'Pedido confirmado', text: 'text-emerald-700', dot: 'bg-emerald-600' },
    invoice: { label: 'Factura', text: 'text-blue-700', dot: 'bg-blue-600' },
    credit: { label: 'Nota crédito', text: 'text-rose-700', dot: 'bg-rose-500' },
    debit: { label: 'Nota débito', text: 'text-amber-700', dot: 'bg-amber-500' },
  };

  const severityDot = {
    critical: 'bg-rose-600',
    warning: 'bg-amber-500',
    info: 'bg-blue-600',
  };

  const healthyPct =
    inventoryStats.physicalCount > 0
      ? Math.round((inventoryStats.healthyCount / inventoryStats.physicalCount) * 100)
      : 0;
  const lowPct =
    inventoryStats.physicalCount > 0
      ? Math.round((inventoryStats.low.length / inventoryStats.physicalCount) * 100)
      : 0;
  const outPct = Math.max(0, 100 - healthyPct - lowPct);

  return (
    <div className="p-4 sm:p-6 max-w-7xl mx-auto space-y-5">
      {/* 1. Cabecera operativa sobria + Acciones rápidas (1 primario, 2 secundarios) */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-200">
        <div>
          <h1 className="text-lg font-semibold text-slate-900 tracking-tight">Resumen operativo</h1>
          <p className="text-xs text-slate-500 mt-0.5">{todayLabel}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigateApp('invoicing', 'invoices')}
            className="erp-btn-primary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Nueva factura</span>
          </button>
          <button
            type="button"
            onClick={() => (onNewOrder ? onNewOrder() : onNavigateApp('sales', 'quotations'))}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 text-xs font-medium transition cursor-pointer"
          >
            <span>Nueva cotización</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigateApp('invoicing', 'purchases')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 text-xs font-medium transition cursor-pointer"
          >
            <span>Nueva compra</span>
          </button>
        </div>
      </div>

      {/* Indicación DIAN: solo aparece si hay una alerta o error real que atender */}
      {rejectedDianCount > 0 && (
        <div
          onClick={() => onNavigateApp('invoicing', 'invoices')}
          className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-md border border-rose-200 bg-rose-50 text-rose-900 text-xs cursor-pointer hover:bg-rose-100/70 transition"
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            <span className="font-medium">
              Atención DIAN: {rejectedDianCount} documento{rejectedDianCount === 1 ? '' : 's'} rechazado
              {rejectedDianCount === 1 ? '' : 's'} pendiente{rejectedDianCount === 1 ? '' : 's'} de corrección y reenvío.
            </span>
          </div>
          <span className="font-semibold text-rose-700 shrink-0 inline-flex items-center gap-0.5">
            Revisar <ChevronRight className="w-3.5 h-3.5" />
          </span>
        </div>
      )}

      {/* 2. Sección "Requiere atención" (priorizada y accionable) */}
      <section aria-label="Requiere atención" className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-4 py-2.5 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-700">
            Requiere atención
          </h2>
          {!loading && (
            <span className="text-[11px] text-slate-500 tabular-nums">
              {attentionItems.length === 0
                ? '0 pendientes'
                : `${attentionItems.length} elemento${attentionItems.length === 1 ? '' : 's'}`}
            </span>
          )}
        </div>

        {loading ? (
          <div className="px-4 py-5 text-xs text-slate-400">Verificando pendientes operativos...</div>
        ) : attentionItems.length === 0 ? (
          <div className="px-4 py-3.5 flex items-center gap-2 text-xs text-emerald-800 bg-emerald-50/40">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span className="font-medium">Sin pendientes críticos</span>
            <span className="text-slate-500">— cartera, despachos, compras e inventario al día.</span>
          </div>
        ) : (
          <ul className="divide-y divide-slate-100">
            {attentionItems.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  onClick={item.onClick}
                  className="w-full px-4 py-2.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50 transition cursor-pointer group"
                >
                  <div className="flex items-start sm:items-center gap-2.5 min-w-0">
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 mt-1.5 sm:mt-0 ${severityDot[item.severity]}`}
                    />
                    <div className="min-w-0 flex flex-col sm:flex-row sm:items-baseline sm:gap-2">
                      <span className="text-xs font-semibold text-slate-900 truncate">
                        {item.title}
                      </span>
                      <span className="text-xs text-slate-500 truncate tabular-nums">
                        {item.detail}
                      </span>
                    </div>
                  </div>
                  <span className="text-xs font-medium text-[#0f5f73] group-hover:text-[#0b4a5a] shrink-0 inline-flex items-center gap-0.5">
                    <span className="hidden sm:inline">{item.actionLabel}</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* 3. Indicadores clave (4 KPIs sobrios, clicables completos, cifras tabulares, sparklines reales) */}
      <section aria-label="Indicadores clave" className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
        {/* KPI 1: Facturación neta del mes */}
        <div
          role="button"
          tabIndex={0}
          onClick={() => onNavigateApp('invoicing', 'invoices')}
          onKeyDown={(e) => e.key === 'Enter' && onNavigateApp('invoicing', 'invoices')}
          className="bg-white border border-slate-200 rounded-lg p-4 hover:border-slate-300 hover:bg-slate-50/40 transition cursor-pointer flex flex-col justify-between gap-3"
        >
          <div className="flex items-start justify-between gap-2">
            <span className="text-xs font-medium text-slate-500">Facturación neta ({currentMonthName})</span>
          </div>

          <div>
            <div className="text-2xl font-bold text-slate-900 tabular-nums tracking-tight">
              {formatCOP(metrics.billed_this_month)}
            </div>
            <div className="mt-1">
              {metrics.billed_this_month === 0 ? (
                <span className="text-[11px] text-slate-500">
                  Sin facturas emitidas en {currentMonthName} · Acum.: {formatCOP(metrics.billed_sales_total)}
                </span>
              ) : (
                <DeltaIndicator delta={salesDelta} />
              )}
            </div>
          </div>

          <div className="pt-1 border-t border-slate-100 space-y-1">
            <Sparkline values={series.map((s) => s.sales)} stroke="#0f5f73" fill="rgba(15, 95, 115, 0.08)" />
            <div className="flex justify-between text-[11px] text-slate-500 tabular-nums">
              <span>Recaudo mes: {formatCOP(metrics.collected_this_month)}</span>
              <span>6m</span>
            </div>
          </div>
        </div>

        {/* KPI 2: Cartera por cobrar */}
        <div
          role="button"
          tabIndex={0}
          onClick={() => onNavigateApp('invoicing', 'receivables')}
          onKeyDown={(e) => e.key === 'Enter' && onNavigateApp('invoicing', 'receivables')}
          className={`bg-white border rounded-lg p-4 hover:bg-slate-50/40 transition cursor-pointer flex flex-col justify-between gap-3 ${
            metrics.overdue_invoices_count > 0
              ? 'border-rose-200 hover:border-rose-300'
              : 'border-slate-200 hover:border-slate-300'
          }`}
        >
          <div className="flex items-start justify-between gap-2">
            <span className="text-xs font-medium text-slate-500">Cartera por cobrar</span>
            {metrics.overdue_invoices_count > 0 && (
              <span className="text-[11px] font-semibold text-rose-700 tabular-nums">
                {metrics.overdue_invoices_count} vencida{metrics.overdue_invoices_count === 1 ? '' : 's'}
              </span>
            )}
          </div>

          <div>
            <div className="text-2xl font-bold text-slate-900 tabular-nums tracking-tight">
              {formatCOP(metrics.unpaid_invoices_amount)}
            </div>
            <div className="mt-1 text-[11px] tabular-nums">
              {metrics.unpaid_invoices_amount === 0 ? (
                <span className="text-emerald-700 font-medium">Sin saldos pendientes de cobro</span>
              ) : metrics.overdue_invoices_count > 0 ? (
                <span className="text-rose-700 font-medium">
                  En mora: {formatCOP(metrics.overdue_receivables_amount)}
                </span>
              ) : (
                <span className="text-slate-500">
                  {metrics.unpaid_invoices_count} factura{metrics.unpaid_invoices_count === 1 ? '' : 's'} al día
                </span>
              )}
            </div>
          </div>

          <div className="pt-1 border-t border-slate-100 space-y-1">
            <Sparkline values={series.map((s) => s.collected)} stroke="#059669" fill="rgba(5, 150, 105, 0.08)" />
            <div className="flex justify-between text-[11px] text-slate-500">
              <span>Tendencia de recaudo</span>
              <span>6m</span>
            </div>
          </div>
        </div>

        {/* KPI 3: Compras y cuentas por pagar */}
        <div
          role="button"
          tabIndex={0}
          onClick={() => onNavigateApp('invoicing', 'purchases')}
          onKeyDown={(e) => e.key === 'Enter' && onNavigateApp('invoicing', 'purchases')}
          className="bg-white border border-slate-200 rounded-lg p-4 hover:border-slate-300 hover:bg-slate-50/40 transition cursor-pointer flex flex-col justify-between gap-3"
        >
          <div className="flex items-start justify-between gap-2">
            <span className="text-xs font-medium text-slate-500">Compras ({currentMonthName}) y CxP</span>
          </div>

          <div>
            <div className="text-2xl font-bold text-slate-900 tabular-nums tracking-tight">
              {formatCOP(metrics.purchases_this_month)}
            </div>
            <div className="mt-1">
              {metrics.purchases_this_month === 0 ? (
                <span className="text-[11px] text-slate-500 tabular-nums">
                  {metrics.accounts_payable_amount > 0
                    ? `Sin compras este mes · CxP: ${formatCOP(metrics.accounts_payable_amount)}`
                    : 'Sin compras este mes · Al día con proveedores'}
                </span>
              ) : (
                <DeltaIndicator delta={purchasesDelta} invertColor />
              )}
            </div>
          </div>

          <div className="pt-1 border-t border-slate-100 space-y-1">
            <Sparkline values={series.map((s) => s.purchases)} stroke="#b45309" fill="rgba(180, 83, 9, 0.08)" />
            <div className="flex justify-between text-[11px] text-slate-500 tabular-nums">
              <span>
                CxP: {formatCOP(metrics.accounts_payable_amount)} ({metrics.accounts_payable_count})
              </span>
              <span>6m</span>
            </div>
          </div>
        </div>

        {/* KPI 4: Inventario */}
        <div
          role="button"
          tabIndex={0}
          onClick={() => onNavigateApp('inventory', 'products')}
          onKeyDown={(e) => e.key === 'Enter' && onNavigateApp('inventory', 'products')}
          className="bg-white border border-slate-200 rounded-lg p-4 hover:border-slate-300 hover:bg-slate-50/40 transition cursor-pointer flex flex-col justify-between gap-3"
        >
          <div className="flex items-start justify-between gap-2">
            <span className="text-xs font-medium text-slate-500">Inventario valorizado</span>
            <span className="text-[11px] text-slate-500 tabular-nums">
              {inventoryStats.physicalCount} refs
            </span>
          </div>

          <div>
            <div className="text-2xl font-bold text-slate-900 tabular-nums tracking-tight">
              {formatCOP(inventoryStats.totalValue)}
            </div>
            <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
              {inventoryStats.physicalCount === 0
                ? 'Sin productos físicos registrados'
                : `${inventoryStats.out.length} agotadas · ${inventoryStats.low.length} con stock bajo`}
            </div>
          </div>

          <div className="pt-2 border-t border-slate-100 space-y-1.5" title="Distribución actual del catálogo (sin serie histórica mensual)">
            <div className="h-2 w-full rounded-xs overflow-hidden bg-slate-100 flex">
              {healthyPct > 0 && <div className="bg-emerald-600 h-full" style={{ width: `${healthyPct}%` }} />}
              {lowPct > 0 && <div className="bg-amber-500 h-full" style={{ width: `${lowPct}%` }} />}
              {outPct > 0 && <div className="bg-rose-500 h-full" style={{ width: `${outPct}%` }} />}
            </div>
            <div className="flex justify-between text-[11px] text-slate-500 tabular-nums">
              <span>{healthyPct}% disponible</span>
              <span>{metrics.pending_deliveries} rem. pend.</span>
            </div>
          </div>
        </div>
      </section>

      {/* 4. Flujo financiero 6 meses + Principales clientes */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Gráfica mensual sobria */}
        <div className="lg:col-span-2 bg-white border border-slate-200 rounded-lg p-4 flex flex-col justify-between space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-700">
                Flujo mensual (últimos 6 meses)
              </h2>
              <p className="text-[11px] text-slate-500">Facturación neta, recaudo y compras en COP</p>
            </div>
            <div className="flex items-center gap-3 text-[11px] text-slate-600">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#0f5f73]" />
                Facturado
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-emerald-600" />
                Recaudo
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-amber-600" />
                Compras
              </span>
            </div>
          </div>

          <div className="h-44 pt-2 flex items-end justify-between gap-3 border-b border-slate-200 pb-2 px-1">
            {series.length === 0 ? (
              <div className="w-full text-center text-xs text-slate-400 self-center">
                Sin movimientos en los últimos 6 meses.
              </div>
            ) : (
              series.map((m) => {
                const hSales = m.sales > 0 ? Math.max(4, Math.round((m.sales / maxBarValue) * 100)) : 0;
                const hColl = m.collected > 0 ? Math.max(4, Math.round((m.collected / maxBarValue) * 100)) : 0;
                const hPurch = m.purchases > 0 ? Math.max(4, Math.round((m.purchases / maxBarValue) * 100)) : 0;
                return (
                  <div key={m.month} className="flex-1 flex flex-col items-center h-full justify-end">
                    <div className="w-full flex items-end justify-center gap-1 h-36">
                      <div
                        title={`Facturado ${m.label}: ${formatCOP(m.sales)}`}
                        className="w-1/3 max-w-[18px] bg-[#0f5f73] hover:bg-[#0b4a5a] rounded-t-xs transition-colors"
                        style={{ height: `${hSales || 1.5}%`, opacity: hSales ? 1 : 0.2 }}
                      />
                      <div
                        title={`Recaudo ${m.label}: ${formatCOP(m.collected)}`}
                        className="w-1/3 max-w-[18px] bg-emerald-600 hover:bg-emerald-700 rounded-t-xs transition-colors"
                        style={{ height: `${hColl || 1.5}%`, opacity: hColl ? 1 : 0.2 }}
                      />
                      <div
                        title={`Compras ${m.label}: ${formatCOP(m.purchases)}`}
                        className="w-1/3 max-w-[18px] bg-amber-600 hover:bg-amber-700 rounded-t-xs transition-colors"
                        style={{ height: `${hPurch || 1.5}%`, opacity: hPurch ? 1 : 0.2 }}
                      />
                    </div>
                    <span className="text-[11px] font-medium text-slate-600 mt-2">{m.label}</span>
                  </div>
                );
              })
            )}
          </div>

          <div className="grid grid-cols-3 divide-x divide-slate-200 text-xs tabular-nums pt-1">
            <div className="pr-3">
              <div className="text-[11px] text-slate-500">Facturado mes</div>
              <div className="font-semibold text-slate-900 mt-0.5">{formatCOP(metrics.billed_this_month)}</div>
            </div>
            <div className="px-3">
              <div className="text-[11px] text-slate-500">Recaudo mes</div>
              <div className="font-semibold text-slate-900 mt-0.5">{formatCOP(metrics.collected_this_month)}</div>
            </div>
            <div className="pl-3">
              <div className="text-[11px] text-slate-500">Diferencia ventas − compras</div>
              <div
                className={`font-semibold mt-0.5 ${
                  metrics.net_cash_margin_month >= 0 ? 'text-emerald-700' : 'text-rose-700'
                }`}
              >
                {formatCOP(metrics.net_cash_margin_month)}
              </div>
            </div>
          </div>
        </div>

        {/* Principales clientes (tabla sobria) */}
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden flex flex-col">
          <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-700">
              Principales clientes
            </h2>
            <button
              type="button"
              onClick={() => onNavigateApp('invoicing', 'receivables')}
              className="text-xs font-medium text-blue-700 hover:text-blue-800 cursor-pointer"
            >
              Ver cartera
            </button>
          </div>

          {metrics.top_customers?.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-400">
              Sin facturación registrada por cliente todavía.
            </div>
          ) : (
            <ul className="divide-y divide-slate-100 flex-1">
              {metrics.top_customers.map((c) => (
                <li
                  key={c.partner_id}
                  onClick={() => onNavigateApp('invoicing', 'receivables')}
                  className="px-4 py-2.5 flex items-center justify-between gap-2 hover:bg-slate-50 cursor-pointer transition"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-slate-900 truncate">{c.name}</div>
                    <div className="text-[11px] text-slate-500 tabular-nums">
                      {c.invoices_count} factura{c.invoices_count === 1 ? '' : 's'}
                    </div>
                  </div>
                  <span className="text-xs font-semibold text-slate-900 tabular-nums shrink-0">
                    {formatCOP(c.total)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {/* 5. Actividad reciente (Pedidos y Cotizaciones) */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-700">
            Actividad comercial reciente
          </h2>
          <div className="flex items-center gap-3 text-xs">
            <button
              type="button"
              onClick={() => onNavigateApp('sales', 'quotations')}
              className="font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
            >
              Cotizaciones
            </button>
            <button
              type="button"
              onClick={() => onNavigateApp('sales', 'orders')}
              className="font-medium text-blue-700 hover:text-blue-800 cursor-pointer"
            >
              Pedidos de venta
            </button>
            <button
              type="button"
              onClick={() => onNavigateApp('invoicing', 'invoices')}
              className="font-medium text-blue-700 hover:text-blue-800 cursor-pointer"
            >
              Facturas
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[600px] text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-500">
              <tr>
                <th className="py-2.5 px-4">Documento</th>
                <th className="py-2.5 px-4">Cliente</th>
                <th className="py-2.5 px-4">Fecha</th>
                <th className="py-2.5 px-4">Estado</th>
                <th className="py-2.5 px-4 text-right">Total (COP)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={5} className="py-6 text-center text-slate-400">
                    Cargando registros recientes...
                  </td>
                </tr>
              ) : recentDocs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-6 text-center text-slate-400">
                    No hay cotizaciones, pedidos ni facturas registrados todavía.
                  </td>
                </tr>
              ) : (
                recentDocs.map((doc) => {
                  const meta = RECENT_KIND_META[doc.kind] || RECENT_KIND_META.order;
                  return (
                    <tr
                      key={doc.key}
                      onClick={doc.onOpen}
                      className="hover:bg-slate-50 cursor-pointer transition-colors"
                    >
                      <td className="py-2.5 px-4 font-mono erp-link">{doc.name}</td>
                      <td className="py-2.5 px-4 font-medium text-slate-800 truncate max-w-[240px]">
                        {doc.partnerName || 'Consumidor Final'}
                      </td>
                      <td className="py-2.5 px-4 text-slate-500 tabular-nums">
                        {doc.date ? new Date(doc.date).toLocaleDateString('es-CO') : '-'}
                      </td>
                      <td className="py-2.5 px-4">
                        <span className={`inline-flex items-center gap-1.5 text-[11px] font-medium ${meta.text}`}>
                          <span className={`w-1.5 h-1.5 rounded-full ${meta.dot}`} />
                          {meta.label}
                          {doc.kind === 'invoice' && (
                            <span className="text-slate-400 font-normal">
                              · {doc.paid ? 'Pagada' : 'Pendiente'}
                            </span>
                          )}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-right font-semibold text-slate-900 tabular-nums">
                        {formatCOP(doc.total)}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
