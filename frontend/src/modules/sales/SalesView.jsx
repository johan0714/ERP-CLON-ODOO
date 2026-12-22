import React, { useState, useEffect, useMemo } from 'react';
import api, { withAuthToken, getCached } from '../../api/client';
import ControlPanel from '../../components/ControlPanel';
import { formatCOP } from '../../utils/format';
import { getPresentationBadge, COMMERCIAL_PRESENTATIONS } from '../inventory/InventoryView';
import useAutoSync from '../../hooks/useAutoSync';
import DateFilterBar, {
  DEFAULT_DATE_FILTER,
  matchesDateFilter,
  getDateFilterLabel,
} from '../../components/DateFilterBar';
import ProductSearchSelect from '../../components/ProductSearchSelect';
import {
  FileText,
  Truck,
  Receipt,
  Plus,
  Trash2,
  ArrowLeft,
  CheckCircle,
  ExternalLink,
  ChevronRight
} from 'lucide-react';

export default function SalesView({
  subView = 'orders',
  onOpenDelivery,
  onOpenInvoice,
  onSwitchToOrders,
  onHome,
}) {
  const isQuotationsView = subView === 'quotations';
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [dateFilter, setDateFilter] = useState(DEFAULT_DATE_FILTER);
  const [viewMode, setViewMode] = useState('list');
  const [partners, setPartners] = useState([]);
  const [products, setProducts] = useState([]);

  // Active Order (Form View)
  const [selectedOrder, setSelectedOrder] = useState(null);
  const [isCreating, setIsCreating] = useState(false);

  useEffect(() => {
    setSelectedOrder(null);
    setIsCreating(false);
  }, [subView]);

  // New Order Form state
  const [newOrderData, setNewOrderData] = useState({
    partner_id: '',
    note: '',
    lines: [
      { product_id: '', name: '', product_uom_qty: 1, price_unit: 0, tax_percent: 19 },
    ],
  });

  useEffect(() => {
    fetchOrders(false);
    fetchMetadata();
  }, [searchTerm]);

  useAutoSync(
    async () => {
      await fetchOrders(true);
      await fetchMetadata();
      if (selectedOrder?.id) {
        try {
          const res = await api.get(`/sales/${selectedOrder.id}`);
          setSelectedOrder(res.data);
        } catch {}
      }
    },
    { intervalMs: 12000, enabled: !isCreating }
  );

  const fetchOrders = async (silent = false) => {
    const params = { search: searchTerm || undefined };
    const cached = getCached('/sales/', params);
    if (Array.isArray(cached) && !silent) {
      setOrders(cached);
      setLoading(false);
    }
    try {
      if (!silent && !Array.isArray(cached)) setLoading(true);
      const res = await api.get('/sales/', { params });
      setOrders(res.data);
    } catch (err) {
      console.error(err);
    } finally {
      if (!silent) setLoading(false);
    }
  };

  const fetchMetadata = async () => {
    const cPartners = getCached('/contacts/', { is_customer: true });
    const cProducts = getCached('/inventory/products');
    if (Array.isArray(cPartners)) setPartners(cPartners);
    if (Array.isArray(cProducts)) setProducts(cProducts);
    try {
      const [pRes, prodRes] = await Promise.all([
        api.get('/contacts/', { params: { is_customer: true } }),
        api.get('/inventory/products'),
      ]);
      setPartners(pRes.data);
      setProducts(prodRes.data);
    } catch (err) {
      console.error(err);
    }
  };

  const handleSelectOrder = async (orderId) => {
    try {
      const res = await api.get(`/sales/${orderId}`);
      setSelectedOrder(res.data);
      setIsCreating(false);
    } catch (err) {
      alert('Error al cargar pedido');
    }
  };

  const calculateMargin = (cost, price) => {
    if (!cost || cost <= 0) return 0;
    return Math.round(((price - cost) / cost) * 100 * 10) / 10;
  };

  const handleStartNew = () => {
    setSelectedOrder(null);
    setIsCreating(true);
    const defaultProd = products[0];
    const cost = defaultProd ? (defaultProd.standard_price || 0) : 0;
    const price = defaultProd ? (defaultProd.list_price || 0) : 0;
    const margin = calculateMargin(cost, price);

    setNewOrderData({
      partner_id: partners.length > 0 ? partners[0].id : '',
      note: 'Condiciones de pago: 30 días. Despacho y entrega de lubricantes/filtros en sede Bucaramanga o El Centro, Barrancabermeja.',
      lines: [
        {
          product_id: defaultProd ? defaultProd.id : '',
          name: defaultProd ? defaultProd.name : '',
          uom_name: defaultProd?.uom_name || 'Balde (5 Gal)',
          cost_price: cost,
          margin_percent: margin,
          product_uom_qty: 1,
          price_unit: price,
          tax_percent: defaultProd && defaultProd.default_tax_percent !== undefined && defaultProd.default_tax_percent !== null ? Number(defaultProd.default_tax_percent) : 0,
        },
      ],
    });
  };

  const handleAddLine = () => {
    const defaultProd = products[0];
    const cost = defaultProd ? (defaultProd.standard_price || 0) : 0;
    const price = defaultProd ? (defaultProd.list_price || 0) : 0;
    const margin = calculateMargin(cost, price);

    setNewOrderData({
      ...newOrderData,
      lines: [
        ...newOrderData.lines,
        {
          product_id: defaultProd ? defaultProd.id : '',
          name: defaultProd ? defaultProd.name : '',
          uom_name: defaultProd?.uom_name || 'Balde (5 Gal)',
          cost_price: cost,
          margin_percent: margin,
          product_uom_qty: 1,
          price_unit: price,
          tax_percent: defaultProd && defaultProd.default_tax_percent !== undefined && defaultProd.default_tax_percent !== null ? Number(defaultProd.default_tax_percent) : 0,
        },
      ],
    });
  };

  const handleRemoveLine = (idx) => {
    const updated = [...newOrderData.lines];
    updated.splice(idx, 1);
    setNewOrderData({ ...newOrderData, lines: updated });
  };

  const handleLineProductChange = (idx, prodId) => {
    const prod = products.find((p) => p.id === parseInt(prodId));
    if (!prod) return;
    const cost = prod.standard_price || 0;
    const price = prod.list_price || 0;
    const margin = calculateMargin(cost, price);

    const updated = [...newOrderData.lines];
    updated[idx].product_id = prod.id;
    updated[idx].name = prod.name;
    updated[idx].uom_name = prod.uom_name || 'Balde (5 Gal)';
    updated[idx].cost_price = cost;
    updated[idx].margin_percent = margin;
    updated[idx].price_unit = price;
    updated[idx].tax_percent =
      prod.default_tax_percent !== undefined && prod.default_tax_percent !== null
        ? Number(prod.default_tax_percent)
        : 0;
    setNewOrderData({ ...newOrderData, lines: updated });
  };

  const handleLineUomChange = (idx, uom) => {
    const updated = [...newOrderData.lines];
    updated[idx].uom_name = uom;
    setNewOrderData({ ...newOrderData, lines: updated });
  };

  const handleLineQtyChange = (idx, qty) => {
    const updated = [...newOrderData.lines];
    updated[idx].product_uom_qty = parseFloat(qty) || 0;
    setNewOrderData({ ...newOrderData, lines: updated });
  };

  // Modificar Costo de Adquisición
  const handleLineCostChange = (idx, costVal) => {
    const cost = parseFloat(costVal) || 0;
    const updated = [...newOrderData.lines];
    updated[idx].cost_price = cost;
    const margin = parseFloat(updated[idx].margin_percent) || 0;
    if (cost > 0 && margin !== 0) {
      updated[idx].price_unit = Math.round(cost * (1 + margin / 100));
    } else if (cost > 0 && updated[idx].price_unit > 0) {
      updated[idx].margin_percent = calculateMargin(cost, updated[idx].price_unit);
    }
    setNewOrderData({ ...newOrderData, lines: updated });
  };

  // Opción 1: Fijar precio dado por Porcentaje de Ganancia sobre el Costo de Adquisición
  const handleLineMarginChange = (idx, marginVal) => {
    const margin = parseFloat(marginVal) || 0;
    const updated = [...newOrderData.lines];
    updated[idx].margin_percent = margin;
    const cost = parseFloat(updated[idx].cost_price) || 0;
    if (cost > 0) {
      updated[idx].price_unit = Math.round(cost * (1 + margin / 100));
    }
    setNewOrderData({ ...newOrderData, lines: updated });
  };

  // Opción 2: Fijar precio a conveniencia escrito a mano
  const handleLinePriceChange = (idx, priceVal) => {
    const price = parseFloat(priceVal) || 0;
    const updated = [...newOrderData.lines];
    updated[idx].price_unit = price;
    const cost = parseFloat(updated[idx].cost_price) || 0;
    if (cost > 0) {
      updated[idx].margin_percent = calculateMargin(cost, price);
    }
    setNewOrderData({ ...newOrderData, lines: updated });
  };

  const handleLineTaxChange = (idx, tax) => {
    const updated = [...newOrderData.lines];
    updated[idx].tax_percent = parseFloat(tax);
    setNewOrderData({ ...newOrderData, lines: updated });
  };

  const calculateNewOrderTotals = () => {
    let untaxed = 0;
    let tax = 0;
    let totalCost = 0;
    newOrderData.lines.forEach((l) => {
      const qty = parseFloat(l.product_uom_qty) || 0;
      const price = parseFloat(l.price_unit) || 0;
      const cost = parseFloat(l.cost_price) || 0;
      const sub = qty * price;
      untaxed += sub;
      totalCost += qty * cost;
      const rate = l.tax_percent !== undefined && l.tax_percent !== null ? parseFloat(l.tax_percent) : 19;
      tax += sub * (rate / 100);
    });
    const profit = untaxed - totalCost;
    const profitMargin = totalCost > 0 ? Math.round((profit / totalCost) * 100 * 10) / 10 : 0;
    return {
      untaxed: round(untaxed),
      tax: round(tax),
      total: round(untaxed + tax),
      totalCost: round(totalCost),
      profit: round(profit),
      profitMargin,
    };
  };

  const round = (val) => Math.round(val * 100) / 100;

  const handleSaveOrder = async (e) => {
    e.preventDefault();
    if (!newOrderData.partner_id) {
      alert('Debes seleccionar un cliente');
      return;
    }
    if (newOrderData.lines.length === 0) {
      alert('Debes agregar al menos una línea de pedido');
      return;
    }

    try {
      const res = await api.post('/sales/', {
        partner_id: parseInt(newOrderData.partner_id),
        note: newOrderData.note,
        auto_confirm: !isQuotationsView,
        lines: newOrderData.lines.map((l) => ({
          product_id: parseInt(l.product_id),
          name: l.name,
          uom_name: l.uom_name || 'Balde (5 Gal)',
          product_uom_qty: l.product_uom_qty,
          price_unit: l.price_unit,
          tax_percent: l.tax_percent,
        })),
      });
      setIsCreating(false);
      setSelectedOrder(res.data);
      fetchOrders();
    } catch (err) {
      alert(
        (isQuotationsView ? 'Error al guardar cotización: ' : 'Error al crear pedido: ') +
          (err.response?.data?.detail || err.message)
      );
    }
  };

  const handleConfirmOrder = async (orderIdOverride = null) => {
    const targetId = orderIdOverride || selectedOrder?.id;
    if (!targetId) return;
    try {
      const res = await api.post(`/sales/${targetId}/confirm`);
      fetchOrders();
      if (isQuotationsView) {
        alert(`¡Cotización ${res.data.name} aprobada! Se movió a Pedidos de Venta y se generó su Remisión de Entrega.`);
        setSelectedOrder(null);
        if (onSwitchToOrders) onSwitchToOrders();
      } else {
        setSelectedOrder(res.data);
      }
    } catch (err) {
      alert('Error al aprobar cotización: ' + (err.response?.data?.detail || err.message));
    }
  };

  const handleCreateInvoice = async () => {
    if (!selectedOrder) return;
    try {
      const res = await api.post(`/sales/${selectedOrder.id}/create-invoice`);
      alert(`¡Factura ${res.data.invoice_name} generada con éxito!`);
      const updated = await api.get(`/sales/${selectedOrder.id}`);
      setSelectedOrder(updated.data);
      fetchOrders();
    } catch (err) {
      alert('Error al crear factura: ' + (err.response?.data?.detail || err.message));
    }
  };

  const handleDeleteOrder = async (orderId) => {
    if (!window.confirm('¿Estás seguro de que deseas eliminar este pedido permanentemente? Esta acción limpiará también las remisiones y facturas asociadas a él.')) {
      return;
    }
    try {
      await api.delete(`/sales/${orderId}`);
      if (selectedOrder && selectedOrder.id === orderId) {
        setSelectedOrder(null);
      }
      fetchOrders();
      alert('Pedido de venta eliminado con éxito');
    } catch (err) {
      alert('Error al eliminar el pedido: ' + (err.response?.data?.detail || err.message));
    }
  };

  const visibleOrders = useMemo(() => {
    return orders.filter((o) => {
      const matchSection = isQuotationsView
        ? o.state === 'draft' || o.state === 'sent'
        : o.state === 'sale' || o.state === 'done';
      if (!matchSection) return false;
      if (!matchesDateFilter(o.date_order, dateFilter)) return false;
      return true;
    });
  }, [orders, isQuotationsView, dateFilter]);

  const periodSummary = useMemo(() => {
    const total = visibleOrders.reduce((acc, o) => acc + (o.amount_total || 0), 0);
    const untaxed = visibleOrders.reduce((acc, o) => acc + (o.amount_untaxed || 0), 0);
    const tax = visibleOrders.reduce((acc, o) => acc + (o.amount_tax || 0), 0);
    const pendingInvoice = visibleOrders.filter((o) => o.invoice_status === 'to_invoice').length;
    const pendingDelivery = visibleOrders.filter((o) => o.delivery_status !== 'delivered').length;
    return {
      total,
      untaxed,
      tax,
      count: visibleOrders.length,
      pendingInvoice,
      pendingDelivery,
    };
  }, [visibleOrders]);

  const sectionLabel = isQuotationsView ? 'Cotizaciones' : 'Pedidos de Venta';

  return (
    <div className="flex-1 flex flex-col overflow-hidden">
      {/* Control Panel */}
      <ControlPanel
        onHome={onHome}
        breadcrumbs={
          selectedOrder
            ? [{ label: sectionLabel, onClick: () => setSelectedOrder(null) }, { label: selectedOrder.name }]
            : isCreating
            ? [
                { label: sectionLabel, onClick: () => setIsCreating(false) },
                { label: isQuotationsView ? 'Nueva Cotización' : 'Nuevo Pedido Directo' },
              ]
            : [{ label: 'Operaciones & Ventas' }, { label: sectionLabel }]
        }
        onNew={!selectedOrder && !isCreating ? handleStartNew : null}
        newButtonLabel={isQuotationsView ? 'Nueva cotización' : 'Nuevo pedido'}
        searchTerm={!selectedOrder && !isCreating ? searchTerm : undefined}
        onSearchChange={!selectedOrder && !isCreating ? setSearchTerm : undefined}
        showViewSwitcher={false}
        extraButtons={
          (selectedOrder || isCreating) && (
            <button
              onClick={() => {
                setSelectedOrder(null);
                setIsCreating(false);
              }}
              className="flex items-center space-x-1 text-slate-600 hover:text-slate-900 border border-slate-300 px-2.5 py-1.5 rounded text-xs font-semibold cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Volver a la lista</span>
            </button>
          )
        }
      />

      <div className="flex-1 overflow-auto p-5">
        {isCreating ? (
          /* FORMULARIO NUEVA COTIZACIÓN O PEDIDO DIRECTO */
          <div className="max-w-4xl mx-auto bg-white rounded-xl border border-slate-200 shadow-md p-6">
            <div className="flex items-center justify-between pb-4 border-b mb-6">
              <div>
                <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">
                  {isQuotationsView ? 'Propuesta Comercial (No genera cobro ni remisión)' : 'Venta en Firme (Genera remisión automáticamente)'}
                </span>
                <h2 className="text-2xl font-black text-slate-900">
                  {isQuotationsView ? 'Nueva Cotización' : 'Nuevo Pedido de Venta'}
                </h2>
              </div>
            </div>

            <form onSubmit={handleSaveOrder} className="space-y-6">
              {/* Cabecera */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                <div>
                  <label className="block text-xs font-bold uppercase text-slate-600 mb-1">Cliente *</label>
                  <select
                    required
                    value={newOrderData.partner_id}
                    onChange={(e) => setNewOrderData({ ...newOrderData, partner_id: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white font-medium focus:ring-2 focus:ring-blue-600"
                  >
                    <option value="">-- Seleccionar Cliente --</option>
                    {partners.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} {p.vat ? `(${p.vat})` : ''}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold uppercase text-slate-600 mb-1">Notas / Condiciones</label>
                  <input
                    type="text"
                    value={newOrderData.note}
                    onChange={(e) => setNewOrderData({ ...newOrderData, note: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              </div>

              {/* Líneas de Pedido */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <h3 className="text-sm font-bold uppercase text-slate-700">Líneas del Pedido</h3>
                  <button
                    type="button"
                    onClick={handleAddLine}
                    className="flex items-center space-x-1 text-xs font-bold text-blue-700 hover:text-blue-800 cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Agregar Producto</span>
                  </button>
                </div>

                <div className="border border-slate-200 rounded-xl overflow-x-auto shadow-2xs">
                  <table className="w-full min-w-[840px] text-left text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold uppercase">
                      <tr>
                        <th className="py-2.5 px-3 min-w-[200px]">Producto / Referencia</th>
                        <th className="py-2.5 px-2 w-44 text-left" title="Presentación del producto (Balde, Tambor, Garrafa, Caja, etc.)">
                          Presentación
                        </th>
                        <th className="py-2.5 px-2 w-20 text-right">Cant.</th>
                        <th className="py-2.5 px-2 w-28 text-right" title="Costo de compra o adquisición">
                          Costo Adq.
                        </th>
                        <th className="py-2.5 px-2 w-28 text-right" title="Opción 1: Porcentaje de ganancia sobre el costo">
                          % Ganancia
                        </th>
                        <th className="py-2.5 px-2 w-32 text-right" title="Opción 2: Precio de venta unitario (a conveniencia / escrito a mano)">
                          Precio Venta
                        </th>
                        <th className="py-2.5 px-2 w-28 text-right">IVA</th>
                        <th className="py-2.5 px-3 w-28 text-right">Subtotal</th>
                        <th className="py-2.5 px-2 w-10"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {newOrderData.lines.map((line, idx) => {
                        const lineSub = (line.product_uom_qty || 0) * (line.price_unit || 0);
                        const marginVal = line.margin_percent !== undefined ? line.margin_percent : 0;
                        const isMarginPositive = marginVal >= 0;
                        const selectedProd = products.find((p) => p.id === parseInt(line.product_id));
                        const currentUom = line.uom_name || selectedProd?.uom_name || 'Balde (5 Gal)';
                        const badge = getPresentationBadge(currentUom);
                        return (
                          <tr key={idx} className="hover:bg-slate-50">
                            {/* Producto */}
                            <td className="py-2 px-3">
                              <ProductSearchSelect
                                products={products}
                                value={line.product_id}
                                onChange={(prodId) => handleLineProductChange(idx, prodId)}
                                placeholder="Buscar producto o referencia..."
                                priceMode="sale"
                              />
                            </td>

                            {/* Cuadro para elegir Presentación al lado del nombre */}
                            <td className="py-2 px-2">
                              <select
                                value={currentUom}
                                onChange={(e) => handleLineUomChange(idx, e.target.value)}
                                className="w-full py-1.5 px-2 border border-blue-400 bg-blue-50/40 hover:bg-white rounded-lg text-xs font-bold text-slate-800 focus:bg-white focus:ring-2 focus:ring-blue-600 transition cursor-pointer"
                                title="Elegir si es Balde, Tambor, Garrafa, Caja, etc."
                              >
                                {COMMERCIAL_PRESENTATIONS.map((opt) => (
                                  <option key={opt.value} value={opt.value}>
                                    {opt.label}
                                  </option>
                                ))}
                                {selectedProd?.uom_name && !COMMERCIAL_PRESENTATIONS.some((o) => o.value === selectedProd.uom_name) && (
                                  <option value={selectedProd.uom_name}>
                                    {selectedProd.uom_name}
                                  </option>
                                )}
                              </select>
                            </td>

                            {/* Cantidad */}
                            <td className="py-2 px-2">
                              <input
                                type="number"
                                min="0.1"
                                step="any"
                                value={line.product_uom_qty}
                                onChange={(e) => handleLineQtyChange(idx, e.target.value)}
                                className="w-full text-right py-1.5 px-2 border border-slate-300 rounded-lg text-xs font-semibold focus:ring-1 focus:ring-blue-600"
                              />
                            </td>

                            {/* Costo de Adquisición */}
                            <td className="py-2 px-2">
                              <div className="relative">
                                <span className="absolute left-2 top-1.5 text-slate-400 text-xs">$</span>
                                <input
                                  type="number"
                                  step="1"
                                  value={line.cost_price || 0}
                                  onChange={(e) => handleLineCostChange(idx, e.target.value)}
                                  className="w-full text-right py-1.5 pr-2 pl-4 border border-slate-300 rounded-lg text-xs text-slate-700 bg-slate-50/50 focus:bg-white focus:ring-1 focus:ring-blue-600"
                                  title="Costo de adquisición base"
                                />
                              </div>
                            </td>

                            {/* Opción 1: Porcentaje de Ganancia sobre Costo */}
                            <td className="py-2 px-2">
                              <div className="relative">
                                <input
                                  type="number"
                                  step="0.5"
                                  value={line.margin_percent !== undefined ? line.margin_percent : 0}
                                  onChange={(e) => handleLineMarginChange(idx, e.target.value)}
                                  className={`w-full text-right py-1.5 pr-5 pl-2 border rounded-lg text-xs font-bold focus:ring-1 focus:ring-blue-600 ${
                                    isMarginPositive
                                      ? 'border-emerald-300 bg-emerald-50/40 text-emerald-800'
                                      : 'border-rose-300 bg-rose-50/40 text-rose-800'
                                  }`}
                                  title="Porcentaje de ganancia sobre costo (calcula el precio automáticamente)"
                                />
                                <span className="absolute right-2 top-1.5 text-xs font-bold text-slate-400 pointer-events-none">
                                  %
                                </span>
                              </div>
                            </td>

                            {/* Opción 2: Precio de Venta a Conveniencia (Escrito a mano) */}
                            <td className="py-2 px-2">
                              <div className="relative">
                                <span className="absolute left-2 top-1.5 text-blue-600 text-xs font-bold">$</span>
                                <input
                                  type="number"
                                  step="1"
                                  value={line.price_unit}
                                  onChange={(e) => handleLinePriceChange(idx, e.target.value)}
                                  className="w-full text-right py-1.5 pr-2 pl-4 border border-blue-300 rounded-lg text-xs font-black text-blue-900 bg-blue-50/30 focus:bg-white focus:ring-2 focus:ring-blue-600"
                                  title="Precio de venta unitario escrito a mano a conveniencia"
                                />
                              </div>
                            </td>

                            {/* Selector de IVA */}
                            <td className="py-2 px-2">
                              <select
                                value={line.tax_percent !== undefined ? line.tax_percent : 19}
                                onChange={(e) => handleLineTaxChange(idx, e.target.value)}
                                className="w-full py-1.5 px-1.5 border border-slate-300 rounded-lg text-xs bg-white text-right font-medium focus:ring-1 focus:ring-blue-600 cursor-pointer"
                              >
                                <option value="19">19% (General)</option>
                                <option value="5">5% (Reducido)</option>
                                <option value="0">0% (Exento)</option>
                              </select>
                            </td>

                            {/* Subtotal */}
                            <td className="py-2 px-3 text-right font-bold text-slate-900">
                              {formatCOP(lineSub)}
                            </td>

                            {/* Eliminar línea */}
                            <td className="py-2 px-2 text-center">
                              {newOrderData.lines.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() => handleRemoveLine(idx)}
                                  className="text-slate-400 hover:text-red-500 p-1 cursor-pointer"
                                  title="Quitar línea"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Resumen de Rentabilidad y Totales */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-4 pt-3 border-t border-slate-100">
                  <div className="bg-slate-50/80 rounded-xl p-3 border border-slate-200 text-xs flex flex-col justify-center space-y-1.5">
                    <div className="font-bold text-slate-700 flex items-center justify-between">
                      <span className="text-slate-500 uppercase text-[10px] tracking-wider">Margen Estimado de Operación</span>
                      <span className="px-2 py-0.5 rounded-md text-[11px] font-extrabold bg-blue-100 text-blue-800 border border-blue-200">
                        {calculateNewOrderTotals().profitMargin >= 0 ? `+${calculateNewOrderTotals().profitMargin}% Margen Promedio` : `${calculateNewOrderTotals().profitMargin}%`}
                      </span>
                    </div>
                    <div className="flex justify-between text-slate-600">
                      <span>Costo de Adquisición Total:</span>
                      <span className="font-semibold">{formatCOP(calculateNewOrderTotals().totalCost)}</span>
                    </div>
                    <div className="flex justify-between text-emerald-700 font-bold">
                      <span>Ganancia Bruta Estimada:</span>
                      <span>+{formatCOP(calculateNewOrderTotals().profit)}</span>
                    </div>
                  </div>

                  <div className="flex justify-end">
                    <div className="w-72 space-y-1.5 text-xs">
                      <div className="flex justify-between text-slate-600">
                        <span>Base Imponible:</span>
                        <span className="font-semibold">{formatCOP(calculateNewOrderTotals().untaxed)}</span>
                      </div>
                      <div className="flex justify-between text-slate-600">
                        <span>IVA / Impuestos:</span>
                        <span className="font-semibold">{formatCOP(calculateNewOrderTotals().tax)}</span>
                      </div>
                      <div className="flex justify-between text-base font-black text-slate-900 pt-2 border-t border-slate-200">
                        <span>{isQuotationsView ? 'Total Cotización:' : 'Total Pedido:'}</span>
                        <span className="text-blue-700">{formatCOP(calculateNewOrderTotals().total)}</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex justify-end space-x-3 pt-4 border-t">
                <button
                  type="button"
                  onClick={() => setIsCreating(false)}
                  className="px-4 py-2 border border-slate-300 rounded-lg text-slate-600 hover:bg-slate-50 text-sm font-semibold cursor-pointer"
                >
                  Descartar
                </button>
                <button
                  type="submit"
                  className={`px-6 py-2 text-white rounded-lg text-sm font-bold shadow-md cursor-pointer transition active:scale-95 ${
                    isQuotationsView ? 'bg-sky-600 hover:bg-sky-700' : 'bg-blue-700 hover:bg-blue-800'
                  }`}
                >
                  {isQuotationsView ? 'Guardar Cotización' : 'Crear y Confirmar Pedido'}
                </button>
              </div>
            </form>
          </div>
        ) : selectedOrder ? (
          /* VISTA FORMULARIO DETALLE (COTIZACIÓN O PEDIDO DE VENTA) */
          <div className="max-w-4xl mx-auto bg-white rounded-xl border border-slate-200 shadow-md overflow-hidden">
            {/* Action Bar & Status Stepper */}
            <div className="bg-slate-50 border-b border-slate-200 px-6 py-3 flex flex-wrap items-center justify-between gap-3">
              {/* Acciones de Flujo */}
              <div className="flex flex-wrap items-center gap-2">
                {selectedOrder.state === 'draft' && (
                  <button
                    onClick={() => handleConfirmOrder()}
                    className="bg-blue-700 hover:bg-blue-800 text-white px-4 py-1.5 rounded-lg text-xs font-bold shadow-sm transition active:scale-95 cursor-pointer uppercase tracking-wider flex items-center space-x-1.5"
                  >
                    <CheckCircle className="w-3.5 h-3.5" />
                    <span>Aprobar → Pasar a Pedido</span>
                  </button>
                )}

                {selectedOrder.state === 'sale' && selectedOrder.invoice_status === 'to_invoice' && (
                  <button
                    onClick={handleCreateInvoice}
                    className="bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-1.5 rounded-lg text-xs font-bold shadow-sm transition active:scale-95 cursor-pointer uppercase tracking-wider"
                  >
                    Crear Factura
                  </button>
                )}

                <a
                  href={withAuthToken(`/sales/${selectedOrder.id}/pdf`)}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center space-x-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 text-xs font-bold transition"
                >
                  <FileText className="w-3.5 h-3.5 text-sky-600" />
                  <span>{selectedOrder.state === 'draft' ? 'Descargar Cotización PDF' : 'Ver Pedido PDF'}</span>
                </a>

                <button
                  type="button"
                  onClick={() => handleDeleteOrder(selectedOrder.id)}
                  className="flex items-center space-x-1.5 px-3 py-1.5 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 text-xs font-bold transition cursor-pointer"
                  title="Eliminar permanentemente"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{selectedOrder.state === 'draft' ? 'Eliminar Cotización' : 'Eliminar Pedido'}</span>
                </button>
              </div>

              {/* Status Badge */}
              <div className="flex items-center text-xs font-bold rounded-lg border border-slate-200 overflow-hidden bg-white">
                <div
                  className={`px-3 py-1.5 ${
                    selectedOrder.state === 'draft'
                      ? 'bg-sky-600 text-white'
                      : 'text-slate-400 bg-slate-50'
                  }`}
                >
                  Cotización
                </div>
                <div
                  className={`px-3 py-1.5 border-l border-slate-200 ${
                    selectedOrder.state === 'sale'
                      ? 'bg-blue-700 text-white'
                      : 'text-slate-400 bg-slate-50'
                  }`}
                >
                  Pedido de Venta
                </div>
              </div>
            </div>

            {/* Smart Buttons Bar (solo para Pedidos Confirmados) */}
            {selectedOrder.state === 'sale' && (selectedOrder.pickings_count > 0 || selectedOrder.invoices_count > 0) && (
              <div className="px-6 py-3 border-b border-slate-100 flex justify-end gap-2 bg-white">
                {selectedOrder.pickings_count > 0 && (
                  <button
                    onClick={() => onOpenDelivery && onOpenDelivery(selectedOrder.name)}
                    className="flex items-center space-x-2 border border-slate-200 hover:border-amber-400 hover:bg-amber-50/50 px-3 py-1.5 rounded-lg text-xs font-bold text-slate-700 transition cursor-pointer"
                  >
                    <Truck className="w-4 h-4 text-amber-600" />
                    <div className="text-left">
                      <div className="text-[10px] text-slate-400 uppercase">Entrega</div>
                      <div>{selectedOrder.pickings_count} Remisión(es)</div>
                    </div>
                  </button>
                )}

                {selectedOrder.invoices_count > 0 && (
                  <button
                    onClick={() => onOpenInvoice && onOpenInvoice(selectedOrder.id)}
                    className="flex items-center space-x-2 border border-slate-200 hover:border-emerald-400 hover:bg-emerald-50/50 px-3 py-1.5 rounded-lg text-xs font-bold text-slate-700 transition cursor-pointer"
                  >
                    <Receipt className="w-4 h-4 text-emerald-600" />
                    <div className="text-left">
                      <div className="text-[10px] text-slate-400 uppercase">Facturación</div>
                      <div>{selectedOrder.invoices_count} Factura(s)</div>
                    </div>
                  </button>
                )}
              </div>
            )}

            {/* Hoja del Documento */}
            <div className="p-6 space-y-6">
              <div>
                <span className="text-xs uppercase font-extrabold text-slate-400">
                  {selectedOrder.state === 'draft' ? 'Cotización Comercial' : 'Pedido de Venta'}
                </span>
                <h1 className="text-3xl font-black text-slate-900 tracking-tight">{selectedOrder.name}</h1>
              </div>

              {/* Datos Cliente y Fecha */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-6 bg-slate-50 p-4 rounded-xl border border-slate-200/80">
                <div>
                  <span className="text-[10px] font-bold uppercase text-slate-400 block mb-1">Cliente</span>
                  <div className="font-bold text-slate-900 text-base">{selectedOrder.partner?.name}</div>
                  <div className="text-xs text-slate-500">{selectedOrder.partner?.vat || 'Sin NIT'}</div>
                  <div className="text-xs text-slate-500">{selectedOrder.partner?.email}</div>
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase text-slate-400 block mb-1">
                    {selectedOrder.state === 'draft' ? 'Datos de la Cotización' : 'Detalles de Entrega y Facturación'}
                  </span>
                  <div className="text-xs text-slate-700">
                    <span className="font-semibold">Fecha:</span>{' '}
                    {new Date(selectedOrder.date_order).toLocaleDateString()}
                  </div>
                  {selectedOrder.state === 'draft' ? (
                    <div className="text-xs text-sky-700 font-semibold mt-1">
                      Propuesta comercial sin compromiso de stock ni facturación hasta ser aprobada.
                    </div>
                  ) : (
                    <>
                      <div className="text-xs text-slate-700 mt-1">
                        <span className="font-semibold">Estado Entrega:</span>{' '}
                        <span className="font-bold capitalize text-amber-700">
                          {selectedOrder.delivery_status === 'delivered' ? 'Entregado' : 'Pendiente'}
                        </span>
                      </div>
                      <div className="text-xs text-slate-700 mt-1">
                        <span className="font-semibold">Estado Facturación:</span>{' '}
                        <span className="font-bold capitalize text-emerald-700">
                          {selectedOrder.invoice_status === 'to_invoice'
                            ? 'Para Facturar'
                            : selectedOrder.invoice_status === 'invoiced'
                            ? 'Totalmente Facturado'
                            : 'No facturable'}
                        </span>
                      </div>
                    </>
                  )}
                </div>
              </div>

              {/* Tabla de Líneas */}
              <div>
                <h4 className="text-xs font-bold uppercase text-slate-500 mb-2">
                  {selectedOrder.state === 'draft' ? 'Productos Cotizados' : 'Líneas de Pedido'}
                </h4>
                <div className="border border-slate-200 rounded-xl overflow-x-auto">
                  <table className="w-full min-w-[540px] text-left text-xs">
                    <thead className="bg-slate-100 text-slate-600 uppercase font-semibold">
                      <tr>
                        <th className="py-2.5 px-3">Producto / Concepto</th>
                        <th className="py-2.5 px-2 text-center w-28">Presentación</th>
                        <th className="py-2.5 px-3 text-right">Cantidad</th>
                        {selectedOrder.state === 'sale' && (
                          <>
                            <th className="py-2.5 px-3 text-right">Entregada</th>
                            <th className="py-2.5 px-3 text-right">Facturada</th>
                          </>
                        )}
                        <th className="py-2.5 px-3 text-right">Precio Unitario</th>
                        <th className="py-2.5 px-3 text-right">IVA</th>
                        <th className="py-2.5 px-3 text-right">Subtotal</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {selectedOrder.order_lines.map((l) => {
                        const badge = getPresentationBadge(l.uom_name || l.product?.uom_name);
                        return (
                          <tr key={l.id}>
                            <td className="py-2.5 px-3 font-semibold text-slate-800">{l.name}</td>
                            <td className="py-2.5 px-2 text-center">
                              <span className={`inline-flex items-center space-x-1 px-2 py-0.5 rounded-md text-[10px] font-black border uppercase tracking-wider ${badge.color}`}>
                                <span>{badge.icon}</span>
                                <span>{l.uom_name || badge.label}</span>
                              </span>
                            </td>
                            <td className="py-2.5 px-3 text-right font-bold">{l.product_uom_qty}</td>
                            {selectedOrder.state === 'sale' && (
                              <>
                                <td className="py-2.5 px-3 text-right font-semibold text-amber-700">{l.qty_delivered}</td>
                                <td className="py-2.5 px-3 text-right font-semibold text-emerald-700">{l.qty_invoiced}</td>
                              </>
                            )}
                            <td className="py-2.5 px-3 text-right">{formatCOP(l.price_unit)}</td>
                            <td className="py-2.5 px-3 text-right">
                              {l.tax_percent === 0 ? (
                                <span className="inline-block px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                  0% Sin IVA
                                </span>
                              ) : (
                                <span className="font-semibold text-slate-600">{l.tax_percent}%</span>
                              )}
                            </td>
                            <td className="py-2.5 px-3 text-right font-bold text-slate-900">
                              {formatCOP(l.price_subtotal)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Subtotales */}
                <div className="flex justify-end mt-4">
                  <div className="w-64 space-y-1.5 text-xs">
                    <div className="flex justify-between text-slate-600">
                      <span>Base Imponible:</span>
                      <span className="font-semibold">{formatCOP(selectedOrder.amount_untaxed)}</span>
                    </div>
                    <div className="flex justify-between text-slate-600">
                      <span>IVA / Impuestos:</span>
                      <span className="font-semibold">{formatCOP(selectedOrder.amount_tax)}</span>
                    </div>
                    <div className="flex justify-between text-base font-black text-slate-900 pt-2 border-t border-slate-200">
                      <span>Total:</span>
                      <span className="text-blue-700">{formatCOP(selectedOrder.amount_total)}</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        ) : isQuotationsView ? (
          /* VISTA LISTA DE COTIZACIONES (SIN ESTADO POR FACTURAR NI REMISIONES) */
          <div className="space-y-4">
            <DateFilterBar
              value={dateFilter}
              onChange={setDateFilter}
              totalCount={visibleOrders.length}
            />

            {/* Banda resumen plana dividida por líneas de 1px */}
            <div className="erp-card overflow-hidden grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
              <div className="p-4">
                <span className="text-xs font-medium text-slate-500">
                  Total cotizado{dateFilter.mode !== 'all' ? ` (${getDateFilterLabel(dateFilter)})` : ''}
                </span>
                <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums" style={{ fontFamily: 'var(--font-display)' }}>
                  {formatCOP(periodSummary.total)}
                </div>
              </div>
              <div className="p-4">
                <span className="text-xs font-medium text-slate-500">Base sin IVA</span>
                <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums" style={{ fontFamily: 'var(--font-display)' }}>
                  {formatCOP(periodSummary.untaxed)}
                </div>
                <div className="text-[11px] text-slate-500 tabular-nums mt-0.5">IVA: {formatCOP(periodSummary.tax)}</div>
              </div>
              <div className="p-4">
                <span className="text-xs font-medium text-slate-500">Cotizaciones abiertas</span>
                <div className="text-2xl font-bold text-[#0f5f73] mt-1 tabular-nums" style={{ fontFamily: 'var(--font-display)' }}>
                  {periodSummary.count}
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5">Pendientes de aprobación</div>
              </div>
            </div>

            <div className="erp-card overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 text-[11px] font-semibold">
                  <tr>
                    <th className="py-3 px-4">N° cotización</th>
                    <th className="py-3 px-4">Cliente</th>
                    <th className="py-3 px-4">Fecha</th>
                    <th className="py-3 px-4 text-right">Total cotizado</th>
                    <th className="py-3 px-4 text-center">Estado</th>
                    <th className="py-3 px-4 text-center">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {visibleOrders.length === 0 ? (
                    <tr>
                      <td colSpan="6" className="py-10 text-center text-slate-400">
                        {dateFilter.mode !== 'all' ? (
                          <>No hay cotizaciones registradas en <b>{getDateFilterLabel(dateFilter)}</b>.</>
                        ) : (
                          <>No hay cotizaciones pendientes. Haz clic en <b>"+ Nueva Cotización"</b> para preparar una propuesta sin afectar facturación ni inventario.</>
                        )}
                      </td>
                    </tr>
                  ) : (
                    visibleOrders.map((o) => (
                      <tr
                        key={o.id}
                        onClick={() => handleSelectOrder(o.id)}
                        className="hover:bg-slate-50 cursor-pointer transition-colors"
                      >
                        <td className="py-3 px-4 font-mono erp-link">{o.name}</td>
                        <td className="py-3 px-4 font-medium text-slate-900">{o.partner?.name || 'Cliente'}</td>
                        <td className="py-3 px-4 text-xs text-slate-500 tabular-nums">
                          {new Date(o.date_order).toLocaleDateString()}
                        </td>
                        <td className="py-3 px-4 text-right font-semibold text-slate-900 tabular-nums">
                          {formatCOP(o.amount_total)}
                        </td>
                        <td className="py-3 px-4 text-center">
                          <span className="text-[11px] font-medium px-2 py-0.5 rounded bg-slate-50 text-slate-700 border border-slate-200">
                            Cotización
                          </span>
                        </td>
                        <td className="py-3 px-4 text-center" onClick={(e) => e.stopPropagation()}>
                          <div className="inline-flex items-center space-x-1.5">
                            <a
                              href={withAuthToken(`/sales/${o.id}/pdf`)}
                              target="_blank"
                              rel="noreferrer"
                              className="p-1.5 text-slate-500 hover:text-[#0f5f73] hover:bg-[#f0f7f9] rounded transition"
                              title="Descargar cotización PDF"
                            >
                              <FileText className="w-4 h-4" />
                            </a>
                            <button
                              type="button"
                              onClick={() => handleConfirmOrder(o.id)}
                              className="px-2.5 py-1 rounded bg-[#f0f7f9] text-[#0f5f73] hover:bg-[#e1eff3] border border-[#c4dce2] text-[11px] font-medium transition cursor-pointer"
                              title="Aprobar cotización y pasarla a Pedidos de venta"
                            >
                              Pasar a pedido
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteOrder(o.id)}
                              className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition cursor-pointer"
                              title="Eliminar cotización"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          /* VISTA LISTA DE PEDIDOS DE VENTA CONFIRMADOS */
          <div className="space-y-4">
            <DateFilterBar
              value={dateFilter}
              onChange={setDateFilter}
              totalCount={visibleOrders.length}
            />

            {/* Banda resumen plana dividida por líneas de 1px */}
            <div className="erp-card overflow-hidden grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
              <div className="p-4">
                <span className="text-xs font-medium text-slate-500">
                  Total vendido{dateFilter.mode !== 'all' ? ` (${getDateFilterLabel(dateFilter)})` : ''}
                </span>
                <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums" style={{ fontFamily: 'var(--font-display)' }}>
                  {formatCOP(periodSummary.total)}
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                  {periodSummary.count} {periodSummary.count === 1 ? 'pedido' : 'pedidos'}, IVA {formatCOP(periodSummary.tax)}
                </div>
              </div>
              <div className="p-4">
                <span className="text-xs font-medium text-slate-500">Base sin IVA</span>
                <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums" style={{ fontFamily: 'var(--font-display)' }}>
                  {formatCOP(periodSummary.untaxed)}
                </div>
              </div>
              <div className="p-4">
                <span className="text-xs font-medium text-slate-500">Pendientes del periodo</span>
                <div className="flex items-baseline gap-4 mt-1.5 tabular-nums">
                  <div>
                    <span className="text-2xl font-bold text-[#0f5f73]" style={{ fontFamily: 'var(--font-display)' }}>
                      {periodSummary.pendingInvoice}
                    </span>
                    <span className="text-xs text-slate-500 ml-1.5">por facturar</span>
                  </div>
                  <div>
                    <span className="text-2xl font-bold text-slate-800" style={{ fontFamily: 'var(--font-display)' }}>
                      {periodSummary.pendingDelivery}
                    </span>
                    <span className="text-xs text-slate-500 ml-1.5">por entregar</span>
                  </div>
                </div>
              </div>
            </div>

            <div className="erp-card overflow-x-auto">
              <table className="w-full min-w-[700px] text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 text-[11px] font-semibold">
                  <tr>
                    <th className="py-3 px-4">N° pedido</th>
                    <th className="py-3 px-4">Cliente</th>
                    <th className="py-3 px-4">Fecha</th>
                    <th className="py-3 px-4 text-right">Total</th>
                    <th className="py-3 px-4 text-center">Entrega</th>
                    <th className="py-3 px-4 text-center">Factura</th>
                    <th className="py-3 px-4 text-center">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {visibleOrders.length === 0 ? (
                    <tr>
                      <td colSpan="7" className="py-10 text-center text-slate-400">
                        {dateFilter.mode !== 'all' ? (
                          <>No hay pedidos de venta registrados en <b>{getDateFilterLabel(dateFilter)}</b>.</>
                        ) : (
                          <>No hay pedidos de venta confirmados. Puedes aprobar una <b>Cotización</b> o pulsar <b>"+ Nuevo Pedido"</b>.</>
                        )}
                      </td>
                    </tr>
                  ) : (
                    visibleOrders.map((o) => (
                      <tr
                        key={o.id}
                        onClick={() => handleSelectOrder(o.id)}
                        className="hover:bg-slate-50 cursor-pointer transition-colors"
                      >
                        <td className="py-3 px-4 font-mono erp-link">{o.name}</td>
                        <td className="py-3 px-4 font-medium text-slate-900">{o.partner?.name || 'Cliente'}</td>
                        <td className="py-3 px-4 text-xs text-slate-500 tabular-nums">
                          {new Date(o.date_order).toLocaleDateString()}
                        </td>
                        <td className="py-3 px-4 text-right font-semibold text-slate-900 tabular-nums">
                          {formatCOP(o.amount_total)}
                        </td>
                        <td className="py-3 px-4 text-center">
                          <span
                            className={`text-[11px] font-medium px-2 py-0.5 rounded border ${
                              o.delivery_status === 'delivered'
                                ? 'bg-slate-50 text-slate-700 border-slate-200'
                                : 'bg-amber-50/70 text-amber-800 border-amber-200'
                            }`}
                          >
                            {o.delivery_status === 'delivered' ? 'Entregado' : 'Pendiente'}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-center">
                          <span
                            className={`text-[11px] font-medium px-2 py-0.5 rounded border ${
                              o.invoice_status === 'invoiced'
                                ? 'bg-slate-50 text-slate-700 border-slate-200'
                                : o.invoice_status === 'to_invoice'
                                ? 'bg-[#f0f7f9] text-[#0f5f73] border-[#c4dce2]'
                                : 'bg-white text-slate-500 border-slate-200'
                            }`}
                          >
                            {o.invoice_status === 'invoiced'
                              ? 'Facturado'
                              : o.invoice_status === 'to_invoice'
                              ? 'Por facturar'
                              : 'No'}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-center" onClick={(e) => e.stopPropagation()}>
                          <div className="inline-flex items-center space-x-1">
                            <a
                              href={withAuthToken(`/sales/${o.id}/pdf`)}
                              target="_blank"
                              rel="noreferrer"
                              className="p-1.5 text-slate-500 hover:text-blue-700 hover:bg-blue-50 rounded-lg transition"
                              title="Ver Pedido PDF"
                            >
                              <FileText className="w-4 h-4" />
                            </a>
                            <button
                              type="button"
                              onClick={() => handleDeleteOrder(o.id)}
                              className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition cursor-pointer"
                              title="Eliminar pedido permanentemente"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
