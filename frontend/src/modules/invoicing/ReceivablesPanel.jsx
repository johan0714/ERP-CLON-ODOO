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
      {/* KPIs Cartera CxC */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs">
          <span className="text-[11px] font-bold uppercase text-slate-400">Cartera Total (CxC)</span>
          <div className="text-xl font-black text-slate-900 mt-1">{formatCOP(summary.total_receivable)}</div>
        </div>
        <div className="bg-white rounded-2xl border border-rose-200 p-4 shadow-2xs">
          <span className="text-[11px] font-bold uppercase text-rose-500">Saldo Vencido (Mora)</span>
          <div className="text-xl font-black text-rose-600 mt-1">{formatCOP(summary.total_overdue)}</div>
          <span className="text-[11px] text-rose-500 font-semibold">{summary.overdue_invoices_count || 0} factura(s) vencida(s)</span>
        </div>
        <div className="bg-white rounded-2xl border border-emerald-200 p-4 shadow-2xs">
          <span className="text-[11px] font-bold uppercase text-emerald-600">Saldo al Día</span>
          <div className="text-xl font-black text-emerald-700 mt-1">{formatCOP(summary.total_current)}</div>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs">
          <span className="text-[11px] font-bold uppercase text-slate-400">Clientes con Saldo</span>
          <div className="text-xl font-black text-blue-700 mt-1">{summary.customers_count || 0}</div>
          <span className="text-[11px] text-slate-400">{summary.open_invoices_count || 0} facturas abiertas</span>
        </div>
      </div>

      {/* Lista de Clientes con Cartera */}
      {customers.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center space-y-2">
          <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto" />
          <div className="font-bold text-slate-800">¡Cartera al día!</div>
          <p className="text-xs text-slate-500">No hay facturas publicadas con saldo pendiente por cobrar.</p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {customers.map((c) => {
            const isOpen = expandedId === c.partner_id;
            return (
              <div key={c.partner_id} className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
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
