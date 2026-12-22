import React, { useState, useEffect, useMemo, useRef } from 'react';
import api from '../../api/client';
import ControlPanel from '../../components/ControlPanel';
import ImportExcelModal from '../../components/ImportExcelModal';
import { formatCOP } from '../../utils/format';
import useAutoSync from '../../hooks/useAutoSync';
import {
  X,
  Pencil,
  Trash2,
  Save,
  FileSpreadsheet,
  SlidersHorizontal,
  ChevronDown,
  Sparkles,
} from 'lucide-react';

export function getPresentationBadge(uomName) {
  if (!uomName) {
    return { label: 'Unidad', color: 'bg-slate-50 text-slate-600 border-slate-200' };
  }
  const uomLower = uomName.toLowerCase();
  if (uomLower.includes('tambor') || uomLower.includes('barril') || uomLower.includes('55 gal')) {
    return { label: uomName, color: 'bg-blue-50/70 text-blue-800 border-blue-200/80' };
  }
  if (uomLower.includes('balde') || uomLower.includes('cuñete') || uomLower.includes('5 gal') || uomLower.includes('35 lb')) {
    return { label: uomName, color: 'bg-amber-50/70 text-amber-800 border-amber-200/80' };
  }
  if (uomLower.includes('garrafa') || uomLower.includes('1 gal')) {
    return { label: uomName, color: 'bg-teal-50/70 text-teal-800 border-teal-200/80' };
  }
  if (uomLower.includes('caja')) {
    return { label: uomName, color: 'bg-slate-50 text-slate-700 border-slate-200' };
  }
  if (uomLower.includes('servicio')) {
    return { label: uomName, color: 'bg-emerald-50/70 text-emerald-800 border-emerald-200/80' };
  }
  return { label: uomName, color: 'bg-slate-50 text-slate-700 border-slate-200' };
}

export const COMMERCIAL_PRESENTATIONS = [
  { value: 'Tambor (55 Gal)', label: 'Tambor (55 gal / 208 L)' },
  { value: 'Balde (5 Gal)', label: 'Balde / cuñete (5 gal / 19 L)' },
  { value: 'Balde (35 lb)', label: 'Balde grasa (35 lb / 16 kg)' },
  { value: 'Garrafa (1 Gal)', label: 'Garrafa (1 gal / 3.785 L)' },
  { value: 'Caja (12 Cuartos)', label: 'Caja x 12 cuartos (946 ml)' },
  { value: 'Caja (24 Und)', label: 'Caja x 24 unidades' },
  { value: 'Cuarto (946 ml)', label: 'Cuarto de galón (946 ml)' },
  { value: 'Galón', label: 'Galón' },
  { value: 'Litro', label: 'Litro' },
  { value: 'Unidades', label: 'Unidad / filtro' },
  { value: 'Servicio', label: 'Servicio técnico' },
];

const STOCK_BAR_SCALE = 20;

function StockMeter({ qty, type }) {
  if (type === 'service') {
    return <span className="text-xs text-slate-400">Servicio</span>;
  }
  const value = Number(qty || 0);
  const isOut = value <= 0;
  const isLow = value > 0 && value <= 5;
  const pct = isOut ? 0 : Math.min(100, Math.max(8, Math.round((value / STOCK_BAR_SCALE) * 100)));
  const barColor = isOut ? 'bg-rose-500' : isLow ? 'bg-amber-500' : 'bg-emerald-500';
  const textColor = isOut ? 'text-rose-700' : isLow ? 'text-amber-700' : 'text-slate-900';

  return (
    <div className="flex items-center justify-end gap-2.5">
      <div className="w-16 h-1.5 rounded-full bg-slate-100 overflow-hidden shrink-0" aria-hidden="true">
        <div className={`h-full rounded-full ${barColor}`} style={{ width: `${pct}%` }} />
      </div>
      <span className={`text-xs font-semibold tabular-nums min-w-[2.25rem] text-right ${textColor}`}>
        {value}
      </span>
    </div>
  );
}

