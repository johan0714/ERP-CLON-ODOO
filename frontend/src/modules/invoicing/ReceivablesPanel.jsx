import React, { useState, useEffect } from 'react';
import api, { withAuthToken } from '../../api/client';
import { formatCOP } from '../../utils/format';
import useAutoSync from '../../hooks/useAutoSync';
import {
  FileText,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Phone,
  Mail,
  ExternalLink,
} from 'lucide-react';

export default function ReceivablesPanel({ onSelectInvoice }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [expandedId, setExpandedId] = useState(null);

  useEffect(() => {
    fetchReceivables(false);
  }, []);

  useAutoSync(() => fetchReceivables(true), { intervalMs: 12000 });

  const fetchReceivables = async (silent = false) => {
    try {
      if (!silent) setLoading(true);
      const res = await api.get('/invoicing/reports/receivables');
      setData(res.data);
    } catch (err) {
      console.error(err);
    } finally {
      if (!silent) setLoading(false);
    }
  };

  if (loading) {
    return <div className="py-12 text-center text-slate-400 text-sm">Calculando cartera por cliente...</div>;
  }

  const summary = data?.summary || {};
  const customers = data?.customers || [];

  return (
    <div className="space-y-4">
      {/* Banda resumen plana dividida por líneas de 1px */}
      <div className="erp-card overflow-hidden grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
        <div className="p-4">
          <span className="text-xs font-medium text-slate-500">Cartera total (CxC)</span>
          <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums" style={{ fontFamily: 'var(--font-display)' }}>
            {formatCOP(summary.total_receivable)}
          </div>
        </div>
        <div className="p-4">
          <span className="text-xs font-medium text-rose-700">Saldo vencido (mora)</span>
          <div className="text-2xl font-bold text-rose-700 mt-1 tabular-nums" style={{ fontFamily: 'var(--font-display)' }}>
            {formatCOP(summary.total_overdue)}
          </div>
          <span className="text-[11px] text-rose-600 font-medium tabular-nums">
            {summary.overdue_invoices_count || 0} {summary.overdue_invoices_count === 1 ? 'factura vencida' : 'facturas vencidas'}
          </span>
        </div>
        <div className="p-4">
          <span className="text-xs font-medium text-emerald-700">Saldo al día</span>
          <div className="text-2xl font-bold text-emerald-700 mt-1 tabular-nums" style={{ fontFamily: 'var(--font-display)' }}>
            {formatCOP(summary.total_current)}
          </div>
        </div>
        <div className="p-4">
          <span className="text-xs font-medium text-slate-500">Clientes con saldo</span>
          <div className="text-2xl font-bold text-blue-700 mt-1 tabular-nums" style={{ fontFamily: 'var(--font-display)' }}>
            {summary.customers_count || 0}
          </div>
          <span className="text-[11px] text-slate-500 tabular-nums">
            {summary.open_invoices_count || 0} {summary.open_invoices_count === 1 ? 'factura abierta' : 'facturas abiertas'}
          </span>
        </div>
      </div>

      {/* Lista de clientes con cartera */}
      {customers.length === 0 ? (
        <div className="erp-card p-10 text-center space-y-2">
          <CheckCircle2 className="w-9 h-9 text-emerald-600 mx-auto" />
          <div className="font-bold text-slate-900 text-sm">Cartera al día</div>
          <p className="text-xs text-slate-500">No hay facturas publicadas con saldo pendiente por cobrar.</p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {customers.map((c) => {
            const isOpen = expandedId === c.partner_id;
            return (
              <div key={c.partner_id} className="erp-card overflow-hidden">
                <div
                  onClick={() => setExpandedId(isOpen ? null : c.partner_id)}
                  className="p-4 flex flex-wrap items-center justify-between gap-3 hover:bg-slate-50 cursor-pointer transition"
                >
                  <div className="space-y-0.5 min-w-[200px]">
                    <div className="flex items-center space-x-2">
                      <span className="font-black text-slate-900 text-sm">{c.partner_name}</span>
                      {c.overdue_count > 0 ? (
                        <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-full text-[10px] font-black bg-rose-100 text-rose-700">
                          <AlertTriangle className="w-3 h-3" />
                          <span>Mora máx. {c.max_days_overdue}d</span>
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800">
                          Al día
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
                      {c.partner_vat && <span className="font-mono">NIT: {c.partner_vat}</span>}
                      {c.partner_phone && (
                        <span className="inline-flex items-center space-x-1">
                          <Phone className="w-3 h-3" />
                          <span>{c.partner_phone}</span>
                        </span>
                      )}
                      {c.partner_email && (
                        <span className="inline-flex items-center space-x-1">
                          <Mail className="w-3 h-3" />
                          <span>{c.partner_email}</span>
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-4">
                    <div className="text-right text-xs">
                      <div className="text-[10px] uppercase font-bold text-slate-400">Vencido</div>
                      <div className={`font-bold ${c.overdue_amount > 0 ? 'text-rose-600' : 'text-slate-400'}`}>
                        {formatCOP(c.overdue_amount)}
                      </div>
                    </div>
                    <div className="text-right text-xs">
                      <div className="text-[10px] uppercase font-bold text-slate-400">Total por Cobrar</div>
                      <div className="text-base font-black text-slate-900">{formatCOP(c.total_receivable)}</div>
                    </div>

                    <a
                      href={withAuthToken(`/invoicing/reports/receivables/${c.partner_id}/pdf`)}
                      target="_blank"
                      rel="noreferrer"
                      onClick={(e) => e.stopPropagation()}
                      className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-xl bg-blue-50 text-blue-800 border border-blue-200 hover:bg-blue-100 text-xs font-bold"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      <span>Estado de Cuenta PDF</span>
                    </a>

                    {isOpen ? (
                      <ChevronUp className="w-4 h-4 text-slate-400" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-slate-400" />
                    )}
                  </div>
                </div>

                {isOpen && (
                  <div className="border-t border-slate-200 bg-slate-50/70 p-3 overflow-x-auto">
                    <table className="w-full min-w-[600px] text-left text-xs">
                      <thead className="text-[10px] uppercase font-bold text-slate-500">
                        <tr>
                          <th className="py-1.5 px-2">Factura</th>
                          <th className="py-1.5 px-2">Expedición</th>
                          <th className="py-1.5 px-2">Vencimiento</th>
                          <th className="py-1.5 px-2">Mora</th>
                          <th className="py-1.5 px-2 text-right">Total</th>
                          <th className="py-1.5 px-2 text-right">Abonado</th>
                          <th className="py-1.5 px-2 text-right">Saldo</th>
                          <th className="py-1.5 px-2 text-center">Acción</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200/70">
                        {c.invoices.map((inv) => (
                          <tr key={inv.id} className="hover:bg-white">
                            <td className="py-2 px-2 font-mono font-bold text-blue-700">{inv.dian_number}</td>
                            <td className="py-2 px-2 text-slate-600">{inv.invoice_date}</td>
                            <td className="py-2 px-2 text-slate-600">{inv.invoice_date_due}</td>
                            <td className="py-2 px-2">
                              {inv.days_overdue > 0 ? (
                                <span className="font-bold text-rose-600">Vencida ({inv.days_overdue}d)</span>
                              ) : (
                                <span className="font-semibold text-emerald-700">Al día</span>
                              )}
                            </td>
                            <td className="py-2 px-2 text-right">{formatCOP(inv.amount_total)}</td>
                            <td className="py-2 px-2 text-right text-emerald-700 font-semibold">{formatCOP(inv.amount_paid)}</td>
                            <td className="py-2 px-2 text-right font-black text-rose-600">{formatCOP(inv.amount_residual)}</td>
                            <td className="py-2 px-2 text-center">
                              <button
                                type="button"
                                onClick={() => onSelectInvoice && onSelectInvoice(inv.id)}
                                className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[11px] cursor-pointer"
                              >
                                <span>Cobrar</span>
                                <ExternalLink className="w-3 h-3" />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
