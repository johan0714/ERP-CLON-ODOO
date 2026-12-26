import React, { useState, useEffect, useMemo, useRef } from 'react';
import api, { getCached, withAuthToken } from '../../api/client';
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
  ChevronUp,
  ArrowUpDown,
  Sparkles,
  Download,
} from 'lucide-react';

export function getPresentationBadge(uomName) {
  if (!uomName) {
    return { label: 'Unidad', color: 'bg-slate-50 text-slate-600 border-slate-200' };
  }
  return { label: uomName, color: 'bg-slate-50 text-slate-600 border-slate-200' };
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

const PRESET_PRESENTATIONS = [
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

function StockText({ qty, type }) {
  if (type === 'service') {
    return <span className="text-xs text-slate-400">Servicio</span>;
  }
  const value = Number(qty || 0);
  if (value <= 0) {
    return <span className="text-xs font-semibold text-rose-700 tabular-nums">0 · Agotado</span>;
  }
  if (value <= 5) {
    return <span className="text-xs font-semibold text-amber-700 tabular-nums">{value} · Bajo</span>;
  }
  return <span className="text-xs font-medium text-slate-700 tabular-nums">{value}</span>;
}

function TaxLabel({ percent, onClick, stopPropagation = false }) {
  const num = Number(percent ?? 0);
  return (
    <button
      type="button"
      onClick={(e) => {
        if (stopPropagation) e.stopPropagation();
        onClick();
      }}
      title="Clic para alternar entre Sin IVA (0%) e IVA 19%"
      className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-medium border tabular-nums transition cursor-pointer ${
        num === 0
          ? 'bg-white text-slate-700 border-slate-300 hover:border-[#0f5f73] hover:text-[#0f5f73]'
          : 'bg-slate-50 text-slate-600 border-slate-200 hover:border-[#0f5f73] hover:text-[#0f5f73]'
      }`}
    >
      {num === 0 ? '0% Excluido' : `${num}% IVA`}
    </button>
  );
}

function SortIcon({ field, sortConfig }) {
  const active = sortConfig.field === field;
  return (
    <ArrowUpDown
      className={`w-3 h-3 shrink-0 ${active ? 'text-[#0f5f73]' : 'text-slate-300'}`}
    />
  );
}

export default function InventoryView({ subView = 'products', initialStockFilter = 'all', onHome }) {
  const [currentTab, setCurrentTab] = useState(subView === 'pickings' ? 'pickings' : 'products');
  const [stockFilter, setStockFilter] = useState(initialStockFilter || 'all'); // all | out_of_stock | low_stock | in_stock
  const [taxFilter, setTaxFilter] = useState('all'); // all | exempt | taxed
  const [colNameFilter, setColNameFilter] = useState('');
  const [colPresentationFilter, setColPresentationFilter] = useState('all');
  const [sortConfig, setSortConfig] = useState({ field: 'name', dir: 'asc' });

  const [products, setProducts] = useState([]);
  const [pickings, setPickings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [viewMode, setViewMode] = useState('list');
  const [toolsOpen, setToolsOpen] = useState(false);
  const toolsRef = useRef(null);

  // Fila expandible de edición en línea
  const [expandedId, setExpandedId] = useState(null);
  const [inlineForm, setInlineForm] = useState(null);
  const [savingInline, setSavingInline] = useState(false);

  // Modal Product (solo para crear nuevo o editar desde vista tarjetas)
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
    { intervalMs: 12000, enabled: !productModalOpen && expandedId === null }
  );

  const fetchProducts = async (silent = false) => {
    const params = { search: searchTerm || undefined };
    const cached = getCached('/inventory/products', params);
    if (Array.isArray(cached) && !silent) {
      setProducts(cached);
      setLoading(false);
    }
    try {
      if (!silent && !Array.isArray(cached)) setLoading(true);
      const res = await api.get('/inventory/products', { params });
      setProducts(res.data);
    } catch (err) {
      console.error(err);
    } finally {
      if (!silent) setLoading(false);
    }
  };

  const fetchPickings = async (silent = false) => {
    const cached = getCached('/inventory/pickings');
    if (Array.isArray(cached) && !silent) {
      setPickings(cached);
      setLoading(false);
    }
    try {
      if (!silent && !Array.isArray(cached)) setLoading(true);
      const res = await api.get('/inventory/pickings');
      setPickings(res.data);
    } catch (err) {
      console.error(err);
    } finally {
      if (!silent) setLoading(false);
    }
  };

  const toggleSort = (field) => {
    setSortConfig((prev) => ({
      field,
      dir: prev.field === field && prev.dir === 'asc' ? 'desc' : 'asc',
    }));
  };

  const handleToggleExpand = (p) => {
    if (expandedId === p.id) {
      setExpandedId(null);
      setInlineForm(null);
      return;
    }
    const cost = Number(p.standard_price || 0);
    const price = Number(p.list_price || 0);
    const margin = cost > 0 && price > 0 ? Math.round(((price - cost) / cost) * 100 * 10) / 10 : 0;
    setExpandedId(p.id);
    setInlineForm({
      name: p.name || '',
      default_code: p.default_code || '',
      type: p.type || 'product',
      list_price: price,
      standard_price: cost,
      margin_percent: margin,
      qty_available: p.qty_available !== undefined ? p.qty_available : 0,
      uom_name: p.uom_name || 'Balde (5 Gal)',
      default_tax_percent:
        p.default_tax_percent !== undefined && p.default_tax_percent !== null ? Number(p.default_tax_percent) : 0,
      description: p.description || '',
    });
  };

  const handleSaveInline = async (p) => {
    if (!inlineForm) return;
    try {
      setSavingInline(true);
      const payload = {
        name: inlineForm.name,
        default_code: inlineForm.default_code,
        type: inlineForm.type,
        list_price: Number(inlineForm.list_price || 0),
        standard_price: Number(inlineForm.standard_price || 0),
        qty_available: Number(inlineForm.qty_available || 0),
        uom_name: inlineForm.uom_name,
        default_tax_percent: Number(inlineForm.default_tax_percent ?? 0),
        description: inlineForm.description,
      };
      await api.put(`/inventory/products/${p.id}`, payload);
      setProducts((prev) => prev.map((item) => (item.id === p.id ? { ...item, ...payload } : item)));
      setExpandedId(null);
      setInlineForm(null);
    } catch (err) {
      alert('Error al guardar cambios: ' + (err.response?.data?.detail || err.message));
    } finally {
      setSavingInline(false);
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
      if (expandedId === p.id && inlineForm) {
        setInlineForm((f) => ({ ...f, default_tax_percent: nextTax }));
      }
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
      if (expandedId === p.id) {
        setExpandedId(null);
        setInlineForm(null);
      }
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

  const presentations = useMemo(() => {
    const set = new Set();
    products.forEach((p) => {
      if (p.uom_name) set.add(p.uom_name);
    });
    return Array.from(set).sort();
  }, [products]);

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
    return { all: products.length, physical: physical.length, out, low, available, exempt, taxed, totalValue };
  }, [products]);

  const filteredProducts = useMemo(() => {
    const nameQ = colNameFilter.trim().toLowerCase();
    const list = products.filter((p) => {
      if (nameQ) {
        const hay = `${p.name || ''} ${p.default_code || ''}`.toLowerCase();
        if (!hay.includes(nameQ)) return false;
      }
      if (colPresentationFilter !== 'all' && (p.uom_name || '') !== colPresentationFilter) return false;
      if (stockFilter === 'out_of_stock' && !(p.type === 'product' && (p.qty_available || 0) <= 0)) return false;
      if (stockFilter === 'low_stock' && !(p.type === 'product' && (p.qty_available || 0) > 0 && (p.qty_available || 0) <= 5)) return false;
      if (stockFilter === 'in_stock' && !(p.type === 'product' && (p.qty_available || 0) > 5)) return false;
      const tax = Number(p.default_tax_percent ?? 0);
      if (taxFilter === 'exempt' && tax !== 0) return false;
      if (taxFilter === 'taxed' && tax <= 0) return false;
      return true;
    });

    const dir = sortConfig.dir === 'asc' ? 1 : -1;
    return [...list].sort((a, b) => {
      const f = sortConfig.field;
      if (f === 'list_price' || f === 'standard_price' || f === 'qty_available') {
        return (Number(a[f] || 0) - Number(b[f] || 0)) * dir;
      }
      return String(a[f] || '').localeCompare(String(b[f] || ''), 'es') * dir;
    });
  }, [products, colNameFilter, colPresentationFilter, stockFilter, taxFilter, sortConfig]);

  const hasActiveFilters =
    stockFilter !== 'all' || taxFilter !== 'all' || colNameFilter.trim() !== '' || colPresentationFilter !== 'all';

  const clearAllFilters = () => {
    setStockFilter('all');
    setTaxFilter('all');
    setColNameFilter('');
    setColPresentationFilter('all');
  };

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
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium transition cursor-pointer disabled:opacity-50"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5 text-slate-500" />
                  <span>{classifyingTax ? 'Clasificando...' : 'Herramientas'}</span>
                  <ChevronDown className="w-3 h-3 text-slate-400" />
                </button>
                {toolsOpen && (
                  <div className="absolute left-0 top-full mt-1.5 w-64 rounded-md border border-slate-200 bg-white shadow-lg py-1 z-30">
                    <a
                      href={withAuthToken('/inventory/products/export')}
                      onClick={() => setToolsOpen(false)}
                      className="w-full px-3 py-2 text-left text-xs text-slate-700 hover:bg-slate-50 flex items-start gap-2.5 cursor-pointer"
                    >
                      <Download className="w-4 h-4 text-[#0f5f73] mt-0.5 shrink-0" />
                      <div>
                        <div className="font-semibold text-slate-900">Exportar inventario (.xlsx)</div>
                        <div className="text-[11px] text-slate-500">Descarga tus {products.length} referencias reales</div>
                      </div>
                    </a>
                    <div className="my-1 border-t border-slate-100" />
                    <button
                      type="button"
                      onClick={() => {
                        setToolsOpen(false);
                        setImportModalOpen(true);
                      }}
                      className="w-full px-3 py-2 text-left text-xs text-slate-700 hover:bg-slate-50 flex items-start gap-2.5 cursor-pointer"
                    >
                      <FileSpreadsheet className="w-4 h-4 text-slate-600 mt-0.5 shrink-0" />
                      <div>
                        <div className="font-semibold text-slate-900">Importar desde Excel / CSV</div>
                        <div className="text-[11px] text-slate-500">Carga masiva (usa plantilla de ejemplo)</div>
                      </div>
                    </button>
                    <div className="my-1 border-t border-slate-100" />
                    <button
                      type="button"
                      onClick={handleAutoClassifyTax}
                      className="w-full px-3 py-2 text-left text-xs text-slate-700 hover:bg-slate-50 flex items-start gap-2.5 cursor-pointer"
                    >
                      <Sparkles className="w-4 h-4 text-slate-600 mt-0.5 shrink-0" />
                      <div>
                        <div className="font-semibold text-slate-900">Auto-IVA lubricantes (0%)</div>
                        <div className="text-[11px] text-slate-500">Aceites en 0%, filtros y servicios en 19%</div>
                      </div>
                    </button>
                  </div>
                )}
              </div>
            )}
            <div className="flex items-center space-x-0.5 bg-slate-100 p-0.5 rounded-md border border-slate-200 text-xs font-medium">
              <button
                type="button"
                onClick={() => setCurrentTab('products')}
                className={`px-2.5 py-1 rounded transition cursor-pointer ${
                  currentTab === 'products' ? 'bg-white text-slate-900 shadow-2xs font-semibold' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Productos <span className="text-slate-400 tabular-nums ml-0.5">{products.length}</span>
              </button>
              <button
                type="button"
                onClick={() => setCurrentTab('pickings')}
                className={`px-2.5 py-1 rounded transition cursor-pointer ${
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
                <div className="col-span-4 h-4 rounded erp-skeleton" />
                <div className="col-span-2 h-4 rounded erp-skeleton" />
                <div className="col-span-2 h-4 rounded erp-skeleton" />
                <div className="col-span-2 h-4 rounded erp-skeleton" />
                <div className="col-span-2 h-4 rounded erp-skeleton" />
              </div>
            ))}
          </div>
        ) : currentTab === 'products' ? (
          <div className="space-y-3">
            {/* Resumen horizontal sobrio */}
            <div className="erp-card grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-100">
              <div className="px-4 py-2.5">
                <div className="text-[11px] text-slate-500">Referencias</div>
                <div className="mt-0.5 text-base font-semibold text-slate-900 tabular-nums">
                  {metrics.all}{' '}
                  <span className="text-xs font-normal text-slate-400">({metrics.physical} físicas)</span>
                </div>
              </div>
              <div className="px-4 py-2.5">
                <div className="text-[11px] text-slate-500">Inventario valorizado</div>
                <div className="mt-0.5 text-base font-semibold text-slate-900 tabular-nums">
                  {formatCOP(Math.round(metrics.totalValue))}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setStockFilter(stockFilter === 'out_of_stock' ? 'all' : 'out_of_stock')}
                className="px-4 py-2.5 text-left hover:bg-slate-50/70 transition cursor-pointer"
              >
                <div className="text-[11px] text-slate-500">Agotadas / bajo stock</div>
                <div className="mt-0.5 text-base font-semibold tabular-nums">
                  <span className={metrics.out > 0 ? 'text-rose-700' : 'text-slate-900'}>{metrics.out}</span>
                  <span className="text-xs font-normal text-slate-400"> · {metrics.low} bajo (≤ 5)</span>
                </div>
              </button>
              <button
                type="button"
                onClick={() => setTaxFilter(taxFilter === 'exempt' ? 'all' : 'exempt')}
                className="px-4 py-2.5 text-left hover:bg-slate-50/70 transition cursor-pointer"
              >
                <div className="text-[11px] text-slate-500">Sin IVA (0%)</div>
                <div className="mt-0.5 text-base font-semibold text-slate-900 tabular-nums">
                  {metrics.exempt}
                  <span className="text-xs font-normal text-slate-400"> · {metrics.taxed} gravadas</span>
                </div>
              </button>
            </div>

            {/* Tabla principal estilo ERP sobrio con filtros por columna y edición en línea */}
            <div className="erp-card overflow-hidden">
              {viewMode === 'list' ? (
                <>
                  <div className="hidden md:block overflow-x-auto">
                    <table className="w-full min-w-[780px] text-left text-xs border-collapse">
                      <thead className="bg-white border-b border-slate-200">
                        <tr className="text-slate-600 text-[11px] font-semibold">
                          <th className="pt-3 pb-1.5 px-4 w-[32%]">
                            <button
                              type="button"
                              onClick={() => toggleSort('name')}
                              className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer"
                            >
                              <span>Producto / SKU</span>
                              <SortIcon field="name" sortConfig={sortConfig} />
                            </button>
                          </th>
                          <th className="pt-3 pb-1.5 px-3 w-[18%]">
                            <button
                              type="button"
                              onClick={() => toggleSort('uom_name')}
                              className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer"
                            >
                              <span>Presentación</span>
                              <SortIcon field="uom_name" sortConfig={sortConfig} />
                            </button>
                          </th>
                          <th className="pt-3 pb-1.5 px-3 w-[14%]">IVA</th>
                          <th className="pt-3 pb-1.5 px-3 w-[15%] text-right">
                            <button
                              type="button"
                              onClick={() => toggleSort('list_price')}
                              className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer"
                            >
                              <span>Venta / costo</span>
                              <SortIcon field="list_price" sortConfig={sortConfig} />
                            </button>
                          </th>
                          <th className="pt-3 pb-1.5 px-3 w-[13%] text-right">
                            <button
                              type="button"
                              onClick={() => toggleSort('qty_available')}
                              className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer"
                            >
                              <span>Stock</span>
                              <SortIcon field="qty_available" sortConfig={sortConfig} />
                            </button>
                          </th>
                          <th className="pt-3 pb-1.5 px-3 w-[8%] text-right">
                            {hasActiveFilters && (
                              <button
                                type="button"
                                onClick={clearAllFilters}
                                className="text-[11px] font-medium text-[#0f5f73] hover:underline cursor-pointer"
                              >
                                Limpiar
                              </button>
                            )}
                          </th>
                        </tr>
                        {/* Fila de filtros en encabezado */}
                        <tr className="text-left">
                          <th className="pb-2.5 px-4 font-normal">
                            <input
                              type="text"
                              value={colNameFilter}
                              onChange={(e) => setColNameFilter(e.target.value)}
                              placeholder="Filtrar nombre o código..."
                              className="erp-col-filter"
                            />
                          </th>
                          <th className="pb-2.5 px-3 font-normal">
                            <select
                              value={colPresentationFilter}
                              onChange={(e) => setColPresentationFilter(e.target.value)}
                              className="erp-col-filter cursor-pointer"
                            >
                              <option value="all">Todas</option>
                              {presentations.map((u) => (
                                <option key={u} value={u}>
                                  {u}
                                </option>
                              ))}
                            </select>
                          </th>
                          <th className="pb-2.5 px-3 font-normal">
                            <select
                              value={taxFilter}
                              onChange={(e) => setTaxFilter(e.target.value)}
                              className="erp-col-filter cursor-pointer"
                            >
                              <option value="all">Todos</option>
                              <option value="exempt">0% Excluido</option>
                              <option value="taxed">Gravado (19% / 5%)</option>
                            </select>
                          </th>
                          <th className="pb-2.5 px-3 font-normal" />
                          <th className="pb-2.5 px-3 font-normal">
                            <select
                              value={stockFilter}
                              onChange={(e) => setStockFilter(e.target.value)}
                              className="erp-col-filter cursor-pointer"
                            >
                              <option value="all">Todo stock</option>
                              <option value="out_of_stock">Agotado (0)</option>
                              <option value="low_stock">Bajo (≤ 5)</option>
                              <option value="in_stock">Disponible (&gt; 5)</option>
                            </select>
                          </th>
                          <th className="pb-2.5 px-3 font-normal" />
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {filteredProducts.length === 0 ? (
                          <tr>
                            <td colSpan="6" className="py-12 px-4 text-center text-slate-500">
                              <p className="text-sm font-medium text-slate-700">Sin referencias para estos filtros</p>
                              {hasActiveFilters && (
                                <button
                                  type="button"
                                  onClick={clearAllFilters}
                                  className="mt-2.5 px-3 py-1.5 rounded-md border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                                >
                                  Limpiar filtros
                                </button>
                              )}
                            </td>
                          </tr>
                        ) : (
                          filteredProducts.map((p) => {
                            const isExpanded = expandedId === p.id;
                            return (
                              <React.Fragment key={p.id}>
                                <tr
                                  onClick={() => handleToggleExpand(p)}
                                  className={`cursor-pointer transition-colors ${
                                    isExpanded ? 'bg-[#f4f8f9] border-l-[3px] border-l-[#0f5f73]' : 'hover:bg-slate-50/70'
                                  }`}
                                >
                                  <td className="py-3 px-4">
                                    <div className="erp-link text-xs truncate max-w-sm" title={p.name}>
                                      {p.name}
                                    </div>
                                    <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                                      {p.default_code || 'Sin código'}
                                    </div>
                                  </td>
                                  <td className="py-3 px-3 text-slate-700">
                                    {p.uom_name || 'Unidad'}
                                  </td>
                                  <td className="py-3 px-3">
                                    <TaxLabel
                                      percent={p.default_tax_percent}
                                      stopPropagation
                                      onClick={() => handleQuickToggleTax(p)}
                                    />
                                  </td>
                                  <td className="py-3 px-3 text-right">
                                    <div className="font-semibold text-slate-900 tabular-nums">
                                      {formatCOP(p.list_price)}
                                    </div>
                                    <div className="text-[11px] text-slate-500 tabular-nums mt-0.5">
                                      {p.standard_price > 0 ? `Costo ${formatCOP(p.standard_price)}` : 'Sin costo'}
                                    </div>
                                  </td>
                                  <td className="py-3 px-3 text-right">
                                    <StockText qty={p.qty_available} type={p.type} />
                                  </td>
                                  <td className="py-3 px-3 text-right">
                                    <div className="inline-flex items-center justify-end gap-1.5 text-slate-400">
                                      {isExpanded ? (
                                        <ChevronUp className="w-4 h-4 text-[#0f5f73]" />
                                      ) : (
                                        <ChevronDown className="w-4 h-4" />
                                      )}
                                    </div>
                                  </td>
                                </tr>

                                {isExpanded && inlineForm && (
                                  <tr className="erp-expanded-panel">
                                    <td colSpan="6" className="px-5 py-4">
                                      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
                                        <div className="col-span-2 lg:col-span-2">
                                          <label className="block text-[11px] text-slate-500 mb-1">Nombre del producto</label>
                                          <input
                                            type="text"
                                            value={inlineForm.name}
                                            onChange={(e) => setInlineForm({ ...inlineForm, name: e.target.value })}
                                            className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded focus:outline-none focus:border-[#0f5f73]"
                                          />
                                        </div>
                                        <div>
                                          <label className="block text-[11px] text-slate-500 mb-1">Código / SKU</label>
                                          <input
                                            type="text"
                                            value={inlineForm.default_code}
                                            onChange={(e) => setInlineForm({ ...inlineForm, default_code: e.target.value })}
                                            className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded font-mono focus:outline-none focus:border-[#0f5f73]"
                                          />
                                        </div>
                                        <div>
                                          <label className="block text-[11px] text-slate-500 mb-1">Presentación</label>
                                          <select
                                            value={PRESET_PRESENTATIONS.includes(inlineForm.uom_name) ? inlineForm.uom_name : 'custom'}
                                            onChange={(e) =>
                                              setInlineForm({
                                                ...inlineForm,
                                                uom_name: e.target.value === 'custom' ? '' : e.target.value,
                                              })
                                            }
                                            className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded focus:outline-none focus:border-[#0f5f73] cursor-pointer"
                                          >
                                            {COMMERCIAL_PRESENTATIONS.map((opt) => (
                                              <option key={opt.value} value={opt.value}>
                                                {opt.label}
                                              </option>
                                            ))}
                                            {!PRESET_PRESENTATIONS.includes(inlineForm.uom_name) && (
                                              <option value="custom">{inlineForm.uom_name || 'Otra...'}</option>
                                            )}
                                          </select>
                                        </div>
                                        <div>
                                          <label className="block text-[11px] text-slate-500 mb-1">IVA (DIAN)</label>
                                          <select
                                            value={inlineForm.default_tax_percent}
                                            onChange={(e) =>
                                              setInlineForm({ ...inlineForm, default_tax_percent: Number(e.target.value) })
                                            }
                                            className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded focus:outline-none focus:border-[#0f5f73] cursor-pointer"
                                          >
                                            <option value={0}>0% Sin IVA</option>
                                            <option value={19}>19% IVA</option>
                                            <option value={5}>5% IVA</option>
                                          </select>
                                        </div>

                                        <div>
                                          <label className="block text-[11px] text-slate-500 mb-1">Costo (COP)</label>
                                          <input
                                            type="number"
                                            step="1"
                                            value={inlineForm.standard_price}
                                            onChange={(e) => {
                                              const cost = parseFloat(e.target.value) || 0;
                                              const margin = Number(inlineForm.margin_percent || 0);
                                              const newPrice =
                                                cost > 0 && margin > 0 ? Math.round(cost * (1 + margin / 100)) : inlineForm.list_price;
                                              setInlineForm({ ...inlineForm, standard_price: cost, list_price: newPrice });
                                            }}
                                            className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded tabular-nums focus:outline-none focus:border-[#0f5f73]"
                                          />
                                        </div>
                                        <div>
                                          <label className="block text-[11px] text-slate-500 mb-1">Margen (%)</label>
                                          <input
                                            type="number"
                                            step="0.5"
                                            value={inlineForm.margin_percent}
                                            onChange={(e) => {
                                              const margin = parseFloat(e.target.value) || 0;
                                              const cost = Number(inlineForm.standard_price || 0);
                                              const newPrice = cost > 0 ? Math.round(cost * (1 + margin / 100)) : inlineForm.list_price;
                                              setInlineForm({ ...inlineForm, margin_percent: margin, list_price: newPrice });
                                            }}
                                            className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded tabular-nums focus:outline-none focus:border-[#0f5f73]"
                                          />
                                        </div>
                                        <div>
                                          <label className="block text-[11px] text-slate-500 mb-1">Precio venta (COP)</label>
                                          <input
                                            type="number"
                                            step="1"
                                            value={inlineForm.list_price}
                                            onChange={(e) => {
                                              const price = parseFloat(e.target.value) || 0;
                                              const cost = Number(inlineForm.standard_price || 0);
                                              const margin = cost > 0 ? Math.round(((price - cost) / cost) * 100 * 10) / 10 : 0;
                                              setInlineForm({ ...inlineForm, list_price: price, margin_percent: margin });
                                            }}
                                            className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded font-semibold tabular-nums focus:outline-none focus:border-[#0f5f73]"
                                          />
                                        </div>
                                        <div>
                                          <label className="block text-[11px] text-slate-500 mb-1">Stock actual</label>
                                          <input
                                            type="number"
                                            step="any"
                                            disabled={inlineForm.type === 'service'}
                                            value={inlineForm.qty_available}
                                            onChange={(e) =>
                                              setInlineForm({ ...inlineForm, qty_available: parseFloat(e.target.value) || 0 })
                                            }
                                            className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded font-semibold tabular-nums focus:outline-none focus:border-[#0f5f73] disabled:bg-slate-100"
                                          />
                                        </div>
                                        <div className="flex items-end justify-end gap-2">
                                          <button
                                            type="button"
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              handleDeleteProduct(p);
                                            }}
                                            className="px-2.5 py-1.5 rounded text-rose-700 hover:bg-rose-50 text-xs font-medium cursor-pointer"
                                            title="Eliminar producto"
                                          >
                                            Eliminar
                                          </button>
                                          <button
                                            type="button"
                                            disabled={savingInline}
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              handleSaveInline(p);
                                            }}
                                            className="erp-btn-primary px-4 py-1.5 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
                                          >
                                            <Save className="w-3.5 h-3.5" />
                                            <span>{savingInline ? 'Guardando...' : 'Guardar'}</span>
                                          </button>
                                        </div>
                                      </div>
                                    </td>
                                  </tr>
                                )}
                              </React.Fragment>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>

                  {/* Lista móvil apilada */}
                  <div className="md:hidden divide-y divide-slate-100">
                    {filteredProducts.map((p) => (
                      <div
                        key={p.id}
                        onClick={() => handleOpenEditProduct(p)}
                        className="p-3.5 hover:bg-slate-50 cursor-pointer space-y-1.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="erp-link text-sm truncate">{p.name}</div>
                            <div className="text-[11px] font-mono text-slate-500">
                              {p.default_code || 'Sin código'} · {p.uom_name || 'Unidad'}
                            </div>
                          </div>
                          <span className="text-sm font-semibold text-slate-900 tabular-nums shrink-0">
                            {formatCOP(p.list_price)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2 pt-0.5">
                          <TaxLabel
                            percent={p.default_tax_percent}
                            stopPropagation
                            onClick={() => handleQuickToggleTax(p)}
                          />
                          <StockText qty={p.qty_available} type={p.type} />
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              ) : (
                /* Vista tarjetas secundaria neutra */
                <div className="p-3.5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3 bg-slate-50/40">
                  {filteredProducts.map((p) => (
                    <div
                      key={p.id}
                      onClick={() => handleOpenEditProduct(p)}
                      className="bg-white rounded-md border border-slate-200 hover:border-[#0f5f73]/50 p-3.5 flex flex-col justify-between gap-3 transition cursor-pointer"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-mono text-slate-500 truncate">
                            {p.default_code || 'Sin código'}
                          </span>
                          <TaxLabel
                            percent={p.default_tax_percent}
                            stopPropagation
                            onClick={() => handleQuickToggleTax(p)}
                          />
                        </div>
                        <h4 className="erp-link text-sm leading-snug line-clamp-2" title={p.name}>
                          {p.name}
                        </h4>
                        <div className="text-[11px] text-slate-500">{p.uom_name || 'Unidad'}</div>
                      </div>
                      <div className="pt-2 border-t border-slate-100 flex items-end justify-between gap-2">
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
                        <StockText qty={p.qty_available} type={p.type} />
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {filteredProducts.length > 0 && (
                <div className="px-4 py-2 border-t border-slate-100 bg-slate-50/40 text-[11px] text-slate-500 flex items-center justify-between">
                  <span className="tabular-nums">
                    Mostrando {filteredProducts.length} de {products.length} referencias
                  </span>
                  <span className="hidden sm:inline text-slate-400">
                    Clic en una fila para desplegar y editar en línea
                  </span>
                </div>
              )}
            </div>
          </div>
        ) : (
          /* VISTA REMISIONES / PICKINGS */
          <div className="erp-card overflow-x-auto">
            <table className="w-full min-w-[650px] text-left text-xs">
              <thead className="bg-white border-b border-slate-200 text-slate-600 text-[11px] font-semibold">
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
                      className="hover:bg-slate-50/70 cursor-pointer transition-colors"
                    >
                      <td className="py-3 px-4 font-mono erp-link">{pk.name}</td>
                      <td className="py-3 px-4 text-slate-800 font-medium">{pk.partner?.name || 'Cliente sin nombre'}</td>
                      <td className="py-3 px-4 font-mono text-xs text-slate-600">{pk.origin || '—'}</td>
                      <td className="py-3 px-4 text-xs text-slate-500 tabular-nums">
                        {new Date(pk.scheduled_date).toLocaleDateString()}
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`text-[11px] font-medium px-2 py-0.5 rounded border ${
                            pk.state === 'done'
                              ? 'bg-slate-50 text-slate-700 border-slate-200'
                              : pk.state === 'assigned'
                              ? 'bg-amber-50/70 text-amber-800 border-amber-200'
                              : 'bg-slate-50 text-slate-600 border-slate-200'
                          }`}
                        >
                          {pk.state === 'done' ? 'Entregado' : pk.state === 'assigned' ? 'Listo para entrega' : pk.state}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right">
                        {pk.state !== 'done' && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleValidatePicking(pk.id);
                            }}
                            className="erp-btn-primary text-xs font-medium px-3 py-1 cursor-pointer"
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
        <div className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white rounded-lg shadow-xl max-w-lg w-full max-h-[92vh] overflow-y-auto p-5 border border-slate-200">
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
                className="text-slate-400 hover:text-slate-700 p-1 rounded hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveProduct} className="space-y-4 text-xs">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Nombre del producto o filtro *</label>
                <input
                  type="text"
                  required
                  placeholder="Ej. Aceite motor 15W-40 CI-4 o Filtro P552100"
                  value={productForm.name}
                  onChange={(e) => setProductForm({ ...productForm, name: e.target.value })}
                  className="w-full px-3 py-2 bg-white border border-slate-200 rounded-md focus:outline-none focus:border-[#0f5f73] text-xs"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Código / SKU *</label>
                  <input
                    type="text"
                    required
                    placeholder="LUB-15W40"
                    value={productForm.default_code}
                    onChange={(e) => setProductForm({ ...productForm, default_code: e.target.value })}
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-md focus:outline-none focus:border-[#0f5f73] text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Tipo de ítem</label>
                  <select
                    value={productForm.type}
                    onChange={(e) => setProductForm({ ...productForm, type: e.target.value })}
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-md focus:outline-none focus:border-[#0f5f73] text-xs"
                  >
                    <option value="product">Producto físico</option>
                    <option value="service">Servicio técnico</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Costo (COP)</label>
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
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-md focus:outline-none focus:border-[#0f5f73] text-xs tabular-nums"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Margen (%)</label>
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
                      const newPrice = cost > 0 ? Math.round(cost * (1 + margin / 100)) : productForm.list_price;
                      setProductForm({ ...productForm, margin_percent: margin, list_price: newPrice });
                    }}
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-md focus:outline-none focus:border-[#0f5f73] text-xs tabular-nums"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Precio venta (COP) *</label>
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
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#0f5f73] text-xs font-semibold tabular-nums text-slate-900"
                  />
                </div>
              </div>

              {productForm.type === 'product' && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">
                      {editingProduct ? 'Stock actual' : 'Stock inicial'}
                    </label>
                    <input
                      type="number"
                      step="any"
                      value={productForm.initial_qty}
                      onChange={(e) => setProductForm({ ...productForm, initial_qty: parseFloat(e.target.value) || 0 })}
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-md focus:outline-none focus:border-[#0f5f73] text-xs font-semibold tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Presentación *</label>
                    <div className="space-y-1.5">
                      <select
                        value={PRESET_PRESENTATIONS.includes(productForm.uom_name) ? productForm.uom_name : 'custom'}
                        onChange={(e) =>
                          setProductForm({ ...productForm, uom_name: e.target.value === 'custom' ? '' : e.target.value })
                        }
                        className="w-full px-3 py-2 bg-white border border-slate-200 rounded-md focus:outline-none focus:border-[#0f5f73] text-xs cursor-pointer"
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
                      {!PRESET_PRESENTATIONS.includes(productForm.uom_name) && (
                        <input
                          type="text"
                          placeholder="Ej. Caneca 55 gal"
                          value={productForm.uom_name}
                          onChange={(e) => setProductForm({ ...productForm, uom_name: e.target.value })}
                          className="w-full px-3 py-1.5 bg-slate-50 border border-slate-200 rounded text-xs focus:bg-white focus:outline-none focus:border-[#0f5f73]"
                          autoFocus
                        />
                      )}
                    </div>
                  </div>
                </div>
              )}

              <div>
                <label className="block font-medium text-slate-700 mb-1">IVA por defecto (DIAN) *</label>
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
                        className={`px-2.5 py-2 rounded-md border text-left transition cursor-pointer ${
                          selected
                            ? 'border-[#0f5f73] bg-[#f0f7f9] text-[#0f5f73]'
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
                <label className="block font-medium text-slate-700 mb-1">Descripción o aplicación</label>
                <textarea
                  rows={2}
                  placeholder="Opcional: especificaciones técnicas o compatibilidad"
                  value={productForm.description}
                  onChange={(e) => setProductForm({ ...productForm, description: e.target.value })}
                  className="w-full px-3 py-2 bg-white border border-slate-200 rounded-md focus:outline-none focus:border-[#0f5f73] text-xs"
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
                      className="px-2.5 py-1.5 rounded text-rose-700 hover:bg-rose-50 text-xs font-medium cursor-pointer"
                    >
                      Eliminar
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setProductModalOpen(false)}
                    className="px-3.5 py-1.5 rounded-md border border-slate-200 text-slate-600 hover:bg-slate-50 text-xs font-medium cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={savingProduct}
                    className="erp-btn-primary px-4 py-1.5 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{savingProduct ? 'Guardando...' : editingProduct ? 'Guardar cambios' : 'Crear producto'}</span>
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Detalle Remisión */}
      {selectedPicking && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white rounded-lg shadow-xl max-w-2xl w-full max-h-[92vh] overflow-y-auto p-5 border border-slate-200">
            <div className="flex items-start justify-between pb-3 border-b border-slate-100 mb-4">
              <div>
                <span className="text-[11px] font-medium text-slate-500">Remisión de salida</span>
                <h3 className="text-lg font-semibold text-slate-900 font-mono">{selectedPicking.name}</h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedPicking(null)}
                className="text-slate-400 hover:text-slate-700 p-1 rounded hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-slate-50/70 p-3.5 rounded-md border border-slate-200/80 text-xs">
                <div>
                  <span className="text-slate-500 block">Cliente destinatario</span>
                  <span className="font-semibold text-slate-900 text-sm">
                    {selectedPicking.partner?.name || 'Cliente sin nombre'}
                  </span>
                  <span className="text-slate-500 block">{selectedPicking.partner?.city || 'Bucaramanga'}</span>
                </div>
                <div>
                  <span className="text-slate-500 block">Documento origen</span>
                  <span className="font-mono font-semibold text-slate-800">{selectedPicking.origin || 'Directo'}</span>
                  <span className="text-slate-500 block mt-0.5 tabular-nums">
                    Fecha: {new Date(selectedPicking.scheduled_date).toLocaleDateString()}
                  </span>
                </div>
              </div>

              <div>
                <h4 className="text-xs font-medium text-slate-600 mb-2">Líneas de movimiento</h4>
                <div className="border border-slate-200 rounded-md overflow-x-auto">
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
                          <td className="py-2 px-3 text-right font-semibold tabular-nums text-slate-900">
                            {m.quantity_done}
                          </td>
                          <td className="py-2 px-3 text-center">
                            <span
                              className={`text-[11px] font-medium px-2 py-0.5 rounded border ${
                                m.state === 'done'
                                  ? 'bg-slate-50 text-slate-700 border-slate-200'
                                  : 'bg-amber-50/70 text-amber-800 border-amber-200'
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
                  Estado:{' '}
                  <strong className="text-slate-800">
                    {selectedPicking.state === 'done' ? 'Entregado' : selectedPicking.state}
                  </strong>
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedPicking(null)}
                    className="px-3.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-md cursor-pointer"
                  >
                    Cerrar
                  </button>
                  {selectedPicking.state !== 'done' && (
                    <button
                      type="button"
                      disabled={validating}
                      onClick={() => handleValidatePicking(selectedPicking.id)}
                      className="erp-btn-primary px-4 py-1.5 text-xs font-medium cursor-pointer"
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