function TaxChip({ percent, onClick, stopPropagation = false }) {
  const num = Number(percent ?? 0);
  const cls =
    num === 0
      ? 'bg-emerald-50/80 text-emerald-800 border-emerald-200/80 hover:bg-emerald-100/80'
      : num === 5
      ? 'bg-amber-50/80 text-amber-800 border-amber-200/80 hover:bg-amber-100/80'
      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100';

  return (
    <button
      type="button"
      onClick={(e) => {
        if (stopPropagation) e.stopPropagation();
        onClick();
      }}
      title="Clic para alternar entre Sin IVA (0%) e IVA 19%"
      className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-medium border tabular-nums transition cursor-pointer ${cls}`}
    >
      {num === 0 ? '0% Sin IVA' : `${num}% IVA`}
    </button>
  );
}

export default function InventoryView({ subView = 'products', initialStockFilter = 'all', onHome }) {
  const [currentTab, setCurrentTab] = useState(subView === 'pickings' ? 'pickings' : 'products');
  const [stockFilter, setStockFilter] = useState(initialStockFilter || 'all'); // all | out_of_stock | low_stock | in_stock
  const [taxFilter, setTaxFilter] = useState('all'); // all | exempt | taxed
  const [products, setProducts] = useState([]);
  const [pickings, setPickings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [viewMode, setViewMode] = useState('list');
  const [toolsOpen, setToolsOpen] = useState(false);
  const toolsRef = useRef(null);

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

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (toolsRef.current && !toolsRef.current.contains(e.target)) {
        setToolsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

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
    setToolsOpen(false);
    if (
      !window.confirm(
        '¿Aplicar clasificación automática DIAN?\n• Lubricantes / Aceites / Grasas / Hidráulicos / ATF → 0% Sin IVA\n• Filtros / Repuestos / Servicios → 19% IVA\n\nDespués podrás ajustar cualquier producto manualmente con un clic.'
      )
    ) {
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

  const metrics = useMemo(() => {
    const physical = products.filter((p) => p.type === 'product');
    const out = physical.filter((p) => (p.qty_available || 0) <= 0).length;
    const low = physical.filter((p) => (p.qty_available || 0) > 0 && (p.qty_available || 0) <= 5).length;
    const available = physical.filter((p) => (p.qty_available || 0) > 5).length;
    const exempt = products.filter((p) => Number(p.default_tax_percent ?? 0) === 0).length;
    const taxed = products.filter((p) => Number(p.default_tax_percent ?? 0) > 0).length;
    const totalValue = physical.reduce(
      (sum, p) => sum + Math.max(0, p.qty_available || 0) * (p.standard_price || (p.list_price || 0) * 0.7),
      0
    );
    return {
      all: products.length,
      physical: physical.length,
      out,
      low,
      available,
      exempt,
      taxed,
      totalValue,
    };
  }, [products]);

  const filteredProducts = useMemo(() => {
    return products.filter((p) => {
      if (stockFilter === 'out_of_stock' && !(p.type === 'product' && (p.qty_available || 0) <= 0)) {
        return false;
      }
      if (stockFilter === 'low_stock' && !(p.type === 'product' && (p.qty_available || 0) > 0 && (p.qty_available || 0) <= 5)) {
        return false;
      }
      if (stockFilter === 'in_stock' && !(p.type === 'product' && (p.qty_available || 0) > 5)) {
        return false;
      }
      const tax = Number(p.default_tax_percent ?? 0);
      if (taxFilter === 'exempt' && tax !== 0) return false;
      if (taxFilter === 'taxed' && tax <= 0) return false;
      return true;
    });
  }, [products, stockFilter, taxFilter]);

  const hasActiveFilters = stockFilter !== 'all' || taxFilter !== 'all';

  const presetPresentations = [
    'Tambor (55 Gal)',
    'Balde (5 Gal)',
    'Garrafa (1 Gal)',
    'Caja (12 Cuartos)',
    'Caja (24 Und)',
    'Balde (35 lb)',
    'Cuarto (946 ml)',
    'Unidades',
    'Servicio',
  ];

  return (
    <div className="flex-1 flex flex-col overflow-hidden">
      <ControlPanel
        onHome={onHome}
        breadcrumbs={[
          { label: 'Inventario' },
          { label: currentTab === 'products' ? 'Productos y stock' : 'Remisiones' },
        ]}
        onNew={currentTab === 'products' ? handleOpenNewProduct : null}
        newButtonLabel="Nuevo producto"
        searchTerm={searchTerm}
        onSearchChange={setSearchTerm}
        viewMode={viewMode}
        onViewModeChange={setViewMode}
        showViewSwitcher={currentTab === 'products'}
        extraButtons={
          <div className="flex flex-wrap items-center gap-2">
            {currentTab === 'products' && (
              <div className="relative" ref={toolsRef}>
                <button
                  type="button"
                  onClick={() => setToolsOpen((o) => !o)}
                  disabled={classifyingTax}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium transition cursor-pointer disabled:opacity-50"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5 text-slate-500" />
                  <span>{classifyingTax ? 'Clasificando...' : 'Herramientas'}</span>
                  <ChevronDown className="w-3 h-3 text-slate-400" />
                </button>
                {toolsOpen && (
                  <div className="absolute left-0 top-full mt-1.5 w-64 rounded-lg border border-slate-200 bg-white shadow-lg py-1 z-30">
                    <button
                      type="button"
                      onClick={() => {
                        setToolsOpen(false);
                        setImportModalOpen(true);
                      }}
                      className="w-full px-3 py-2 text-left text-xs text-slate-700 hover:bg-slate-50 flex items-start gap-2.5 cursor-pointer"
                    >
                      <FileSpreadsheet className="w-4 h-4 text-blue-700 mt-0.5 shrink-0" />
                      <div>
                        <div className="font-semibold text-slate-900">Importar desde Excel / CSV</div>
                        <div className="text-[11px] text-slate-500">Carga masiva con plantilla</div>
                      </div>
                    </button>
                    <div className="my-1 border-t border-slate-100" />
                    <button
                      type="button"
                      onClick={handleAutoClassifyTax}
                      className="w-full px-3 py-2 text-left text-xs text-slate-700 hover:bg-slate-50 flex items-start gap-2.5 cursor-pointer"
                    >
                      <Sparkles className="w-4 h-4 text-emerald-700 mt-0.5 shrink-0" />
                      <div>
                        <div className="font-semibold text-slate-900">Auto-IVA lubricantes (0%)</div>
                        <div className="text-[11px] text-slate-500">Aceites en 0%, filtros y servicios en 19%</div>
                      </div>
                    </button>
                  </div>
                )}
              </div>
            )}
            <div className="flex items-center space-x-0.5 bg-slate-100 p-0.5 rounded-lg border border-slate-200/80 text-xs font-medium">
              <button
                type="button"
                onClick={() => setCurrentTab('products')}
                className={`px-2.5 py-1 rounded-md transition cursor-pointer ${
                  currentTab === 'products' ? 'bg-white text-slate-900 shadow-2xs font-semibold' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Productos <span className="text-slate-400 tabular-nums ml-0.5">{products.length}</span>
              </button>
              <button
                type="button"
                onClick={() => setCurrentTab('pickings')}
                className={`px-2.5 py-1 rounded-md transition cursor-pointer ${
                  currentTab === 'pickings' ? 'bg-white text-slate-900 shadow-2xs font-semibold' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Remisiones{' '}
                <span className="text-slate-400 tabular-nums ml-0.5">
                  {pickings.filter((p) => p.state !== 'done').length}
                </span>
              </button>
            </div>
          </div>
        }
      />

      <div className="flex-1 overflow-auto p-4 sm:p-5">
        {loading ? (
          <div className="erp-card p-4 space-y-3" aria-busy="true" aria-label="Cargando inventario">
            {[1, 2, 3, 4, 5, 6].map((n) => (
              <div key={n} className="grid grid-cols-12 gap-3 items-center py-2 border-b border-slate-100 last:border-0">
                <div className="col-span-2 h-4 rounded erp-skeleton" />
                <div className="col-span-4 h-4 rounded erp-skeleton" />
                <div className="col-span-2 h-4 rounded erp-skeleton" />
                <div className="col-span-2 h-4 rounded erp-skeleton" />
                <div className="col-span-2 h-4 rounded erp-skeleton" />
              </div>
            ))}
          </div>
        ) : currentTab === 'products' ? (
          <div className="space-y-3">
            {/* Franja compacta de resumen (hairline 1px) */}
            <div className="erp-card grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-100">
              <div className="px-4 py-3">
                <div className="text-[11px] font-medium text-slate-500">Referencias</div>
                <div className="mt-0.5 text-lg font-semibold text-slate-900 tabular-nums">
                  {metrics.all}
                  <span className="ml-1.5 text-xs font-normal text-slate-400">
                    {metrics.physical} físicas
                  </span>
                </div>
              </div>
              <div className="px-4 py-3">
                <div className="text-[11px] font-medium text-slate-500">Inventario valorizado</div>
                <div className="mt-0.5 text-lg font-semibold text-slate-900 tabular-nums">
                  {formatCOP(Math.round(metrics.totalValue))}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setStockFilter(stockFilter === 'out_of_stock' ? 'all' : 'out_of_stock')}
                className="px-4 py-3 text-left hover:bg-slate-50/80 transition cursor-pointer"
              >
                <div className="text-[11px] font-medium text-slate-500">Agotadas / stock bajo</div>
                <div className="mt-0.5 text-lg font-semibold tabular-nums flex items-baseline gap-2">
                  <span className={metrics.out > 0 ? 'text-rose-700' : 'text-slate-900'}>{metrics.out}</span>
                  <span className="text-xs font-normal text-slate-400">· {metrics.low} bajo (≤ 5)</span>
                </div>
              </button>
              <button
                type="button"
                onClick={() => setTaxFilter(taxFilter === 'exempt' ? 'all' : 'exempt')}
                className="px-4 py-3 text-left hover:bg-slate-50/80 transition cursor-pointer"
              >
                <div className="text-[11px] font-medium text-slate-500">Sin IVA (0% lubricantes)</div>
                <div className="mt-0.5 text-lg font-semibold text-emerald-700 tabular-nums">
                  {metrics.exempt}
                  <span className="ml-1.5 text-xs font-normal text-slate-400">
                    · {metrics.taxed} gravadas
                  </span>
                </div>
              </button>
            </div>

            {/* Contenedor principal de filtros + datos */}
            <div className="erp-card overflow-hidden">
              {/* Barra de filtros integrada */}
              <div className="px-3 sm:px-4 py-2.5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs bg-white">
                <div className="flex flex-wrap items-center gap-1">
                  {[
                    { id: 'all', label: 'Todos', count: metrics.all },
                    { id: 'out_of_stock', label: 'Agotados', count: metrics.out, dot: 'bg-rose-500' },
                    { id: 'low_stock', label: 'Stock bajo', count: metrics.low, dot: 'bg-amber-500' },
                    { id: 'in_stock', label: 'Disponible', count: metrics.available, dot: 'bg-emerald-500' },
                  ].map((opt) => {
                    const active = stockFilter === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setStockFilter(opt.id)}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md font-medium transition cursor-pointer ${
                          active
                            ? 'bg-slate-900 text-white'
                            : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                        }`}
                      >
                        {opt.dot && !active && <span className={`w-1.5 h-1.5 rounded-full ${opt.dot}`} />}
                        <span>{opt.label}</span>
                        <span className={`text-[11px] tabular-nums ${active ? 'text-slate-300' : 'text-slate-400'}`}>
                          {opt.count}
                        </span>
                      </button>
                    );
                  })}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center rounded-md border border-slate-200 p-0.5 bg-slate-50/70">
                    {[
                      { id: 'all', label: 'Todo IVA' },
                      { id: 'exempt', label: '0% Excluido' },
                      { id: 'taxed', label: 'Gravado' },
                    ].map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setTaxFilter(opt.id)}
                        className={`px-2 py-0.5 rounded text-[11px] font-medium transition cursor-pointer ${
                          taxFilter === opt.id
                            ? 'bg-white text-slate-900 shadow-2xs'
                            : 'text-slate-500 hover:text-slate-800'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  {hasActiveFilters && (
                    <button
                      type="button"
                      onClick={() => {
                        setStockFilter('all');
                        setTaxFilter('all');
                      }}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                      <span>Limpiar</span>
                    </button>
                  )}
                </div>
              </div>

              {filteredProducts.length === 0 ? (
                <div className="py-12 px-4 text-center">
                  <p className="text-sm font-medium text-slate-700">No hay referencias para este filtro</p>
                  <p className="text-xs text-slate-400 mt-1">
                    Prueba cambiando los filtros de stock o IVA, o ajusta la búsqueda.
                  </p>
                  {hasActiveFilters && (
                    <button
                      type="button"
                      onClick={() => {
                        setStockFilter('all');
                        setTaxFilter('all');
                      }}
                      className="mt-3 px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      Mostrar todo el inventario
                    </button>
                  )}
                </div>
              ) : viewMode === 'list' ? (
                <>
                  {/* Tabla densa de escritorio */}
                  <div className="hidden md:block overflow-x-auto">
                    <table className="w-full min-w-[760px] text-left text-xs">
                      <thead className="bg-slate-50/70 border-b border-slate-100 text-slate-500 text-[11px] font-medium">
                        <tr>
                          <th className="py-2.5 px-4 w-32">Referencia</th>
                          <th className="py-2.5 px-4">Producto</th>
                          <th className="py-2.5 px-4 w-36">Presentación</th>
                          <th className="py-2.5 px-3 w-28 text-center">IVA</th>
                          <th className="py-2.5 px-4 w-32 text-right">Precio venta</th>
                          <th className="py-2.5 px-4 w-28 text-right">Costo</th>
                          <th className="py-2.5 px-4 w-36 text-right">Stock</th>
                          <th className="py-2.5 px-3 w-20 text-right"></th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {filteredProducts.map((p) => {
                          const badge = getPresentationBadge(p.uom_name);
                          return (
                            <tr
                              key={p.id}
                              onClick={() => handleOpenEditProduct(p)}
                              className="group hover:bg-slate-50/90 transition-colors cursor-pointer"
                            >
                              <td className="py-2.5 px-4 font-mono text-[11px] font-medium text-slate-600">
                                {p.default_code || '—'}
                              </td>
                              <td className="py-2.5 px-4">
                                <div className="font-medium text-slate-900 truncate max-w-md" title={p.name}>
                                  {p.name}
                                </div>
                              </td>
                              <td className="py-2.5 px-4">
                                <span className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-medium border ${badge.color}`}>
                                  {badge.label}
                                </span>
                              </td>
                              <td className="py-2.5 px-3 text-center">
                                <TaxChip
                                  percent={p.default_tax_percent}
                                  stopPropagation
                                  onClick={() => handleQuickToggleTax(p)}
                                />
                              </td>
                              <td className="py-2.5 px-4 text-right font-semibold text-slate-900 tabular-nums">
                                {formatCOP(p.list_price)}
                              </td>
                              <td className="py-2.5 px-4 text-right text-slate-500 tabular-nums">
                                {p.standard_price > 0 ? formatCOP(p.standard_price) : '—'}
                              </td>
                              <td className="py-2.5 px-4 text-right">
                                <StockMeter qty={p.qty_available} type={p.type} />
                              </td>
                              <td className="py-2.5 px-3 text-right">
                                <div className="flex items-center justify-end gap-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleOpenEditProduct(p);
                                    }}
                                    className="p-1 rounded-md text-slate-400 hover:text-blue-700 hover:bg-blue-50 transition cursor-pointer"
                                    title="Editar producto"
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleDeleteProduct(p);
                                    }}
                                    className="p-1 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer"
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

                  {/* Lista apilada en móvil */}
                  <div className="md:hidden divide-y divide-slate-100">
                    {filteredProducts.map((p) => {
                      const badge = getPresentationBadge(p.uom_name);
                      return (
                        <div
                          key={p.id}
                          onClick={() => handleOpenEditProduct(p)}
                          className="p-3.5 hover:bg-slate-50 cursor-pointer space-y-2"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="text-sm font-medium text-slate-900 truncate">{p.name}</div>
                              <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                                {p.default_code || 'Sin SKU'}
                              </div>
                            </div>
                            <span className="text-sm font-semibold text-slate-900 tabular-nums shrink-0">
                              {formatCOP(p.list_price)}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className={`px-2 py-0.5 rounded-md text-[11px] font-medium border ${badge.color}`}>
                                {badge.label}
                              </span>
                              <TaxChip
                                percent={p.default_tax_percent}
                                stopPropagation
                                onClick={() => handleQuickToggleTax(p)}
                              />
                            </div>
                            <StockMeter qty={p.qty_available} type={p.type} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </>
              ) : (
                /* Vista tarjetas secundaria (limpia y sobria) */
                <div className="p-3.5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3 bg-slate-50/40">
                  {filteredProducts.map((p) => {
                    const badge = getPresentationBadge(p.uom_name);
                    return (
                      <div
                        key={p.id}
                        onClick={() => handleOpenEditProduct(p)}
                        className="group bg-white rounded-lg border border-slate-200 hover:border-slate-300 p-3.5 flex flex-col justify-between gap-3 transition cursor-pointer"
                      >
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-mono font-medium text-slate-500 truncate">
                              {p.default_code || 'Sin SKU'}
                            </span>
                            <TaxChip
                              percent={p.default_tax_percent}
                              stopPropagation
                              onClick={() => handleQuickToggleTax(p)}
                            />
                          </div>
                          <h4 className="text-sm font-medium text-slate-900 leading-snug line-clamp-2" title={p.name}>
                            {p.name}
                          </h4>
                          <span className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-medium border ${badge.color}`}>
                            {badge.label}
                          </span>
                        </div>

                        <div className="pt-2.5 border-t border-slate-100 flex items-end justify-between gap-2">
                          <div>
                            <div className="text-sm font-semibold text-slate-900 tabular-nums">
                              {formatCOP(p.list_price)}
                            </div>
                            {p.standard_price > 0 && (
                              <div className="text-[11px] text-slate-400 tabular-nums">
                                Costo {formatCOP(p.standard_price)}
                              </div>
                            )}
                          </div>
                          <StockMeter qty={p.qty_available} type={p.type} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Pie discreto con conteo mostrado */}
              {filteredProducts.length > 0 && (
                <div className="px-4 py-2 border-t border-slate-100 bg-slate-50/50 text-[11px] text-slate-500 flex items-center justify-between">
                  <span className="tabular-nums">
                    Mostrando {filteredProducts.length} de {products.length} referencias
                  </span>
                  <span className="hidden sm:inline text-slate-400">
                    Clic en una fila para editar · clic en IVA para alternar 0% / 19%
                  </span>
                </div>
              )}
            </div>
          </div>
        ) : (
          /* VISTA REMISIONES / PICKINGS */
          <div className="erp-card overflow-x-auto">
            <table className="w-full min-w-[650px] text-left text-xs">
              <thead className="bg-slate-50/70 border-b border-slate-100 text-slate-500 text-[11px] font-medium">
                <tr>
                  <th className="py-2.5 px-4">N° remisión</th>
                  <th className="py-2.5 px-4">Contacto / destinatario</th>
                  <th className="py-2.5 px-4">Documento origen</th>
                  <th className="py-2.5 px-4">Fecha prevista</th>
                  <th className="py-2.5 px-4">Estado</th>
                  <th className="py-2.5 px-4 text-right">Acción</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pickings.length === 0 ? (
                  <tr>
                    <td colSpan="6" className="py-10 text-center text-slate-400">
                      No hay remisiones registradas. Se crean automáticamente al confirmar pedidos de venta.
                    </td>
                  </tr>
                ) : (
                  pickings.map((pk) => (
                    <tr
                      key={pk.id}
                      onClick={() => setSelectedPicking(pk)}
                      className="hover:bg-slate-50 cursor-pointer transition-colors"
                    >
                      <td className="py-2.5 px-4 font-mono font-semibold text-blue-700">{pk.name}</td>
                      <td className="py-2.5 px-4 text-slate-800 font-medium">{pk.partner?.name || 'Cliente sin nombre'}</td>
                      <td className="py-2.5 px-4 font-mono text-xs text-slate-600">{pk.origin || '—'}</td>
                      <td className="py-2.5 px-4 text-xs text-slate-500 tabular-nums">
                        {new Date(pk.scheduled_date).toLocaleDateString()}
                      </td>
                      <td className="py-2.5 px-4">
                        <span
                          className={`text-[11px] font-medium px-2 py-0.5 rounded-md border ${
                            pk.state === 'done'
                              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                              : pk.state === 'assigned'
                              ? 'bg-amber-50 text-amber-800 border-amber-200'
                              : 'bg-slate-50 text-slate-700 border-slate-200'
                          }`}
                        >
                          {pk.state === 'done' ? 'Entregado' : pk.state === 'assigned' ? 'Listo para entrega' : pk.state}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        {pk.state !== 'done' && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleValidatePicking(pk.id);
                            }}
                            className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium px-3 py-1 rounded-md transition cursor-pointer"
                          >
                            Validar entrega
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
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white rounded-xl shadow-xl max-w-lg w-full max-h-[92vh] overflow-y-auto p-5 border border-slate-200">
            <div className="flex items-start justify-between pb-3 border-b border-slate-100 mb-4">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  {editingProduct ? 'Editar referencia' : 'Nuevo producto'}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {editingProduct ? editingProduct.name : 'Agrega un lubricante, filtro o servicio al catálogo'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setProductModalOpen(false)}
                className="text-slate-400 hover:text-slate-700 p-1 rounded-md hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveProduct} className="space-y-4 text-xs">
              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  Nombre del producto o filtro *
                </label>
                <input
                  type="text"
                  required
                  placeholder="Ej. Aceite motor 15W-40 CI-4 o Filtro P552100"
                  value={productForm.name}
                  onChange={(e) => setProductForm({ ...productForm, name: e.target.value })}
                  className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 text-xs"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Código / SKU *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="LUB-15W40"
                    value={productForm.default_code}
                    onChange={(e) => setProductForm({ ...productForm, default_code: e.target.value })}
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Tipo de ítem
                  </label>
                  <select
                    value={productForm.type}
                    onChange={(e) => setProductForm({ ...productForm, type: e.target.value })}
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 text-xs"
                  >
                    <option value="product">Producto físico</option>
                    <option value="service">Servicio técnico</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Costo (COP)
                  </label>
                  <input
                    type="number"
                    step="1"
                    value={productForm.standard_price}
                    onChange={(e) => {
                      const cost = parseFloat(e.target.value) || 0;
                      const currentMargin =
                        productForm.margin_percent !== undefined
                          ? productForm.margin_percent
                          : cost > 0 && productForm.list_price > 0
                          ? Math.round(((productForm.list_price - cost) / cost) * 100 * 10) / 10
                          : 0;
                      const newPrice =
                        cost > 0 && currentMargin > 0
                          ? Math.round(cost * (1 + currentMargin / 100))
                          : productForm.list_price;
                      setProductForm({
                        ...productForm,
                        standard_price: cost,
                        list_price: newPrice,
                        margin_percent: currentMargin,
                      });
                    }}
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 text-xs tabular-nums"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Margen (%)
                  </label>
                  <div className="relative">
                    <input
                      type="number"
                      step="0.5"
                      value={
                        productForm.margin_percent !== undefined
                          ? productForm.margin_percent
                          : productForm.standard_price > 0 && productForm.list_price > 0
                          ? Math.round(((productForm.list_price - productForm.standard_price) / productForm.standard_price) * 100 * 10) / 10
                          : 0
                      }
                      onChange={(e) => {
                        const margin = parseFloat(e.target.value) || 0;
                        const cost = parseFloat(productForm.standard_price) || 0;
                        const newPrice =
                          cost > 0 ? Math.round(cost * (1 + margin / 100)) : productForm.list_price;
                        setProductForm({ ...productForm, margin_percent: margin, list_price: newPrice });
                      }}
                      className="w-full px-3 py-2 pr-6 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600 text-xs tabular-nums text-emerald-800"
                    />
                    <span className="absolute right-2.5 top-2 text-xs text-slate-400 pointer-events-none">%</span>
                  </div>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Precio venta (COP) *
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
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 text-xs font-semibold tabular-nums text-slate-900"
                  />
                </div>
              </div>

              {productForm.type === 'product' && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">
                      {editingProduct ? 'Stock actual (ajuste)' : 'Stock inicial'}
                    </label>
                    <input
                      type="number"
                      step="any"
                      value={productForm.initial_qty}
                      onChange={(e) =>
                        setProductForm({ ...productForm, initial_qty: parseFloat(e.target.value) || 0 })
                      }
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 text-xs font-semibold tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">
                      Presentación *
                    </label>
                    <div className="space-y-1.5">
                      <select
                        value={presetPresentations.includes(productForm.uom_name) ? productForm.uom_name : 'custom'}
                        onChange={(e) => {
                          if (e.target.value !== 'custom') {
                            setProductForm({ ...productForm, uom_name: e.target.value });
                          } else {
                            setProductForm({ ...productForm, uom_name: '' });
                          }
                        }}
                        className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 text-xs cursor-pointer"
                      >
                        <option value="Tambor (55 Gal)">Tambor (55 gal / 208 L)</option>
                        <option value="Balde (5 Gal)">Balde / cuñete (5 gal / 19 L)</option>
                        <option value="Garrafa (1 Gal)">Garrafa (1 gal / 3.785 L)</option>
                        <option value="Caja (12 Cuartos)">Caja x 12 cuartos (946 ml)</option>
                        <option value="Caja (24 Und)">Caja x 24 unidades</option>
                        <option value="Balde (35 lb)">Balde grasa (35 lb / 16 kg)</option>
                        <option value="Cuarto (946 ml)">Cuarto de galón (946 ml)</option>
                        <option value="Unidades">Unidad / pieza (filtro)</option>
                        <option value="Servicio">Servicio técnico</option>
                        <option value="custom">Otra presentación...</option>
                      </select>

                      {!presetPresentations.includes(productForm.uom_name) && (
                        <input
                          type="text"
                          placeholder="Ej. Caneca 55 gal"
                          value={productForm.uom_name}
                          onChange={(e) => setProductForm({ ...productForm, uom_name: e.target.value })}
                          className="w-full px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs focus:bg-white focus:outline-none focus:border-blue-600"
                          autoFocus
                        />
                      )}
                    </div>
                  </div>
                </div>
              )}

              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  IVA por defecto (DIAN) *
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { value: 0, label: '0% Sin IVA', sub: 'Lubricantes' },
                    { value: 19, label: '19% IVA', sub: 'Filtros y servicios' },
                    { value: 5, label: '5% IVA', sub: 'Tarifa reducida' },
                  ].map((opt) => {
                    const selected = Number(productForm.default_tax_percent ?? 0) === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setProductForm({ ...productForm, default_tax_percent: opt.value })}
                        className={`px-2.5 py-2 rounded-lg border text-left transition cursor-pointer ${
                          selected
                            ? opt.value === 0
                              ? 'border-emerald-600 bg-emerald-50 text-emerald-900'
                              : 'border-blue-600 bg-blue-50 text-blue-900'
                            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        <div className="font-semibold text-xs">{opt.label}</div>
                        <div className="text-[11px] opacity-75">{opt.sub}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  Descripción o aplicación
                </label>
                <textarea
                  rows={2}
                  placeholder="Opcional: especificaciones técnicas o compatibilidad"
                  value={productForm.description}
                  onChange={(e) => setProductForm({ ...productForm, description: e.target.value })}
                  className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 text-xs"
                />
              </div>

              <div className="flex items-center justify-between pt-3 border-t border-slate-100">
                <div>
                  {editingProduct && (
                    <button
                      type="button"
                      onClick={() => {
                        setProductModalOpen(false);
                        handleDeleteProduct(editingProduct);
                      }}
                      className="px-2.5 py-1.5 rounded-lg text-rose-600 hover:bg-rose-50 text-xs font-medium transition cursor-pointer"
                    >
                      Eliminar
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setProductModalOpen(false)}
                    className="px-3.5 py-2 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 text-xs font-medium cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={savingProduct}
                    className="px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-medium cursor-pointer transition flex items-center gap-1.5 disabled:opacity-60"
                  >
                    {savingProduct ? (
                      <span>Guardando...</span>
                    ) : (
                      <>
                        <Save className="w-3.5 h-3.5" />
                        <span>{editingProduct ? 'Guardar cambios' : 'Crear producto'}</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Detalle Remisión */}
      {selectedPicking && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white rounded-xl shadow-xl max-w-2xl w-full max-h-[92vh] overflow-y-auto p-5 border border-slate-200">
            <div className="flex items-start justify-between pb-3 border-b border-slate-100 mb-4">
              <div>
                <span className="text-[11px] font-medium text-slate-500">Remisión de salida</span>
                <h3 className="text-lg font-semibold text-slate-900 font-mono">{selectedPicking.name}</h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedPicking(null)}
                className="text-slate-400 hover:text-slate-700 p-1 rounded-md hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-slate-50/80 p-3.5 rounded-lg border border-slate-200/80 text-xs">
                <div>
                  <span className="text-slate-500 block">Cliente destinatario</span>
                  <span className="font-semibold text-slate-900 text-sm">
                    {selectedPicking.partner?.name || 'Cliente sin nombre'}
                  </span>
                  <span className="text-slate-500 block">{selectedPicking.partner?.city || 'Bucaramanga'}</span>
                </div>
                <div>
                  <span className="text-slate-500 block">Documento origen</span>
                  <span className="font-mono font-semibold text-slate-800">
                    {selectedPicking.origin || 'Directo'}
                  </span>
                  <span className="text-slate-500 block mt-0.5 tabular-nums">
                    Fecha: {new Date(selectedPicking.scheduled_date).toLocaleDateString()}
                  </span>
                </div>
              </div>

              <div>
                <h4 className="text-xs font-medium text-slate-600 mb-2">Líneas de movimiento</h4>
                <div className="border border-slate-200 rounded-lg overflow-x-auto">
                  <table className="w-full min-w-[480px] text-left text-xs">
                    <thead className="bg-slate-50/70 border-b border-slate-200 text-slate-500 text-[11px] font-medium">
                      <tr>
                        <th className="py-2 px-3">Producto</th>
                        <th className="py-2 px-3 text-right">Demanda</th>
                        <th className="py-2 px-3 text-right">Entregado</th>
                        <th className="py-2 px-3 text-center">Estado</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {selectedPicking.move_lines.map((m) => (
                        <tr key={m.id}>
                          <td className="py-2 px-3 font-medium text-slate-800">{m.name}</td>
                          <td className="py-2 px-3 text-right tabular-nums">{m.product_uom_qty}</td>
                          <td className="py-2 px-3 text-right font-semibold tabular-nums text-emerald-700">
                            {m.quantity_done}
                          </td>
                          <td className="py-2 px-3 text-center">
                            <span
                              className={`text-[11px] font-medium px-2 py-0.5 rounded-md border ${
                                m.state === 'done'
                                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                  : 'bg-amber-50 text-amber-800 border-amber-200'
                              }`}
                            >
                              {m.state === 'done' ? 'Entregado' : 'Por despachar'}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="flex items-center justify-between pt-3 border-t border-slate-100 text-xs">
                <span className="text-slate-500">
                  Estado: <strong className="text-slate-800">{selectedPicking.state === 'done' ? 'Entregado' : selectedPicking.state}</strong>
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedPicking(null)}
                    className="px-3.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-lg cursor-pointer"
                  >
                    Cerrar
                  </button>
                  {selectedPicking.state !== 'done' && (
                    <button
                      type="button"
                      disabled={validating}
                      onClick={() => handleValidatePicking(selectedPicking.id)}
                      className="px-4 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium rounded-lg cursor-pointer transition disabled:opacity-60"
                    >
                      {validating ? 'Validando...' : 'Validar entrega'}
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
