import React, { useState, useEffect } from 'react';
import api from '../../api/client';
import { formatCOP } from '../../utils/format';
import { X, FileMinus2, FilePlus2, Send } from 'lucide-react';

const NC_CONCEPTS = [
  { code: '2', label: '2 - Anulación de factura electrónica' },
  { code: '1', label: '1 - Devolución parcial de bienes / no aceptación' },
  { code: '3', label: '3 - Rebaja o descuento parcial o total' },
  { code: '4', label: '4 - Ajuste de precio' },
  { code: '5', label: '5 - Otros' },
];

const ND_CONCEPTS = [
  { code: '1', label: '1 - Intereses de mora' },
  { code: '2', label: '2 - Gastos por cobrar' },
  { code: '3', label: '3 - Cambio del valor' },
  { code: '4', label: '4 - Otros' },
];

export default function CreditDebitNoteModal({ open, onClose, originInvoice, onCreated }) {
  const [noteType, setNoteType] = useState('out_refund');
  const [discrepancyCode, setDiscrepancyCode] = useState('2');
  const [reason, setReason] = useState('Anulación de factura electrónica');
  const [emitNow, setEmitNow] = useState(true);
  const [lines, setLines] = useState([]);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open || !originInvoice) return;
    setNoteType('out_refund');
    setDiscrepancyCode('2');
    setReason('Anulación de factura electrónica');
    setEmitNow(true);
    setLines(
      (originInvoice.invoice_lines || []).map((l) => ({
        product_id: l.product_id,
        name: l.name,
        uom_name: l.uom_name || 'Unidad',
        quantity: l.quantity,
        price_unit: l.price_unit,
        tax_percent: l.tax_percent ?? 19,
      }))
    );
  }, [open, originInvoice]);

  if (!open || !originInvoice) return null;

  const handleTypeChange = (t) => {
    setNoteType(t);
    if (t === 'out_refund') {
      setDiscrepancyCode('2');
      setReason('Anulación de factura electrónica');
      setLines(
        (originInvoice.invoice_lines || []).map((l) => ({
          product_id: l.product_id,
          name: l.name,
          uom_name: l.uom_name || 'Unidad',
          quantity: l.quantity,
          price_unit: l.price_unit,
          tax_percent: l.tax_percent ?? 19,
        }))
      );
    } else {
      setDiscrepancyCode('1');
      setReason('Cobro de intereses / ajuste adicional a factura');
      setLines([
        {
          product_id: null,
          name: 'Ajuste adicional / Intereses sobre factura ' + (originInvoice.dian_stamp?.dian_number || originInvoice.name),
          uom_name: 'Servicio',
          quantity: 1,
          price_unit: 50000,
          tax_percent: 19,
        },
      ]);
    }
  };

  const updateLine = (idx, field, val) => {
    setLines((prev) => prev.map((l, i) => (i === idx ? { ...l, [field]: val } : l)));
  };

  const total = lines.reduce(
    (acc, l) => acc + Number(l.quantity || 0) * Number(l.price_unit || 0) * (1 + Number(l.tax_percent || 0) / 100),
    0
  );

  const handleSubmit = async (e) => {
    e.preventDefault();
    try {
      setSubmitting(true);
      const res = await api.post(`/invoicing/${originInvoice.id}/credit-debit-note`, {
        note_type: noteType,
        discrepancy_code: discrepancyCode,
        discrepancy_reason: reason,
        auto_post: true,
        lines: lines.map((l) => ({
          product_id: l.product_id || null,
          name: l.name,
          uom_name: l.uom_name || 'Unidad',
          quantity: Number(l.quantity),
          price_unit: Number(l.price_unit),
          tax_percent: Number(l.tax_percent),
        })),
      });

      const createdId = res.data.id;
      if (emitNow) {
        await api.post(`/invoicing/${createdId}/emit-dian`);
      }

      if (onCreated) onCreated(createdId);
      onClose();
    } catch (err) {
      alert('Error generando nota electrónica: ' + (err.response?.data?.detail || err.message));
    } finally {
      setSubmitting(false);
    }
  };

  const concepts = noteType === 'out_refund' ? NC_CONCEPTS : ND_CONCEPTS;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
      <div className="bg-white rounded-3xl max-w-2xl w-full shadow-2xl border border-slate-200 max-h-[92vh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 bg-slate-50 border-b border-slate-200">
          <div>
            <h3 className="font-black text-slate-900 text-base">
              Emitir Nota Crédito / Nota Débito Electrónica
            </h3>
            <p className="text-xs text-slate-500">
              Referencia a factura: <b>{originInvoice.dian_stamp?.dian_number || originInvoice.name}</b> · {originInvoice.partner?.name}
            </p>
          </div>
          <button onClick={onClose} className="p-1.5 text-slate-400 hover:text-slate-700 rounded-xl cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-4 text-xs">
          {/* Tipo de Nota */}
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => handleTypeChange('out_refund')}
              className={`p-3 rounded-2xl border text-left transition cursor-pointer flex items-start space-x-2.5 ${
                noteType === 'out_refund'
                  ? 'border-rose-500 bg-rose-50 text-rose-900 ring-2 ring-rose-500/20'
                  : 'border-slate-200 hover:bg-slate-50 text-slate-600'
              }`}
            >
              <FileMinus2 className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
              <div>
                <div className="font-black">Nota Crédito (Cód. 91)</div>
                <div className="text-[11px] opacity-80">Anula total o parcialmente la factura o aplica descuentos.</div>
              </div>
            </button>
            <button
              type="button"
              onClick={() => handleTypeChange('out_debit')}
              className={`p-3 rounded-2xl border text-left transition cursor-pointer flex items-start space-x-2.5 ${
                noteType === 'out_debit'
                  ? 'border-amber-500 bg-amber-50 text-amber-900 ring-2 ring-amber-500/20'
                  : 'border-slate-200 hover:bg-slate-50 text-slate-600'
              }`}
            >
              <FilePlus2 className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <div className="font-black">Nota Débito (Cód. 92)</div>
                <div className="text-[11px] opacity-80">Incrementa el valor cobrado (intereses, fletes o ajustes).</div>
              </div>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-bold text-slate-700 mb-1">Concepto Oficial DIAN</label>
              <select
                value={discrepancyCode}
                onChange={(e) => {
                  const found = concepts.find((c) => c.code === e.target.value);
                  setDiscrepancyCode(e.target.value);
                  if (found) setReason(found.label.replace(/^\d+\s-\s/, ''));
                }}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-semibold"
              >
                {concepts.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Descripción / Motivo</label>
              <input
                type="text"
                required
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl"
              />
            </div>
          </div>

          {/* Líneas de la Nota */}
          <div className="border border-slate-200 rounded-2xl overflow-x-auto">
            <table className="w-full min-w-[480px] text-left">
              <thead className="bg-slate-100 text-slate-600 uppercase text-[10px] font-bold">
                <tr>
                  <th className="py-2 px-3">Concepto</th>
                  <th className="py-2 px-2 w-20 text-right">Cant.</th>
                  <th className="py-2 px-2 w-28 text-right">Vlr. Unitario</th>
                  <th className="py-2 px-2 w-20 text-center">IVA %</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {lines.map((l, idx) => (
                  <tr key={idx}>
                    <td className="p-2">
                      <input
                        type="text"
                        value={l.name}
                        onChange={(e) => updateLine(idx, 'name', e.target.value)}
                        className="w-full px-2 py-1 border border-slate-200 rounded-lg"
                      />
                    </td>
                    <td className="p-2">
                      <input
                        type="number"
                        min="0.01"
                        step="any"
                        value={l.quantity}
                        onChange={(e) => updateLine(idx, 'quantity', e.target.value)}
                        className="w-full px-2 py-1 border border-slate-200 rounded-lg text-right font-bold"
                      />
                    </td>
                    <td className="p-2">
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={l.price_unit}
                        onChange={(e) => updateLine(idx, 'price_unit', e.target.value)}
                        className="w-full px-2 py-1 border border-slate-200 rounded-lg text-right font-mono font-bold"
                      />
                    </td>
                    <td className="p-2">
                      <select
                        value={l.tax_percent}
                        onChange={(e) => updateLine(idx, 'tax_percent', parseFloat(e.target.value))}
                        className="w-full px-2 py-1 border border-slate-200 rounded-lg text-center font-bold"
                      >
                        <option value={19}>19%</option>
                        <option value={5}>5%</option>
                        <option value={0}>0%</option>
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex items-center justify-between bg-slate-50 p-3.5 rounded-2xl border border-slate-200">
            <label className="flex items-center space-x-2 cursor-pointer">
              <input
                type="checkbox"
                checked={emitNow}
                onChange={(e) => setEmitNow(e.target.checked)}
                className="rounded border-slate-300 text-blue-600"
              />
              <span className="font-bold text-slate-700">Firmar y emitir CUDE a la DIAN inmediatamente</span>
            </label>
            <div className="text-right">
              <div className="text-[10px] uppercase font-bold text-slate-400">Valor Nota</div>
              <div className="text-base font-black text-slate-900">{formatCOP(total)}</div>
            </div>
          </div>

          <div className="flex justify-end space-x-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-slate-300 text-slate-600 hover:bg-slate-50 font-bold cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={submitting}
              className={`flex items-center space-x-1.5 px-5 py-2 rounded-xl text-white font-bold shadow-sm cursor-pointer disabled:opacity-50 ${
                noteType === 'out_refund' ? 'bg-rose-600 hover:bg-rose-700' : 'bg-amber-600 hover:bg-amber-700'
              }`}
            >
              <Send className="w-4 h-4" />
              <span>
                {submitting
                  ? 'Procesando...'
                  : noteType === 'out_refund'
                  ? 'Generar Nota Crédito'
                  : 'Generar Nota Débito'}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
