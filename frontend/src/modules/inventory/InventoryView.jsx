import React, { useState, useEffect, useMemo } from 'react';
import api from '../../api/client';
import ControlPanel from '../../components/ControlPanel';
import ImportExcelModal from '../../components/ImportExcelModal';
import { formatCOP } from '../../utils/format';
import useAutoSync from '../../hooks/useAutoSync';
import { Package, Truck, CheckCircle2, Clock, Plus, X, AlertTriangle, Pencil, Trash2, Edit3, Save, Layers, FileSpreadsheet } from 'lucide-react';

export function getPresentationBadge(uomName) {
  if (!uomName) return { label: 'Unidad', color: 'bg-slate-100 text-slate-700 border-slate-200', icon: '⚙️' };
  const uomLower = uomName.toLowerCase();
  if (uomLower.includes('tambor') || uomLower.includes('barril') || uomLower.includes('55 gal')) {
    return { label: uomName, color: 'bg-blue-50 text-blue-800 border-blue-200', icon: '🛢️' };
  }
  if (uomLower.includes('balde') || uomLower.includes('cuñete') || uomLower.includes('5 gal') || uomLower.includes('35 lb')) {
    return { label: uomName, color: 'bg-amber-50 text-amber-800 border-amber-200', icon: '🪣' };
  }
  if (uomLower.includes('garrafa') || uomLower.includes('1 gal')) {
    return { label: uomName, color: 'bg-teal-50 text-teal-800 border-teal-200', icon: '🧴' };
  }
  if (uomLower.includes('caja')) {
    return { label: uomName, color: 'bg-purple-50 text-purple-800 border-purple-200', icon: '📦' };
  }
  if (uomLower.includes('servicio')) {
    return { label: uomName, color: 'bg-emerald-50 text-emerald-800 border-emerald-200', icon: '🔧' };
  }
  return { label: uomName, color: 'bg-slate-50 text-slate-700 border-slate-200', icon: '⚙️' };
}

export const COMMERCIAL_PRESENTATIONS = [
  { value: 'Tambor (55 Gal)', label: '🛢️ Tambor (55 Gal)' },
  { value: 'Balde (5 Gal)', label: '🪣 Balde (5 Gal)' },
  { value: 'Balde (35 lb)', label: '🪣 Balde (35 lb)' },
  { value: 'Garrafa (1 Gal)', label: '🧴 Garrafa (1 Gal)' },
  { value: 'Caja (12 Cuartos)', label: '📦 Caja (12 Cuartos)' },
  { value: 'Caja (24 Und)', label: '📦 Caja (24 Und)' },
  { value: 'Cuarto (946 ml)', label: '🍶 Cuarto (946 ml)' },
  { value: 'Galón', label: '⛽ Galón' },
  { value: 'Litro', label: '🥤 Litro' },
  { value: 'Unidad', label: '⚙️ Unidad / Filtro' },
  { value: 'Servicio', label: '🔧 Servicio' },
];

