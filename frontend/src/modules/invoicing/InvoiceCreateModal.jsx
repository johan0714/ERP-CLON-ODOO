import React, { useState, useEffect } from 'react';
import api from '../../api/client';
import { formatCOP } from '../../utils/format';
import { COMMERCIAL_PRESENTATIONS } from '../inventory/InventoryView';
import { X, Plus, Trash2, Receipt, Send, Save } from 'lucide-react';

export default function InvoiceCreateModal({ open, onClose, onCreated }) {
  const [partners, setPartners] = useState([]);
  const [products, setProducts] = useState([]);
  const [globalDefaultTax, setGlobalDefaultTax] = useState(0);
  const [submitting, setSubmitting] = useState(false);

  const todayStr = new Date().toISOString().split('T')[0];

  const [form, setForm] = useState({
    partner_id: '',
    invoice_date: todayStr,
    invoice_date_due: todayStr,
    payment_form: '1',
    payment_means_code: '42',
    narration: '',
  });

  const [lines, setLines] = useState([
    { product_id: '', name: '', uom_name: 'Unidad', quantity: 1, price_unit: 0, tax_percent: 0 },
  ]);

  useEffect(() => {
    if (!open) return;
    Promise.all([
      api.get('/contacts/'),
      api.get('/inventory/products'),
      api.get('/invoicing/dian/config'),
    ])
      .then(([pRes, prRes, cfgRes]) => {
        setPartners(pRes.data || []);
        setProducts(prRes.data || []);
        const defTax =
          cfgRes.data?.default_tax_percent !== undefined && cfgRes.data?.default_tax_percent !== null
            ? Number(cfgRes.data.default_tax_percent)
            : 0;
        setGlobalDefaultTax(defTax);
        setLines((prev) =>
          prev.length === 1 && !prev[0].product_id && !prev[0].name
            ? [{ ...prev[0], tax_percent: defTax }]
            : prev
        );
      })
      .catch(console.error);
  }, [open]);

  if (!open) return null;

  const handleProductChange = (idx, prodId) => {
    const prod = products.find((p) => String(p.id) === String(prodId));
    setLines((prev) =>
      prev.map((l, i) =>
        i === idx
          ? {
              ...l,
              product_id: prod ? prod.id : '',
              name: prod ? prod.name : l.name,
              uom_name: prod?.uom_name || 'Unidad',
              price_unit: prod ? prod.list_price : l.price_unit,
              tax_percent: prod
                ? Number(prod.default_tax_percent !== undefined && prod.default_tax_percent !== null ? prod.default_tax_percent : globalDefaultTax)
                : globalDefaultTax,
            }
          : l
      )
    );
  };

  const updateLine = (idx, field, value) => {
    setLines((prev) => prev.map((l, i) => (i === idx ? { ...l, [field]: value } : l)));
  };

  const addLine = () => {
    setLines((prev) => [
      ...prev,
      { product_id: '', name: '', uom_name: 'Unidad', quantity: 1, price_unit: 0, tax_percent: globalDefaultTax },
    ]);
  };

  const removeLine = (idx) => {
    if (lines.length === 1) return;
    setLines((prev) => prev.filter((_, i) => i !== idx));
  };

  const subtotal = lines.reduce((acc, l) => acc + Number(l.quantity || 0) * Number(l.price_unit || 0), 0);
  const totalTax = lines.reduce(
    (acc, l) => acc + Number(l.quantity || 0) * Number(l.price_unit || 0) * (Number(l.tax_percent || 0) / 100),
    0
  );
  const grandTotal = subtotal + totalTax;

  const handleSubmit = async (emitImmediately = false) => {
    if (!form.partner_id) {
      alert('Selecciona un cliente para la factura.');
      return;
    }
    const validLines = lines.filter((l) => l.name.trim() && Number(l.quantity) > 0);
    if (validLines.length === 0) {
      alert('Agrega al menos un producto o concepto válido.');
      return;
    }

    try {
      setSubmitting(true);
      const payload = {
        partner_id: parseInt(form.partner_id, 10),
        move_type: 'out_invoice',
        invoice_date: form.invoice_date,
        invoice_date_due: form.invoice_date_due || form.invoice_date,
        payment_form: form.payment_form,
        payment_means_code: form.payment_means_code,
        narration: form.narration || null,
        auto_post: emitImmediately,
        lines: validLines.map((l) => ({
          product_id: l.product_id ? parseInt(l.product_id, 10) : null,
          name: l.name.trim(),
          uom_name: l.uom_name || 'Unidad',
          quantity: Number(l.quantity),
          price_unit: Number(l.price_unit),
          tax_percent: Number(l.tax_percent),
        })),
      };

      const createdRes = await api.post('/invoicing/', payload);
      const createdId = createdRes.data.id;

      if (emitImmediately) {
        await api.post(`/invoicing/${createdId}/emit-dian`);
      }

      if (onCreated) onCreated(createdId);
      onClose();
    } catch (err) {
      alert('Error creando factura: ' + (err.response?.data?.detail || err.message));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
      <div className="bg-white rounded-3xl max-w-4xl w-full shadow-2xl border border-slate-200 max-h-[92vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-slate-50">
          <div className="flex items-center space-x-2.5">
            <div className="w-9 h-9 rounded-xl bg-blue-700 text-white flex items-center justify-center">
              <Receipt className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-black text-slate-900 text-base">Nueva Factura Electrónica de Venta</h3>
              <p className="text-xs text-slate-500">Emisión directa estilo Siigo · Con cálculo de IVA y transmisión DIAN</p>
            </div>
          </div>
          <button onClick={onClose} className="p-1.5 text-slate-400 hover:text-slate-700 rounded-xl hover:bg-slate-200/70 cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5 text-xs">
          {/* Cabecera */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-slate-50 p-4 rounded-2xl border border-slate-200/80">
            <div className="sm:col-span-2">
              <label className="block font-bold text-slate-700 mb-1">Cliente / Adquiriente *</label>
              <select
                value={form.partner_id}
                onChange={(e) => setForm({ ...form, partner_id: e.target.value })}
                className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl font-semibold text-slate-800"
              >
                <option value="">-- Seleccionar cliente --</option>
                {partners.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} {p.vat ? `(${p.vat})` : ''}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">Forma de Pago DIAN</label>
              <select
                value={form.payment_form}
                onChange={(e) => setForm({ ...form, payment_form: e.target.value })}
                className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl font-semibold"
              >
                <option value="1">1 - Contado</option>
                <option value="2">2 - Crédito</option>
              </select>
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">Fecha Expedición</label>
              <input
                type="date"
                value={form.invoice_date}
                onChange={(e) => setForm({ ...form, invoice_date: e.target.value })}
                className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl font-mono"
              />
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">Fecha Vencimiento</label>
              <input
                type="date"
                value={form.invoice_date_due}
                onChange={(e) => setForm({ ...form, invoice_date_due: e.target.value })}
                className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl font-mono"
              />
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">Medio de Pago DIAN</label>
              <select
                value={form.payment_means_code}
                onChange={(e) => setForm({ ...form, payment_means_code: e.target.value })}
                className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl font-semibold"
              >
                <option value="42">42 - Consignación / Transferencia</option>
                <option value="10">10 - Efectivo</option>
                <option value="48">48 - Tarjeta Crédito</option>
                <option value="49">49 - Tarjeta Débito</option>
                <option value="ZZZ">ZZZ - Acuerdo Mutuo</option>
              </select>
            </div>
          </div>

          {/* Líneas de productos */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-black uppercase text-slate-500 tracking-wider text-[11px]">
                Detalle de Productos / Servicios
              </span>
              <button
                type="button"
                onClick={addLine}
                className="inline-flex items-center space-x-1 px-3 py-1.5 rounded-lg bg-blue-50 text-blue-700 border border-blue-200 hover:bg-blue-100 font-bold cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Agregar Línea</span>
              </button>
            </div>

            <div className="border border-slate-200 rounded-2xl overflow-x-auto">
              <table className="w-full min-w-[700px] text-left">
                <thead className="bg-slate-100 text-slate-600 uppercase text-[10px] font-bold">
                  <tr>
                    <th className="py-2 px-2.5 w-52">Producto / Descripción</th>
                    <th className="py-2 px-2 w-36">Presentación</th>
                    <th className="py-2 px-2 w-20 text-right">Cant.</th>
                    <th className="py-2 px-2 w-28 text-right">Vlr. Unitario</th>
                    <th className="py-2 px-2 w-24 text-center">IVA</th>
                    <th className="py-2 px-2 w-28 text-right">Total</th>
                    <th className="py-2 px-2 w-10"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {lines.map((line, idx) => {
                    const lineSub = Number(line.quantity || 0) * Number(line.price_unit || 0);
                    const lineTot = lineSub * (1 + Number(line.tax_percent || 0) / 100);
                    return (
                      <tr key={idx} className="align-top">
                        <td className="p-2 space-y-1">
                          <select
                            value={line.product_id}
                            onChange={(e) => handleProductChange(idx, e.target.value)}
                            className="w-full px-2 py-1.5 bg-slate-50 border border-slate-200 rounded-lg font-semibold text-xs"
                          >
                            <option value="">-- Producto catálogo o libre --</option>
                            {products.map((pr) => (
                              <option key={pr.id} value={pr.id}>
                                {pr.default_code ? `[${pr.default_code}] ` : ''}{pr.name}{' '}
                                ({Number(pr.default_tax_percent ?? 0) === 0 ? 'Sin IVA' : `IVA ${pr.default_tax_percent}%`})
                              </option>
                            ))}
                          </select>
                          <input
                            type="text"
                            value={line.name}
                            onChange={(e) => updateLine(idx, 'name', e.target.value)}
                            placeholder="Descripción en la factura..."
                            className="w-full px-2 py-1 border border-slate-200 rounded-lg text-[11px]"
                          />
                        </td>
                        <td className="p-2">
                          <select
                            value={line.uom_name}
                            onChange={(e) => updateLine(idx, 'uom_name', e.target.value)}
                            className="w-full px-2 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-[11px] font-semibold"
                          >
                            {COMMERCIAL_PRESENTATIONS.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="p-2">
                          <input
                            type="number"
                            min="0.01"
                            step="any"
                            value={line.quantity}
                            onChange={(e) => updateLine(idx, 'quantity', e.target.value)}
                            className="w-full px-2 py-1.5 border border-slate-200 rounded-lg text-right font-bold"
                          />
                        </td>
                        <td className="p-2">
                          <input
                            type="number"
                            min="0"
                            step="any"
                            value={line.price_unit}
                            onChange={(e) => updateLine(idx, 'price_unit', e.target.value)}
                            className="w-full px-2 py-1.5 border border-slate-200 rounded-lg text-right font-mono font-bold"
                          />
                        </td>
                        <td className="p-2">
                          <select
                            value={line.tax_percent}
                            onChange={(e) => updateLine(idx, 'tax_percent', parseFloat(e.target.value))}
                            className="w-full px-2 py-1.5 bg-slate-50 border border-slate-200 rounded-lg font-bold text-center"
                          >
                            <option value={0}>0% Sin IVA</option>
                            <option value={19}>19% IVA</option>
                            <option value={5}>5% IVA</option>
                          </select>
                        </td>
                        <td className="p-2 text-right font-black text-slate-900 pt-3">
                          {formatCOP(lineTot)}
                        </td>
                        <td className="p-2 text-center pt-2.5">
                          <button
                            type="button"
                            onClick={() => removeLine(idx)}
                            disabled={lines.length === 1}
                            className="p-1 text-slate-400 hover:text-rose-600 disabled:opacity-30 cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Observaciones y Totales */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start">
            <div>
              <label className="block font-bold text-slate-700 mb-1">Observaciones / Notas de Factura</label>
              <textarea
                rows={3}
                value={form.narration}
                onChange={(e) => setForm({ ...form, narration: e.target.value })}
                placeholder="Ej. Entrega en planta El Centro · Consignar en cuenta ahorros Bancolombia..."
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white"
              />
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-1.5">
              <div className="flex justify-between text-slate-600">
                <span>Subtotal (Base Imponible):</span>
                <span className="font-bold">{formatCOP(subtotal)}</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>IVA Total:</span>
                <span className="font-bold">{formatCOP(totalTax)}</span>
              </div>
              <div className="flex justify-between text-base font-black text-slate-900 pt-2 border-t border-slate-200">
                <span>TOTAL FACTURA:</span>
                <span className="text-blue-700">{formatCOP(grandTotal)}</span>
              </div>
            </div>
          </div>
        </div>

        {/* Footer Actions estilo Siigo */}
        <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl border border-slate-300 text-slate-600 hover:bg-white font-bold text-xs cursor-pointer"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={() => handleSubmit(false)}
            className="flex items-center space-x-1.5 px-4 py-2 rounded-xl border border-blue-300 bg-blue-50 text-blue-800 hover:bg-blue-100 font-bold text-xs cursor-pointer disabled:opacity-50"
          >
            <Save className="w-4 h-4" />
            <span>Guardar Borrador</span>
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={() => handleSubmit(true)}
            className="flex items-center space-x-1.5 px-5 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white font-bold text-xs shadow-sm cursor-pointer disabled:opacity-50"
          >
            <Send className="w-4 h-4" />
            <span>{submitting ? 'Procesando...' : 'Guardar y Emitir a la DIAN'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
