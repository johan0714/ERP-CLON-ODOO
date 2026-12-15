import React, { useState, useEffect } from 'react';
import api from '../../api/client';
import { formatCOP } from '../../utils/format';
import { COMMERCIAL_PRESENTATIONS } from '../inventory/InventoryView';
import { X, Plus, Trash2, PackagePlus, Save, CheckCircle2 } from 'lucide-react';

export default function PurchaseCreateModal({ open, onClose, onCreated }) {
  const [partners, setPartners] = useState([]);
  const [products, setProducts] = useState([]);
  const [submitting, setSubmitting] = useState(false);

  const todayStr = new Date().toISOString().split('T')[0];

  const [form, setForm] = useState({
    partner_id: '',
    invoice_origin: '',
    invoice_date: todayStr,
    invoice_date_due: todayStr,
    payment_form: '2',
    payment_means_code: '42',
    update_product_cost: true,
    narration: '',
  });

  const [lines, setLines] = useState([
    { product_id: '', name: '', uom_name: 'Balde (5 Gal)', quantity: 1, price_unit: 0, tax_percent: 0 },
  ]);

  useEffect(() => {
    if (!open) return;
    Promise.all([api.get('/contacts/'), api.get('/inventory/products')])
      .then(([pRes, prRes]) => {
        const list = pRes.data || [];
        // Mostrar primero los proveedores registrados
        const sorted = [...list].sort((a, b) => Number(b.is_supplier) - Number(a.is_supplier));
        setPartners(sorted);
        setProducts(prRes.data || []);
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
              price_unit: prod ? prod.standard_price || 0 : l.price_unit,
              tax_percent: prod ? Number(prod.default_tax_percent ?? 0) : 0,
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
      { product_id: '', name: '', uom_name: 'Unidad', quantity: 1, price_unit: 0, tax_percent: 0 },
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

  const handleSubmit = async (postAndReceive = true) => {
    if (!form.partner_id) {
      alert('Selecciona un proveedor.');
      return;
    }
    const validLines = lines.filter((l) => l.name.trim() && Number(l.quantity) > 0);
    if (validLines.length === 0) {
      alert('Agrega al menos un producto comprado.');
      return;
    }

    try {
      setSubmitting(true);
      const res = await api.post('/invoicing/', {
        partner_id: parseInt(form.partner_id, 10),
        move_type: 'in_invoice',
        invoice_origin: form.invoice_origin.trim() || null,
        invoice_date: form.invoice_date,
        invoice_date_due: form.invoice_date_due || form.invoice_date,
        payment_form: form.payment_form,
        payment_means_code: form.payment_means_code,
        narration: form.narration || null,
        auto_post: postAndReceive,
        update_product_cost: form.update_product_cost,
        lines: validLines.map((l) => ({
          product_id: l.product_id ? parseInt(l.product_id, 10) : null,
          name: l.name.trim(),
          uom_name: l.uom_name || 'Unidad',
          quantity: Number(l.quantity),
          price_unit: Number(l.price_unit),
          tax_percent: Number(l.tax_percent),
        })),
      });
      if (onCreated) onCreated(res.data.id);
      onClose();
    } catch (err) {
      alert('Error registrando compra: ' + (err.response?.data?.detail || err.message));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
      <div className="bg-white rounded-3xl max-w-4xl w-full shadow-2xl border border-slate-200 max-h-[92vh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-slate-50">
          <div className="flex items-center space-x-2.5">
            <div className="w-9 h-9 rounded-xl bg-emerald-700 text-white flex items-center justify-center">
              <PackagePlus className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-black text-slate-900 text-base">Nueva Compra a Proveedor (Entrada de Inventario)</h3>
              <p className="text-xs text-slate-500">Suma stock automáticamente en Inventario, crea Remisión REM/IN y controla Cuentas por Pagar</p>
            </div>
          </div>
          <button onClick={onClose} className="p-1.5 text-slate-400 hover:text-slate-700 rounded-xl cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-slate-50 p-4 rounded-2xl border border-slate-200/80">
            <div className="sm:col-span-2">
              <label className="block font-bold text-slate-700 mb-1">Proveedor *</label>
              <select
                value={form.partner_id}
                onChange={(e) => setForm({ ...form, partner_id: e.target.value })}
                className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl font-semibold"
              >
                <option value="">-- Seleccionar proveedor --</option>
                {partners.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.is_supplier ? '[Proveedor] ' : ''}{p.name} {p.vat ? `(${p.vat})` : ''}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">N° Factura del Proveedor</label>
              <input
                type="text"
                value={form.invoice_origin}
                onChange={(e) => setForm({ ...form, invoice_origin: e.target.value })}
                placeholder="Ej. FE-98452"
                className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl font-mono font-bold"
              />
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">Fecha Compra</label>
              <input
                type="date"
                value={form.invoice_date}
                onChange={(e) => setForm({ ...form, invoice_date: e.target.value })}
                className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl font-mono"
              />
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">Fecha Vencimiento Pago</label>
              <input
                type="date"
                value={form.invoice_date_due}
                onChange={(e) => setForm({ ...form, invoice_date_due: e.target.value })}
                className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl font-mono"
              />
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">Condición de Pago</label>
              <select
                value={form.payment_form}
                onChange={(e) => setForm({ ...form, payment_form: e.target.value })}
                className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl font-semibold"
              >
                <option value="2">Crédito (Cuenta por Pagar)</option>
                <option value="1">Contado</option>
              </select>
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-black uppercase text-slate-500 tracking-wider text-[11px]">
                Productos Comprados (se sumarán al stock al publicar)
              </span>
              <button
                type="button"
                onClick={addLine}
                className="inline-flex items-center space-x-1 px-3 py-1.5 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100 font-bold cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Agregar Línea</span>
              </button>
            </div>

            <div className="border border-slate-200 rounded-2xl overflow-x-auto">
              <table className="w-full min-w-[700px] text-left">
                <thead className="bg-slate-100 text-slate-600 uppercase text-[10px] font-bold">
                  <tr>
                    <th className="py-2 px-2.5 w-52">Producto Inventario</th>
                    <th className="py-2 px-2 w-36">Presentación</th>
                    <th className="py-2 px-2 w-20 text-right">Cant.</th>
                    <th className="py-2 px-2 w-28 text-right">Costo Unit.</th>
                    <th className="py-2 px-2 w-24 text-center">IVA</th>
                    <th className="py-2 px-2 w-28 text-right">Total</th>
                    <th className="py-2 px-2 w-10"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {lines.map((line, idx) => {
                    const lineTot = Number(line.quantity || 0) * Number(line.price_unit || 0) * (1 + Number(line.tax_percent || 0) / 100);
                    return (
                      <tr key={idx} className="align-top">
                        <td className="p-2 space-y-1">
                          <select
                            value={line.product_id}
                            onChange={(e) => handleProductChange(idx, e.target.value)}
                            className="w-full px-2 py-1.5 bg-slate-50 border border-slate-200 rounded-lg font-semibold text-xs"
                          >
                            <option value="">-- Seleccionar producto --</option>
                            {products.map((pr) => (
                              <option key={pr.id} value={pr.id}>
                                {pr.default_code ? `[${pr.default_code}] ` : ''}{pr.name} (Stock: {pr.qty_available})
                              </option>
                            ))}
                          </select>
                          <input
                            type="text"
                            value={line.name}
                            onChange={(e) => updateLine(idx, 'name', e.target.value)}
                            placeholder="Descripción de compra..."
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

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start">
            <div className="space-y-3">
              <label className="flex items-center space-x-2 p-3 rounded-xl bg-emerald-50 border border-emerald-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.update_product_cost}
                  onChange={(e) => setForm({ ...form, update_product_cost: e.target.checked })}
                  className="rounded border-emerald-400 text-emerald-600"
                />
                <span className="font-bold text-emerald-900 text-[11px]">
                  Actualizar automáticamente el costo de adquisición en Inventario con estos precios
                </span>
              </label>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Observaciones</label>
                <textarea
                  rows={2}
                  value={form.narration}
                  onChange={(e) => setForm({ ...form, narration: e.target.value })}
                  placeholder="Ej. Pedido recibido completo en bodega Bucaramanga..."
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white"
                />
              </div>
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-1.5">
              <div className="flex justify-between text-slate-600">
                <span>Subtotal Compra:</span>
                <span className="font-bold">{formatCOP(subtotal)}</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>IVA Compra:</span>
                <span className="font-bold">{formatCOP(totalTax)}</span>
              </div>
              <div className="flex justify-between text-base font-black text-slate-900 pt-2 border-t border-slate-200">
                <span>TOTAL COMPRA:</span>
                <span className="text-emerald-700">{formatCOP(grandTotal)}</span>
              </div>
            </div>
          </div>
        </div>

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
            className="flex items-center space-x-1.5 px-4 py-2 rounded-xl border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 font-bold text-xs cursor-pointer disabled:opacity-50"
          >
            <Save className="w-4 h-4" />
            <span>Guardar Borrador</span>
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={() => handleSubmit(true)}
            className="flex items-center space-x-1.5 px-5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs shadow-sm cursor-pointer disabled:opacity-50"
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>{submitting ? 'Procesando...' : 'Publicar y Sumar Stock'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
