import React, { useEffect, useState } from 'react';
import api from '../../api/client';
import { formatCOP } from '../../utils/format';
import Badge from '../../components/Badge';
import useAutoSync from '../../hooks/useAutoSync';
import {
  TrendingUp,
  Package,
  Receipt,
  Truck,
  ArrowRight,
  PlusCircle,
  AlertTriangle,
  Boxes,
  Wallet,
  PackagePlus,
  ShieldCheck,
  BarChart3,
  Award,
  Layers,
} from 'lucide-react';

export default function DashboardView({ onNavigateApp, onNewOrder, onNewProduct }) {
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
  const [recentOrders, setRecentOrders] = useState([]);
  const [stockAlerts, setStockAlerts] = useState({ low: [], out: [], totalValue: 0 });
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    loadDashboardData(false);
  }, []);

  useAutoSync(() => loadDashboardData(true), { intervalMs: 12000 });

  const loadDashboardData = async (silent = false) => {
    try {
      if (!silent) setLoading(true);
      const [metricsRes, ordersRes, productsRes] = await Promise.allSettled([
        api.get('/dashboard/metrics'),
        api.get('/sales/'),
        api.get('/inventory/products'),
      ]);

      if (metricsRes.status === 'fulfilled' && metricsRes.value.data) {
        setMetrics((prev) => ({ ...prev, ...metricsRes.value.data }));
      }

      if (ordersRes.status === 'fulfilled' && Array.isArray(ordersRes.value.data)) {
        setRecentOrders(ordersRes.value.data.slice(0, 5));
      }

      if (productsRes.status === 'fulfilled' && Array.isArray(productsRes.value.data)) {
        const prods = productsRes.value.data;
        const low = prods.filter((p) => p.type === 'product' && p.qty_available > 0 && p.qty_available <= 5);
        const out = prods.filter((p) => p.type === 'product' && p.qty_available <= 0);
        const totalVal = prods.reduce(
          (sum, p) => sum + Math.max(0, p.qty_available || 0) * (p.standard_price || p.list_price * 0.7),
          0
        );
        setStockAlerts({ low, out, totalValue: totalVal });
      }
    } catch (err) {
      console.error('Error loading dashboard data', err);
    } finally {
      setLoading(false);
    }
  };

  const series = metrics.monthly_series || [];
  const maxBarValue = Math.max(
    1,
    ...series.flatMap((s) => [s.sales || 0, s.purchases || 0, s.collected || 0])
  );

  const dianBadge =
    metrics.dian_mode === 'produccion'
      ? { label: 'DIAN Producción Oficial', cls: 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40' }
      : metrics.dian_mode === 'habilitacion'
      ? { label: 'DIAN Habilitación', cls: 'bg-blue-500/30 text-blue-100 border-blue-300/40' }
      : { label: 'DIAN Simulación Local', cls: 'bg-amber-400/20 text-amber-100 border-amber-300/40' };

  const kpis = [
    {
      title: 'Facturación Neta (Mes)',
      value: formatCOP(metrics.billed_this_month),
      subtext: `Acumulado: ${formatCOP(metrics.billed_sales_total)} · Recaudo mes: ${formatCOP(metrics.collected_this_month)}`,
      icon: TrendingUp,
      iconBg: 'bg-blue-600 text-white',
      app: 'invoicing',
      subView: 'invoices',
    },
    {
      title: 'Cartera Clientes (CxC)',
      value: formatCOP(metrics.unpaid_invoices_amount),
      subtext:
        metrics.overdue_invoices_count > 0
          ? `${metrics.overdue_invoices_count} vencida(s) por ${formatCOP(metrics.overdue_receivables_amount)}`
          : `${metrics.unpaid_invoices_count} factura(s) al día`,
      alert: metrics.overdue_invoices_count > 0,
      icon: Wallet,
      iconBg: metrics.overdue_invoices_count > 0 ? 'bg-rose-600 text-white' : 'bg-indigo-600 text-white',
      app: 'invoicing',
      subView: 'receivables',
    },
    {
      title: 'Compras & CxP Proveedores',
      value: formatCOP(metrics.accounts_payable_amount),
      subtext: `Compras mes: ${formatCOP(metrics.purchases_this_month)} (${metrics.accounts_payable_count} por pagar)`,
      icon: PackagePlus,
      iconBg: 'bg-amber-600 text-white',
      app: 'invoicing',
      subView: 'purchases',
    },
    {
      title: 'Inventario & Despachos',
      value: formatCOP(stockAlerts.totalValue),
      subtext: `${metrics.total_products} refs · ${metrics.pending_deliveries} remisiones pendientes`,
      icon: Boxes,
      iconBg: 'bg-emerald-600 text-white',
      app: 'inventory',
      subView: 'products',
    },
  ];

  return (
    <div className="p-4 sm:p-6 max-w-7xl mx-auto space-y-6">
      {/* Banner Ejecutivo */}
      <div className="bg-gradient-to-r from-blue-900 via-blue-800 to-indigo-900 rounded-2xl p-6 text-white shadow-lg flex flex-col md:flex-row items-start md:items-center justify-between gap-5">
        <div>
          <div className="flex flex-wrap items-center gap-2 mb-2">
            <span className="inline-flex items-center space-x-1.5 px-3 py-1 rounded-full bg-blue-700/60 border border-blue-400/30 text-[11px] font-semibold text-blue-100">
              <span>Grupo Soluciones Colombia</span>
              <span>•</span>
              <span>Lubricantes & Filtros</span>
            </span>
            <span className={`inline-flex items-center space-x-1 px-2.5 py-1 rounded-full border text-[11px] font-bold ${dianBadge.cls}`}>
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>{dianBadge.label} ({metrics.dian_accepted_count} docs)</span>
            </span>
          </div>
          <h1 className="text-2xl md:text-3xl font-black tracking-tight">
            Panel Financiero & Operaciones ERP
          </h1>
          <p className="text-blue-100/80 text-xs md:text-sm mt-1 max-w-2xl leading-relaxed">
            Control unificado de ventas, facturación electrónica DIAN por software propio, cartera por cliente, compras a proveedores e inventario en tiempo real.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => onNavigateApp('invoicing', 'invoices')}
            className="flex items-center space-x-1.5 bg-white text-blue-900 hover:bg-blue-50 font-bold px-4 py-2.5 rounded-xl text-xs shadow-md transition cursor-pointer active:scale-95"
          >
            <Receipt className="w-4 h-4 text-blue-700" />
            <span>Facturación DIAN</span>
          </button>
          <button
            onClick={onNewOrder}
            className="flex items-center space-x-1.5 bg-blue-700/80 hover:bg-blue-700 text-white font-semibold px-3.5 py-2.5 rounded-xl text-xs border border-blue-400/30 transition cursor-pointer active:scale-95"
          >
            <PlusCircle className="w-4 h-4 text-blue-200" />
            <span>+ Cotizar</span>
          </button>
          <button
            onClick={() => onNavigateApp('invoicing', 'purchases')}
            className="flex items-center space-x-1.5 bg-emerald-600/90 hover:bg-emerald-600 text-white font-semibold px-3.5 py-2.5 rounded-xl text-xs transition cursor-pointer active:scale-95"
          >
            <PackagePlus className="w-4 h-4" />
            <span>+ Compra</span>
          </button>
        </div>
      </div>

      {/* 4 KPIs Financieros Principales */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {kpis.map((kpi, idx) => {
          const Icon = kpi.icon;
          return (
            <div
              key={idx}
              onClick={() => onNavigateApp(kpi.app, kpi.subView)}
              className={`bg-white border ${kpi.alert ? 'border-rose-300 ring-2 ring-rose-500/10' : 'border-slate-200'} p-5 rounded-2xl shadow-xs hover:shadow-md hover:border-blue-300 transition-all cursor-pointer flex flex-col justify-between group`}
            >
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  {kpi.title}
                </span>
                <div className={`p-2.5 rounded-xl ${kpi.iconBg} shadow-xs group-hover:scale-105 transition-transform`}>
                  <Icon className="w-4 h-4" />
                </div>
              </div>
              <div className="mt-3.5">
                <h3 className={`text-2xl font-black tracking-tight ${kpi.alert ? 'text-rose-700' : 'text-slate-900'}`}>
                  {kpi.value}
                </h3>
                <p className={`text-[11px] mt-1 font-medium ${kpi.alert ? 'text-rose-600 font-bold' : 'text-slate-500'}`}>
                  {kpi.subtext}
                </p>
              </div>
              <div className="mt-3.5 pt-2.5 border-t border-slate-100 flex items-center justify-between text-xs font-semibold text-blue-600 group-hover:text-blue-800">
                <span>Abrir módulo</span>
                <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-1 transition-transform" />
              </div>
            </div>
          );
        })}
      </div>

      {/* Gráfica Financiera 6 Meses (Ventas vs Recaudo vs Compras) + Top Clientes */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2 bg-white border border-slate-200 rounded-2xl p-5 shadow-xs space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="flex items-center space-x-2">
                <BarChart3 className="w-4 h-4 text-blue-700" />
                <h2 className="text-sm font-black text-slate-900">Flujo Mensual: Ventas vs Recaudo vs Compras</h2>
              </div>
              <p className="text-[11px] text-slate-500">Comparativo de los últimos 6 meses en Pesos Colombianos (COP)</p>
            </div>
            <div className="flex items-center space-x-3 text-[11px] font-bold">
              <span className="inline-flex items-center space-x-1 text-blue-700">
                <span className="w-2.5 h-2.5 rounded-xs bg-blue-600"></span>
                <span>Facturado</span>
              </span>
              <span className="inline-flex items-center space-x-1 text-emerald-700">
                <span className="w-2.5 h-2.5 rounded-xs bg-emerald-500"></span>
                <span>Recaudo</span>
              </span>
              <span className="inline-flex items-center space-x-1 text-amber-700">
                <span className="w-2.5 h-2.5 rounded-xs bg-amber-500"></span>
                <span>Compras</span>
              </span>
            </div>
          </div>

          <div className="h-52 pt-4 flex items-end justify-between gap-3 border-b border-slate-200 pb-2 px-1">
            {series.length === 0 ? (
              <div className="w-full text-center text-xs text-slate-400 self-center">Cargando gráfica...</div>
            ) : (
              series.map((m) => {
                const hSales = Math.max(4, Math.round(((m.sales || 0) / maxBarValue) * 100));
                const hColl = Math.max(4, Math.round(((m.collected || 0) / maxBarValue) * 100));
                const hPurch = Math.max(4, Math.round(((m.purchases || 0) / maxBarValue) * 100));
                return (
                  <div key={m.month} className="flex-1 flex flex-col items-center h-full justify-end group">
                    <div className="w-full flex items-end justify-center gap-1 h-40">
                      <div
                        title={`Facturado ${m.label}: ${formatCOP(m.sales)}`}
                        className="w-1/3 max-w-[20px] bg-blue-600 hover:bg-blue-700 rounded-t-md transition-all"
                        style={{ height: `${m.sales > 0 ? hSales : 2}%` }}
                      />
                      <div
                        title={`Recaudo ${m.label}: ${formatCOP(m.collected)}`}
                        className="w-1/3 max-w-[20px] bg-emerald-500 hover:bg-emerald-600 rounded-t-md transition-all"
                        style={{ height: `${m.collected > 0 ? hColl : 2}%` }}
                      />
                      <div
                        title={`Compras ${m.label}: ${formatCOP(m.purchases)}`}
                        className="w-1/3 max-w-[20px] bg-amber-500 hover:bg-amber-600 rounded-t-md transition-all"
                        style={{ height: `${m.purchases > 0 ? hPurch : 2}%` }}
                      />
                    </div>
                    <span className="text-[11px] font-bold text-slate-600 mt-2">{m.label}</span>
                  </div>
                );
              })
            )}
          </div>

          <div className="grid grid-cols-3 gap-2 pt-1 text-center text-xs">
            <div className="bg-blue-50/70 rounded-xl p-2.5 border border-blue-100">
              <div className="text-[10px] font-bold uppercase text-blue-600">Facturado Mes</div>
              <div className="font-black text-blue-900">{formatCOP(metrics.billed_this_month)}</div>
            </div>
            <div className="bg-emerald-50/70 rounded-xl p-2.5 border border-emerald-100">
              <div className="text-[10px] font-bold uppercase text-emerald-600">Recaudo Mes</div>
              <div className="font-black text-emerald-900">{formatCOP(metrics.collected_this_month)}</div>
            </div>
            <div className="bg-slate-50 rounded-xl p-2.5 border border-slate-200">
              <div className="text-[10px] font-bold uppercase text-slate-500">Margen Ventas - Compras</div>
              <div className={`font-black ${metrics.net_cash_margin_month >= 0 ? 'text-emerald-700' : 'text-rose-600'}`}>
                {formatCOP(metrics.net_cash_margin_month)}
              </div>
            </div>
          </div>
        </div>

        {/* Top 5 Clientes por Facturación */}
        <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center space-x-2">
                <Award className="w-4 h-4 text-amber-500" />
                <h2 className="text-sm font-black text-slate-900">Top Clientes</h2>
              </div>
              <button
                onClick={() => onNavigateApp('invoicing', 'receivables')}
                className="text-xs font-bold text-blue-600 hover:underline cursor-pointer"
              >
                Ver Cartera &rarr;
              </button>
            </div>

            {metrics.top_customers?.length === 0 ? (
              <div className="text-xs text-slate-400 py-8 text-center">
                Aún no hay facturas registradas para calcular el ranking.
              </div>
            ) : (
              <div className="space-y-3">
                {metrics.top_customers.map((c, idx) => (
                  <div
                    key={c.partner_id}
                    className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50 border border-slate-100"
                  >
                    <div className="flex items-center space-x-2.5 min-w-0">
                      <span className="w-6 h-6 rounded-lg bg-blue-700 text-white text-[11px] font-black flex items-center justify-center shrink-0">
                        {idx + 1}
                      </span>
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-900 truncate">{c.name}</div>
                        <div className="text-[10px] text-slate-500">{c.invoices_count} factura(s)</div>
                      </div>
                    </div>
                    <span className="text-xs font-black text-blue-700 shrink-0 ml-2">
                      {formatCOP(c.total)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Alertas de Inventario y Cartera Vencida */}
      {(stockAlerts.out.length > 0 || stockAlerts.low.length > 0 || metrics.overdue_invoices_count > 0) && (
        <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center space-x-2">
              <AlertTriangle className="w-4 h-4 text-amber-500" />
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                Alertas Operativas (Stock & Cartera)
              </h2>
            </div>
            <button
              onClick={() => onNavigateApp('inventory', 'products')}
              className="text-xs font-semibold text-blue-600 hover:text-blue-800 cursor-pointer"
            >
              Gestionar Inventario &rarr;
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {metrics.overdue_invoices_count > 0 && (
              <div
                onClick={() => onNavigateApp('invoicing', 'receivables')}
                className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs flex items-center justify-between cursor-pointer hover:bg-rose-100/70 transition"
              >
                <div>
                  <span className="font-bold text-rose-800 block">
                    {metrics.overdue_invoices_count} Factura(s) Vencida(s)
                  </span>
                  <span className="text-[11px] text-rose-600 font-semibold">
                    Mora total: {formatCOP(metrics.overdue_receivables_amount)}
                  </span>
                </div>
                <Badge variant="danger" size="xs">Cobrar</Badge>
              </div>
            )}

            {stockAlerts.out.length > 0 && (
              <div
                onClick={() => onNavigateApp('inventory', 'products')}
                className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs flex items-center justify-between cursor-pointer hover:bg-rose-100/70 transition"
              >
                <div className="min-w-0 pr-2">
                  <span className="font-bold text-rose-800 block">
                    {stockAlerts.out.length} Producto(s) Agotado(s)
                  </span>
                  <span className="text-[11px] text-rose-600 truncate block">
                    {stockAlerts.out.map((p) => p.name).slice(0, 2).join(', ')}
                  </span>
                </div>
                <Badge variant="danger" size="xs">Stock 0</Badge>
              </div>
            )}

            {stockAlerts.low.length > 0 && (
              <div
                onClick={() => onNavigateApp('inventory', 'products')}
                className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs flex items-center justify-between cursor-pointer hover:bg-amber-100/70 transition"
              >
                <div>
                  <span className="font-bold text-amber-800 block">
                    {stockAlerts.low.length} Producto(s) Stock Bajo
                  </span>
                  <span className="text-[11px] text-amber-600">5 o menos unidades disponibles</span>
                </div>
                <Badge variant="warning" size="xs">&le; 5 un.</Badge>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Pedidos Recientes + Accesos Rápidos */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-white border border-slate-200 rounded-2xl p-5 shadow-xs">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-sm font-bold text-slate-900">Ventas & Pedidos Recientes</h2>
              <p className="text-[11px] text-slate-500">Últimos pedidos y cotizaciones registrados</p>
            </div>
            <button
              onClick={() => onNavigateApp('sales', 'orders')}
              className="text-xs font-semibold text-blue-600 hover:text-blue-800 flex items-center space-x-1 cursor-pointer"
            >
              <span>Ver todos</span>
              <ArrowRight className="w-3 h-3" />
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-100 text-[10px] font-bold uppercase text-slate-400">
                  <th className="pb-2">Referencia</th>
                  <th className="pb-2">Cliente</th>
                  <th className="pb-2 text-right">Total (COP)</th>
                  <th className="pb-2 text-center">Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading ? (
                  <tr>
                    <td colSpan={4} className="py-6 text-center text-slate-400">Cargando actividad...</td>
                  </tr>
                ) : recentOrders.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-6 text-center text-slate-400">
                      No hay pedidos recientes registrados.
                    </td>
                  </tr>
                ) : (
                  recentOrders.map((o) => (
                    <tr
                      key={o.id}
                      onClick={() => onNavigateApp('sales', 'orders')}
                      className="hover:bg-slate-50 transition cursor-pointer"
                    >
                      <td className="py-2.5 font-bold text-blue-700 font-mono">{o.name}</td>
                      <td className="py-2.5 text-slate-700 font-medium truncate max-w-[180px]">
                        {o.partner?.name || 'Consumidor Final'}
                      </td>
                      <td className="py-2.5 text-right font-bold text-slate-900">
                        {formatCOP(o.amount_total)}
                      </td>
                      <td className="py-2.5 text-center">
                        {o.state === 'sale' ? (
                          <Badge variant="success" size="xs">Confirmado</Badge>
                        ) : (
                          <Badge variant="neutral" size="xs">Borrador</Badge>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Accesos Rápidos de Operación */}
        <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs space-y-3">
          <div className="flex items-center space-x-2 text-slate-900 font-bold text-sm">
            <Layers className="w-4 h-4 text-blue-600" />
            <span>Accesos Rápidos ERP</span>
          </div>

          {[
            {
              title: '1. Facturación Electrónica DIAN',
              desc: 'Facturas directas, Tirilla POS 80mm, PDF con QR, Notas Crédito y Excel Contador.',
              app: 'invoicing',
              sub: 'invoices',
              cls: 'hover:border-blue-300 hover:bg-blue-50/40',
            },
            {
              title: '2. Cartera Clientes (CxC)',
              desc: 'Saldos vencidos por cliente, días de mora y Estados de Cuenta en PDF.',
              app: 'invoicing',
              sub: 'receivables',
              cls: 'hover:border-rose-300 hover:bg-rose-50/40',
            },
            {
              title: '3. Compras & Proveedores (CxP)',
              desc: 'Ingresa facturas de proveedor para sumar stock al inventario y controlar pagos.',
              app: 'invoicing',
              sub: 'purchases',
              cls: 'hover:border-emerald-300 hover:bg-emerald-50/40',
            },
            {
              title: '4. Inventario & Remisiones',
              desc: 'Stock de tambores, baldes y filtros, IVA 0%/19% en 1 clic y remisiones.',
              app: 'inventory',
              sub: 'products',
              cls: 'hover:border-amber-300 hover:bg-amber-50/40',
            },
          ].map((item) => (
            <div
              key={item.title}
              onClick={() => onNavigateApp(item.app, item.sub)}
              className={`p-3 rounded-xl border border-slate-100 transition cursor-pointer ${item.cls}`}
            >
              <div className="flex items-center justify-between text-xs font-bold text-slate-800">
                <span>{item.title}</span>
                <ArrowRight className="w-3.5 h-3.5 text-slate-400" />
              </div>
              <p className="text-[11px] text-slate-500 mt-0.5">{item.desc}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