export default function InventoryView({ subView = 'products', initialStockFilter = 'all', onHome }) {
  const [currentTab, setCurrentTab] = useState(subView === 'pickings' ? 'pickings' : 'products');
  const [stockFilter, setStockFilter] = useState(initialStockFilter || 'all'); // all | out_of_stock | low_stock | in_stock
  const [products, setProducts] = useState([]);
  const [pickings, setPickings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [viewMode, setViewMode] = useState('kanban');

  // Modal Product (Create / Edit)
  const [productModalOpen, setProductModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState(null);
  const [savingProduct, setSavingProduct] = useState(false);
  const [productForm, setProductForm] = useState({
    name: '',
    default_code: '',
    type: 'product',
    list_price: 0,
    standard_price: 0,
    initial_qty: 10,
    uom_name: 'Balde (5 Gal)',
    default_tax_percent: 0,
    description: '',
  });
  const [classifyingTax, setClassifyingTax] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);

  // Modal Picking Details
  const [selectedPicking, setSelectedPicking] = useState(null);
  const [validating, setValidating] = useState(false);

  useEffect(() => {
    setCurrentTab(subView === 'pickings' ? 'pickings' : 'products');
  }, [subView]);

  useEffect(() => {
    setStockFilter(initialStockFilter || 'all');
  }, [initialStockFilter]);

  useEffect(() => {
    if (currentTab === 'products') {
      fetchProducts(false);
    } else {
      fetchPickings(false);
    }
  }, [currentTab, searchTerm]);

  useAutoSync(
    async () => {
      if (currentTab === 'products') {
        await fetchProducts(true);
      } else {
        await fetchPickings(true);
      }
    },
    { intervalMs: 12000, enabled: !productModalOpen }
  );

  const fetchProducts = async (silent = false) => {
    try {
      if (!silent) setLoading(true);
      const res = await api.get('/inventory/products', { params: { search: searchTerm || undefined } });
      setProducts(res.data);
    } catch (err) {
      console.error(err);
    } finally {
      if (!silent) setLoading(false);
    }
  };

  const fetchPickings = async (silent = false) => {
    try {
      if (!silent) setLoading(true);
      const res = await api.get('/inventory/pickings');
      setPickings(res.data);
    } catch (err) {
      console.error(err);
    } finally {
      if (!silent) setLoading(false);
    }
  };

  const handleOpenNewProduct = () => {
    setEditingProduct(null);
    setProductForm({
      name: '',
      default_code: '',
      type: 'product',
      list_price: 0,
      standard_price: 0,
      initial_qty: 10,
      uom_name: 'Balde (5 Gal)',
      default_tax_percent: 0,
      description: '',
    });
    setProductModalOpen(true);
  };

  const handleOpenEditProduct = (p) => {
    setEditingProduct(p);
    setProductForm({
      name: p.name,
      default_code: p.default_code || '',
      type: p.type || 'product',
      list_price: p.list_price || 0,
      standard_price: p.standard_price || 0,
      initial_qty: p.qty_available !== undefined ? p.qty_available : 0,
      uom_name: p.uom_name || 'Balde (5 Gal)',
      default_tax_percent: p.default_tax_percent !== undefined && p.default_tax_percent !== null ? p.default_tax_percent : 0,
      description: p.description || '',
    });
    setProductModalOpen(true);
  };

  const handleQuickToggleTax = async (p) => {
    const current = p.default_tax_percent !== undefined && p.default_tax_percent !== null ? Number(p.default_tax_percent) : 0;
    const nextTax = current === 0 ? 19 : 0;
    try {
      await api.patch(`/inventory/products/${p.id}/tax`, { default_tax_percent: nextTax });
      setProducts((prev) =>
        prev.map((item) => (item.id === p.id ? { ...item, default_tax_percent: nextTax } : item))
      );
    } catch (err) {
      alert('Error actualizando IVA del producto: ' + (err.response?.data?.detail || err.message));
    }
  };

  const handleAutoClassifyTax = async () => {
    if (!window.confirm('¿Aplicar clasificación automática DIAN?\n• Lubricantes / Aceites / Grasas / Hidráulicos / ATF → 0% Sin IVA\n• Filtros / Repuestos / Servicios → 19% IVA\n\nDespués podrás ajustar cualquier producto manualmente con 1 clic.')) {
      return;
    }
    try {
      setClassifyingTax(true);
      const res = await api.post('/inventory/products/auto-classify-tax');
      fetchProducts();
      alert(res.data?.message || 'IVA clasificado correctamente.');
    } catch (err) {
      alert('Error al clasificar IVA: ' + (err.response?.data?.detail || err.message));
    } finally {
      setClassifyingTax(false);
    }
  };

  const handleSaveProduct = async (e) => {
    e.preventDefault();
    try {
      setSavingProduct(true);
      if (editingProduct) {
        await api.put(`/inventory/products/${editingProduct.id}`, {
          name: productForm.name,
          default_code: productForm.default_code,
          type: productForm.type,
          list_price: productForm.list_price,
          standard_price: productForm.standard_price,
          qty_available: productForm.initial_qty,
          uom_name: productForm.uom_name,
          default_tax_percent: Number(productForm.default_tax_percent ?? 0),
          description: productForm.description,
        });
      } else {
        await api.post('/inventory/products', {
          ...productForm,
          default_tax_percent: Number(productForm.default_tax_percent ?? 0),
        });
      }
      setProductModalOpen(false);
      setEditingProduct(null);
      fetchProducts();
    } catch (err) {
      alert('Error al guardar el producto: ' + (err.response?.data?.detail || err.message));
    } finally {
      setSavingProduct(false);
    }
  };

  const handleDeleteProduct = async (p) => {
    const confirmDelete = window.confirm(
      `¿Estás seguro de eliminar la referencia "${p.name}" (${p.default_code || 'Sin SKU'})?\n\nEsta acción quitará el producto del catálogo y stock activo.`
    );
    if (!confirmDelete) return;

    try {
      await api.delete(`/inventory/products/${p.id}`);
      fetchProducts();
    } catch (err) {
      alert('Error al eliminar producto: ' + (err.response?.data?.detail || err.message));
    }
  };

  const handleValidatePicking = async (pickingId) => {
    try {
      setValidating(true);
      await api.post(`/inventory/pickings/${pickingId}/validate`);
      const updated = await api.get(`/inventory/pickings/${pickingId}`);
      setSelectedPicking(updated.data);
      fetchPickings();
    } catch (err) {
      alert('Error al validar la entrega: ' + (err.response?.data?.detail || err.message));
    } finally {
      setValidating(false);
    }
  };

  const stockCounts = useMemo(() => {
    const physical = products.filter((p) => p.type === 'product');
    const out = physical.filter((p) => (p.qty_available || 0) <= 0).length;
    const low = physical.filter((p) => (p.qty_available || 0) > 0 && (p.qty_available || 0) <= 5).length;
    const available = physical.filter((p) => (p.qty_available || 0) > 5).length;
    return { all: products.length, out, low, available };
  }, [products]);

  const filteredProducts = useMemo(() => {
    if (stockFilter === 'out_of_stock') {
      return products.filter((p) => p.type === 'product' && (p.qty_available || 0) <= 0);
    }
    if (stockFilter === 'low_stock') {
      return products.filter((p) => p.type === 'product' && (p.qty_available || 0) > 0 && (p.qty_available || 0) <= 5);
    }
    if (stockFilter === 'in_stock') {
      return products.filter((p) => p.type === 'product' && (p.qty_available || 0) > 5);
    }
    return products;
  }, [products, stockFilter]);

  return (
    <div className="flex-1 flex flex-col overflow-hidden">
      <ControlPanel
        onHome={onHome}
        breadcrumbs={[
          { label: 'Inventario' },
          { label: currentTab === 'products' ? 'Lubricantes, Filtros & Stock' : 'Remisiones de Despacho' }
        ]}
        onNew={currentTab === 'products' ? handleOpenNewProduct : null}
        newButtonLabel="+ Nuevo Producto / Filtro"
        searchTerm={searchTerm}
        onSearchChange={setSearchTerm}
        viewMode={viewMode}
        onViewModeChange={setViewMode}
        extraButtons={
          <div className="flex flex-wrap items-center gap-2">
            {currentTab === 'products' && (
              <>
                <button
                  type="button"
                  onClick={() => setImportModalOpen(true)}
                  title="Importar catálogo e inventario desde Excel (.xlsx) o CSV"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-blue-200 bg-blue-50 text-blue-800 hover:bg-blue-100 text-xs font-semibold transition cursor-pointer"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-blue-700" />
                  <span>Importar Excel</span>
                </button>
                <button
                  type="button"
                  onClick={handleAutoClassifyTax}
                  disabled={classifyingTax}
                  title="Marcar automáticamente lubricantes en 0% Sin IVA y filtros/servicios en 19% IVA"
                  className="px-2.5 py-1.5 rounded-lg border border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 text-xs font-bold transition cursor-pointer disabled:opacity-50"
                >
                  {classifyingTax ? 'Clasificando...' : 'Auto-IVA: Lubricantes 0%'}
                </button>
              </>
            )}
            <div className="flex items-center space-x-1 bg-slate-200/80 p-0.5 rounded-lg text-xs font-semibold">
              <button
                onClick={() => setCurrentTab('products')}
                className={`px-3 py-1 rounded-md transition cursor-pointer ${
                  currentTab === 'products' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Lubricantes & Filtros ({products.length})
              </button>
              <button
                onClick={() => setCurrentTab('pickings')}
                className={`px-3 py-1 rounded-md transition cursor-pointer ${
                  currentTab === 'pickings' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Remisiones ({pickings.filter(p => p.state !== 'done').length} pend.)
              </button>
            </div>
          </div>
        }
      />

      <div className="flex-1 overflow-auto p-5">
        {loading ? (
          <div className="erp-card p-4 space-y-3" aria-busy="true" aria-label="Cargando inventario">
            {[1, 2, 3, 4, 5, 6].map((n) => (
              <div key={n} className="grid grid-cols-12 gap-3 items-center py-2 border-b border-slate-100 last:border-0">
                <div className="col-span-2 h-4 rounded erp-skeleton" />
                <div className="col-span-4 h-4 rounded erp-skeleton" />
                <div className="col-span-2 h-5 rounded-full erp-skeleton" />
                <div className="col-span-2 h-4 rounded erp-skeleton" />
                <div className="col-span-2 h-5 rounded erp-skeleton" />
              </div>
            ))}
          </div>
        ) : currentTab === 'products' ? (
          /* VISTA PRODUCTOS */
          <div className="space-y-4">
            {/* Barra de filtros de stock */}
            <div className="erp-card px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-slate-500 font-semibold pr-1">Stock:</span>
                {[
                  { id: 'all', label: 'Todos', count: stockCounts.all, activeCls: 'bg-slate-900 text-white' },
                  { id: 'out_of_stock', label: 'Agotados (stock 0)', count: stockCounts.out, activeCls: 'bg-rose-600 text-white' },
                  { id: 'low_stock', label: 'Stock bajo (≤ 5)', count: stockCounts.low, activeCls: 'bg-amber-600 text-white' },
                  { id: 'in_stock', label: 'Disponible (> 5)', count: stockCounts.available, activeCls: 'bg-emerald-600 text-white' },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setStockFilter(opt.id)}
                    className={`inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg font-semibold transition cursor-pointer ${
                      stockFilter === opt.id
                        ? `${opt.activeCls} shadow-2xs`
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200/80'
                    }`}
                  >
                    <span>{opt.label}</span>
                    <span
                      className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold tabular-nums ${
                        stockFilter === opt.id ? 'bg-white/20 text-white' : 'bg-white text-slate-600'
                      }`}
                    >
                      {opt.count}
                    </span>
                  </button>
                ))}
              </div>

              {stockFilter !== 'all' && (
                <button
                  type="button"
                  onClick={() => setStockFilter('all')}
                  className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold transition cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>Ver todo el inventario</span>
                </button>
              )}
            </div>

            {filteredProducts.length === 0 ? (
              <div className="erp-card py-12 px-4 text-center text-sm text-slate-500">
                No hay referencias que coincidan con el filtro seleccionado.
              </div>
            ) : viewMode === 'kanban' ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3.5">
              {filteredProducts.map((p) => {
                const isOutOfStock = p.qty_available <= 0;
                const isLowStock = p.qty_available > 0 && p.qty_available <= 5;
                const badge = getPresentationBadge(p.uom_name);
                return (
                  <div
                    key={p.id}
                    className="erp-card p-4 hover:border-slate-300 transition-colors flex flex-col justify-between group"
                  >
                    <div>
                      <div className="flex items-start justify-between">
                        <div className="w-11 h-11 rounded-xl bg-blue-50 text-blue-700 flex items-center justify-center font-bold text-sm shrink-0 border border-blue-200/60">
                          <Package className="w-5 h-5" />
                        </div>
                        <span
                          className={`text-xs font-bold px-2 py-0.5 rounded-full ${
                            isOutOfStock
                              ? 'bg-rose-100 text-rose-700 border border-rose-200'
                              : isLowStock
                              ? 'bg-amber-100 text-amber-800 border border-amber-200'
                              : 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                          }`}
                        >
                          {p.qty_available} {p.uom_name}
                        </span>
                      </div>

                      <div className="mt-3">
                        <div className="flex flex-wrap items-center gap-1.5 mb-1.5">
                          <span className={`inline-flex items-center space-x-1 px-2 py-0.5 rounded-md text-[10px] font-black border uppercase tracking-wider ${badge.color}`}>
                            <span>{badge.icon}</span>
                            <span>{badge.label}</span>
                          </span>
                          <button
                            type="button"
                            onClick={() => handleQuickToggleTax(p)}
                            title="Haz clic para cambiar rápidamente entre Sin IVA (0%) y Con IVA (19%)"
                            className={`px-2 py-0.5 rounded-md text-[10px] font-black border uppercase tracking-wider cursor-pointer transition ${
                              Number(p.default_tax_percent ?? 0) === 0
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                                : Number(p.default_tax_percent) === 5
                                ? 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100'
                                : 'bg-indigo-50 text-indigo-700 border-indigo-200 hover:bg-indigo-100'
                            }`}
                          >
                            {Number(p.default_tax_percent ?? 0) === 0
                              ? 'Sin IVA (0%)'
                              : `IVA ${p.default_tax_percent}%`}
                          </button>
                        </div>
                        <h4 className="font-bold text-slate-900 text-sm line-clamp-1" title={p.name}>
                          {p.name}
                        </h4>
                        <span className="text-[11px] font-mono font-semibold text-blue-600 block mt-0.5">
                          {p.default_code || 'Sin Ref. Interna'}
                        </span>
                        <p className="text-xs text-slate-500 mt-1 line-clamp-2">
                          {p.description || 'Sin especificaciones registradas'}
                        </p>
                      </div>
                    </div>

                    <div>
                      <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-xs">
                        <div>
                          <span className="text-slate-400 block text-[10px] uppercase font-bold">Venta</span>
                          <span className="font-black text-slate-900 text-sm">{formatCOP(p.list_price)}</span>
                        </div>
                        <div className="text-right">
                          <span className="text-slate-400 block text-[10px] uppercase font-bold">Coste</span>
                          <span className="text-slate-600 font-semibold">{formatCOP(p.standard_price)}</span>
                        </div>
                      </div>

                      {/* Botones Modificar y Eliminar en Tarjeta */}
                      <div className="mt-3 pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => handleOpenEditProduct(p)}
                          className="flex-1 flex items-center justify-center space-x-1.5 py-1.5 rounded-xl bg-slate-100 hover:bg-blue-50 text-slate-700 hover:text-blue-700 border border-slate-200 text-xs font-bold transition cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                          <span>Modificar</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteProduct(p)}
                          title="Eliminar del catálogo"
                          className="p-1.5 rounded-xl text-slate-400 hover:text-rose-600 hover:bg-rose-50 border border-transparent hover:border-rose-200 transition cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="erp-card overflow-x-auto">
              <table className="w-full min-w-[720px] text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 text-[11px] font-semibold">
                  <tr>
                    <th className="py-3 px-4">Referencia</th>
                    <th className="py-3 px-4">Producto / filtro</th>
                    <th className="py-3 px-4">Presentación</th>
                    <th className="py-3 px-4 text-center">IVA defecto</th>
                    <th className="py-3 px-4 text-right">Precio venta</th>
                    <th className="py-3 px-4 text-right">Costo</th>
                    <th className="py-3 px-4 text-right">Stock disponible</th>
                    <th className="py-3 px-4 text-center">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredProducts.map((p) => {
                    const badge = getPresentationBadge(p.uom_name);
                    return (
                      <tr key={p.id} className="hover:bg-slate-50 transition-colors">
                        <td className="py-3 px-4 font-mono font-bold text-xs text-blue-700">
                          {p.default_code || '-'}
                        </td>
                        <td className="py-3 px-4 font-semibold text-slate-900">{p.name}</td>
                        <td className="py-3 px-4">
                          <span className={`inline-flex items-center space-x-1 px-2.5 py-0.5 rounded-full text-xs font-bold border ${badge.color}`}>
                            <span>{badge.icon}</span>
                            <span>{badge.label}</span>
                          </span>
                        </td>
                        <td className="py-3 px-4 text-center">
                          <button
                            type="button"
                            onClick={() => handleQuickToggleTax(p)}
                            title="Clic para alternar Sin IVA (0%) / IVA 19%"
                            className={`px-2.5 py-0.5 rounded-full text-xs font-bold border cursor-pointer transition ${
                              Number(p.default_tax_percent ?? 0) === 0
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                                : Number(p.default_tax_percent) === 5
                                ? 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100'
                                : 'bg-indigo-50 text-indigo-700 border-indigo-200 hover:bg-indigo-100'
                            }`}
                          >
                            {Number(p.default_tax_percent ?? 0) === 0
                              ? '0% Sin IVA'
                              : `${p.default_tax_percent}% IVA`}
                          </button>
                        </td>
                        <td className="py-3 px-4 text-right font-bold text-slate-900">{formatCOP(p.list_price)}</td>
                        <td className="py-3 px-4 text-right text-slate-600">{formatCOP(p.standard_price)}</td>
                        <td className="py-3 px-4 text-right font-black">
                          <span className={`px-2 py-0.5 rounded-full text-xs font-bold ${
                            p.qty_available <= 0
                              ? 'bg-rose-100 text-rose-700'
                              : p.qty_available <= 5
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-emerald-100 text-emerald-800'
                          }`}>
                            {p.qty_available} {p.uom_name}
                          </span>
                        </td>
                      <td className="py-3 px-4 text-center">
                        <div className="flex items-center justify-center space-x-1.5">
                          <button
                            type="button"
                            onClick={() => handleOpenEditProduct(p)}
                            className="p-1.5 rounded-lg text-slate-500 hover:text-blue-700 hover:bg-blue-50 border border-slate-200 transition cursor-pointer"
                            title="Modificar referencia o stock"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteProduct(p)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 border border-transparent hover:border-rose-200 transition cursor-pointer"
                            title="Eliminar producto"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            )}
          </div>
        ) : (
          /* VISTA REMISIONES / PICKINGS */
          <div className="erp-card overflow-x-auto">
            <table className="w-full min-w-[650px] text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 text-[11px] font-semibold">
                <tr>
                  <th className="py-3 px-4">N° remisión</th>
                  <th className="py-3 px-4">Contacto / destinatario</th>
                  <th className="py-3 px-4">Documento origen</th>
                  <th className="py-3 px-4">Fecha prevista</th>
                  <th className="py-3 px-4">Estado</th>
                  <th className="py-3 px-4 text-right">Acción</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pickings.length === 0 ? (
                  <tr>
                    <td colSpan="6" className="py-8 text-center text-slate-400">
                      No hay remisiones registradas. Se crearán automáticamente al confirmar pedidos de venta.
                    </td>
                  </tr>
                ) : (
                  pickings.map((pk) => (
                    <tr
                      key={pk.id}
                      onClick={() => setSelectedPicking(pk)}
                      className="hover:bg-slate-50 cursor-pointer transition-colors"
                    >
                      <td className="py-3 px-4 font-mono font-bold text-blue-700">{pk.name}</td>
                      <td className="py-3 px-4 text-slate-800 font-medium">{pk.partner?.name || 'Cliente sin nombre'}</td>
                      <td className="py-3 px-4 font-mono text-xs text-indigo-700">{pk.origin || '-'}</td>
                      <td className="py-3 px-4 text-xs text-slate-500">
                        {new Date(pk.scheduled_date).toLocaleDateString()}
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`text-xs font-semibold px-2.5 py-0.5 rounded-full ${
                            pk.state === 'done'
                              ? 'bg-emerald-100 text-emerald-800'
                              : pk.state === 'assigned'
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-slate-100 text-slate-700'
                          }`}
                        >
                          {pk.state === 'done' ? 'Hecho / Entregado' : pk.state === 'assigned' ? 'Listo para entrega' : pk.state}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right">
                        {pk.state !== 'done' && (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              handleValidatePicking(pk.id);
                            }}
                            className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold px-3 py-1 rounded-xl transition shadow-xs cursor-pointer"
                          >
                            Validar Entrega
                          </button>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal Crear / Modificar Producto */}
      {productModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white rounded-3xl shadow-2xl max-w-md w-full max-h-[92vh] overflow-y-auto p-5 sm:p-6 border border-slate-100">
            <div className="flex items-center justify-between pb-3 border-b mb-4">
              <div>
                <h3 className="text-lg font-bold text-slate-900">
                  {editingProduct ? 'Modificar Referencia de Stock' : 'Nuevo Lubricante / Filtro'}
                </h3>
                <p className="text-xs text-slate-500">
                  {editingProduct ? `Editando: ${editingProduct.name}` : 'Catálogo de Grupo Soluciones Colombia'}
                </p>
              </div>
              <button
                onClick={() => setProductModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 p-1 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveProduct} className="space-y-4 text-sm">
              <div>
                <label className="block text-xs font-bold uppercase text-slate-600 mb-1">
                  Nombre del Lubricante o Filtro *
                </label>
                <input
                  type="text"
                  required
                  placeholder="Ej. Aceite Motor 15W-40 CI-4 o Filtro P552100"
                  value={productForm.name}
                  onChange={(e) => setProductForm({ ...productForm, name: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 text-xs font-semibold"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold uppercase text-slate-600 mb-1">
                    Código / SKU *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="LUB-15W40 o FLT-P552100"
                    value={productForm.default_code}
                    onChange={(e) => setProductForm({ ...productForm, default_code: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 text-xs font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold uppercase text-slate-600 mb-1">
                    Tipo de Ítem
                  </label>
                  <select
                    value={productForm.type}
                    onChange={(e) => setProductForm({ ...productForm, type: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 text-xs font-medium"
                  >
                    <option value="product">Lubricante / Filtro Físico</option>
                    <option value="service">Servicio Técnico</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-bold uppercase text-slate-600 mb-1">
                    Costo Adquisición (COP $)
                  </label>
                  <input
                    type="number"
                    step="1"
                    value={productForm.standard_price}
                    onChange={(e) => {
                      const cost = parseFloat(e.target.value) || 0;
                      const currentMargin = productForm.margin_percent !== undefined ? productForm.margin_percent : (cost > 0 && productForm.list_price > 0 ? Math.round(((productForm.list_price - cost) / cost) * 100 * 10) / 10 : 0);
                      const newPrice = cost > 0 && currentMargin > 0 ? Math.round(cost * (1 + currentMargin / 100)) : productForm.list_price;
                      setProductForm({ ...productForm, standard_price: cost, list_price: newPrice, margin_percent: currentMargin });
                    }}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 text-xs font-medium text-slate-700"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold uppercase text-slate-600 mb-1">
                    % Margen Ganancia
                  </label>
                  <div className="relative">
                    <input
                      type="number"
                      step="0.5"
                      value={productForm.margin_percent !== undefined ? productForm.margin_percent : (productForm.standard_price > 0 && productForm.list_price > 0 ? Math.round(((productForm.list_price - productForm.standard_price) / productForm.standard_price) * 100 * 10) / 10 : 0)}
                      onChange={(e) => {
                        const margin = parseFloat(e.target.value) || 0;
                        const cost = parseFloat(productForm.standard_price) || 0;
                        const newPrice = cost > 0 ? Math.round(cost * (1 + margin / 100)) : productForm.list_price;
                        setProductForm({ ...productForm, margin_percent: margin, list_price: newPrice });
                      }}
                      className="w-full px-3 py-2 pr-6 bg-emerald-50/40 border border-emerald-300 rounded-xl focus:bg-white focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600 text-xs font-bold text-emerald-800"
                    />
                    <span className="absolute right-2.5 top-2 text-xs font-bold text-slate-400 pointer-events-none">%</span>
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-bold uppercase text-slate-600 mb-1">
                    Precio Venta (COP $) *
                  </label>
                  <input
                    type="number"
                    step="1"
                    required
                    value={productForm.list_price}
                    onChange={(e) => {
                      const price = parseFloat(e.target.value) || 0;
                      const cost = parseFloat(productForm.standard_price) || 0;
                      const margin = cost > 0 ? Math.round(((price - cost) / cost) * 100 * 10) / 10 : 0;
                      setProductForm({ ...productForm, list_price: price, margin_percent: margin });
                    }}
                    className="w-full px-3 py-2 bg-blue-50/30 border border-blue-300 rounded-xl focus:bg-white focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 text-xs font-black text-blue-900"
                  />
                </div>
              </div>

              {productForm.type === 'product' && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold uppercase text-blue-700 mb-1">
                      {editingProduct ? 'Stock Disponible (Ajuste)' : 'Stock Inicial'}
                    </label>
                    <input
                      type="number"
                      step="any"
                      value={productForm.initial_qty}
                      onChange={(e) => setProductForm({ ...productForm, initial_qty: parseFloat(e.target.value) || 0 })}
                      className="w-full px-3 py-2 bg-blue-50/50 border border-blue-300 rounded-xl focus:bg-white focus:ring-2 focus:ring-blue-600 text-xs font-black text-blue-900"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold uppercase text-slate-600 mb-1">
                      Presentación / Envase *
                    </label>
                    <div className="space-y-1.5">
                      <select
                        value={[
                          'Tambor (55 Gal)',
                          'Balde (5 Gal)',
                          'Garrafa (1 Gal)',
                          'Caja (12 Cuartos)',
                          'Caja (24 Und)',
                          'Balde (35 lb)',
                          'Cuarto (946 ml)',
                          'Unidades',
                          'Servicio'
                        ].includes(productForm.uom_name) ? productForm.uom_name : 'custom'}
                        onChange={(e) => {
                          if (e.target.value !== 'custom') {
                            setProductForm({ ...productForm, uom_name: e.target.value });
                          } else {
                            setProductForm({ ...productForm, uom_name: '' });
                          }
                        }}
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 text-xs font-bold text-slate-800 cursor-pointer"
                      >
                        <option value="Tambor (55 Gal)">🛢️ Tambor (55 Gal / 208 Litros)</option>
                        <option value="Balde (5 Gal)">🪣 Balde / Cuñete (5 Gal / 19 Litros)</option>
                        <option value="Garrafa (1 Gal)">🧴 Garrafa (1 Galón / 3.785 L)</option>
                        <option value="Caja (12 Cuartos)">📦 Caja x 12 Cuartos (946 ml)</option>
                        <option value="Caja (24 Und)">📦 Caja x 24 Unidades</option>
                        <option value="Balde (35 lb)">🪣 Balde Grasa (35 lb / 16 kg)</option>
                        <option value="Cuarto (946 ml)">🧴 Cuarto de Galón (946 ml)</option>
                        <option value="Unidades">⚙️ Unidad / Pieza (Filtro)</option>
                        <option value="Servicio">🔧 Servicio Técnico</option>
                        <option value="custom">✏️ Otra presentación (personalizada)...</option>
                      </select>

                      {![
                        'Tambor (55 Gal)',
                        'Balde (5 Gal)',
                        'Garrafa (1 Gal)',
                        'Caja (12 Cuartos)',
                        'Caja (24 Und)',
                        'Balde (35 lb)',
                        'Cuarto (946 ml)',
                        'Unidades',
                        'Servicio'
                      ].includes(productForm.uom_name) && (
                        <input
                          type="text"
                          placeholder="Escribe la presentación (ej. Caneca 55 Gal)"
                          value={productForm.uom_name}
                          onChange={(e) => setProductForm({ ...productForm, uom_name: e.target.value })}
                          className="w-full px-3 py-1.5 bg-blue-50/40 border border-blue-300 rounded-lg text-xs font-semibold focus:bg-white"
                          autoFocus
                        />
                      )}
                    </div>
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-bold uppercase text-slate-600 mb-1">
                  IVA por Defecto al Facturar / Cotizar (DIAN) *
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { value: 0, label: '0% Sin IVA', sub: 'Lubricantes / Excluido' },
                    { value: 19, label: '19% IVA', sub: 'Filtros / Repuestos / Serv.' },
                    { value: 5, label: '5% IVA', sub: 'Tarifa reducida' },
                  ].map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setProductForm({ ...productForm, default_tax_percent: opt.value })}
                      className={`p-2 rounded-xl border text-left transition cursor-pointer ${
                        Number(productForm.default_tax_percent ?? 0) === opt.value
                          ? opt.value === 0
                            ? 'border-emerald-600 bg-emerald-50 text-emerald-900 ring-2 ring-emerald-500/20'
                            : 'border-blue-600 bg-blue-50 text-blue-900 ring-2 ring-blue-500/20'
                          : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-white'
                      }`}
                    >
                      <div className="font-black text-xs">{opt.label}</div>
                      <div className="text-[10px] opacity-80">{opt.sub}</div>
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold uppercase text-slate-600 mb-1">
                  Descripción / Aplicación
                </label>
                <textarea
                  rows={2}
                  placeholder="Especificaciones técnicas, compatibilidad de motores, etc."
                  value={productForm.description}
                  onChange={(e) => setProductForm({ ...productForm, description: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 text-xs"
                />
              </div>

              <div className="flex justify-end space-x-2 pt-3 border-t">
                <button
                  type="button"
                  onClick={() => setProductModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-300 text-slate-600 hover:bg-slate-50 text-xs font-semibold cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingProduct}
                  className="px-5 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold cursor-pointer shadow-md shadow-blue-700/20 transition active:scale-95 flex items-center space-x-1.5"
                >
                  {savingProduct ? (
                    <span>Guardando...</span>
                  ) : (
                    <>
                      <Save className="w-3.5 h-3.5" />
                      <span>{editingProduct ? 'Guardar Cambios' : 'Crear Referencia'}</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Detalle Remisión */}
      {selectedPicking && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white rounded-3xl shadow-2xl max-w-2xl w-full max-h-[92vh] overflow-y-auto p-5 sm:p-6 border border-slate-100">
            <div className="flex items-center justify-between pb-3 border-b mb-4">
              <div>
                <span className="text-xs uppercase font-bold text-slate-400">Remisión de Salida / Despacho</span>
                <h3 className="text-xl font-black text-slate-900">{selectedPicking.name}</h3>
              </div>
              <button
                onClick={() => setSelectedPicking(null)}
                className="text-slate-400 hover:text-slate-600 p-1 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4 bg-slate-50 p-4 rounded-2xl border border-slate-200">
                <div>
                  <span className="text-xs text-slate-400 block font-semibold">Cliente Destinatario</span>
                  <span className="font-bold text-slate-800 text-sm">{selectedPicking.partner?.name || 'Cliente sin nombre'}</span>
                  <span className="text-xs text-slate-500 block">{selectedPicking.partner?.city || 'Bucaramanga'}</span>
                </div>
                <div>
                  <span className="text-xs text-slate-400 block font-semibold">Documento de Venta</span>
                  <span className="font-mono text-xs font-bold text-indigo-700">{selectedPicking.origin || 'Directo'}</span>
                  <span className="text-xs text-slate-500 block">
                    Fecha programada: {new Date(selectedPicking.scheduled_date).toLocaleDateString()}
                  </span>
                </div>
              </div>

              <div>
                <h4 className="text-xs font-bold uppercase text-slate-500 mb-2">Líneas de Movimiento de Almacén</h4>
                <div className="border border-slate-200 rounded-2xl overflow-x-auto">
                  <table className="w-full min-w-[500px] text-left text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold uppercase">
                      <tr>
                        <th className="py-2.5 px-3">Lubricante / Filtro</th>
                        <th className="py-2.5 px-3 text-right">Demanda Inicial</th>
                        <th className="py-2.5 px-3 text-right">Cant. Entregada</th>
                        <th className="py-2.5 px-3 text-center">Estado</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {selectedPicking.move_lines.map((m) => (
                        <tr key={m.id}>
                          <td className="py-2 px-3 font-semibold text-slate-800">{m.name}</td>
                          <td className="py-2 px-3 text-right font-bold">{m.product_uom_qty}</td>
                          <td className="py-2 px-3 text-right font-bold text-emerald-700">{m.quantity_done}</td>
                          <td className="py-2 px-3 text-center">
                            <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                              m.state === 'done' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
                            }`}>
                              {m.state === 'done' ? 'Entregado' : 'Por Despachar'}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="flex items-center justify-between pt-4 border-t border-slate-100">
                <span className="text-xs text-slate-500">
                  Estado actual: <strong className="uppercase text-slate-800">{selectedPicking.state}</strong>
                </span>
                <div className="flex space-x-2">
                  <button
                    type="button"
                    onClick={() => setSelectedPicking(null)}
                    className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-xl cursor-pointer"
                  >
                    Cerrar
                  </button>
                  {selectedPicking.state !== 'done' && (
                    <button
                      type="button"
                      disabled={validating}
                      onClick={() => handleValidatePicking(selectedPicking.id)}
                      className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl shadow-md cursor-pointer transition active:scale-95"
                    >
                      {validating ? 'Validando...' : 'Validar Entrega (Descontar Stock)'}
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      <ImportExcelModal
        open={importModalOpen}
        onClose={() => setImportModalOpen(false)}
        title="Importar productos e inventario"
        description="Carga referencias desde Excel o CSV con detección automática de IVA 0% en lubricantes"
        templatePath="/inventory/products/import-template"
        uploadPath="/inventory/products/import"
        columnsHint="Código, Nombre, Presentación, Precio Venta, Costo, IVA, Stock, Tipo, Descripción"
        onImported={() => fetchProducts()}
      />
    </div>
  );
}
