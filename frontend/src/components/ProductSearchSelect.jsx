import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { Search, ChevronDown, X, Check } from 'lucide-react';
import { formatCOP } from '../utils/format';

function normalizeText(str) {
  return String(str || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

export default function ProductSearchSelect({
  products = [],
  value,
  onChange,
  placeholder = 'Buscar producto o referencia...',
  allowClear = false,
  clearLabel = 'Producto libre / sin catálogo',
  priceMode = 'sale', // 'sale' | 'cost'
  className = '',
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [coords, setCoords] = useState({ top: 0, left: 0, width: 320, openUp: false });

  const triggerRef = useRef(null);
  const dropdownRef = useRef(null);
  const inputRef = useRef(null);

  const selectedProduct = useMemo(() => {
    if (value === '' || value === null || value === undefined) return null;
    return products.find((p) => String(p.id) === String(value)) || null;
  }, [products, value]);

  const filteredProducts = useMemo(() => {
    const q = normalizeText(query).trim();
    if (!q) return products;
    const tokens = q.split(/\s+/).filter(Boolean);
    return products.filter((p) => {
      const haystack = normalizeText(
        `${p.default_code || ''} ${p.name || ''} ${p.uom_name || ''} ${p.description || ''}`
      );
      return tokens.every((tok) => haystack.includes(tok));
    });
  }, [products, query]);

  const updatePosition = useCallback(() => {
    if (!triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const dropdownHeight = 320;
    const spaceBelow = window.innerHeight - rect.bottom;
    const openUp = spaceBelow < dropdownHeight && rect.top > spaceBelow;
    const width = Math.max(rect.width, 340);
    const maxLeft = Math.max(8, window.innerWidth - width - 8);
    setCoords({
      top: openUp ? rect.top - 4 : rect.bottom + 4,
      left: Math.min(Math.max(8, rect.left), maxLeft),
      width: Math.min(width, window.innerWidth - 16),
      openUp,
    });
  }, []);

  useEffect(() => {
    if (!open) return;
    updatePosition();
    setActiveIndex(0);
    const raf = requestAnimationFrame(() => {
      inputRef.current?.focus();
    });

    const handleOutside = (e) => {
      if (
        triggerRef.current?.contains(e.target) ||
        dropdownRef.current?.contains(e.target)
      ) {
        return;
      }
      setOpen(false);
    };
    const handleScrollOrResize = () => updatePosition();

    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('resize', handleScrollOrResize);
    window.addEventListener('scroll', handleScrollOrResize, true);
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('resize', handleScrollOrResize);
      window.removeEventListener('scroll', handleScrollOrResize, true);
    };
  }, [open, updatePosition]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  const handleSelect = (productId) => {
    onChange(productId);
    setOpen(false);
    setQuery('');
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      setOpen(false);
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => Math.min(prev + 1, Math.max(0, filteredProducts.length - 1)));
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => Math.max(0, prev - 1));
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      const target = filteredProducts[activeIndex];
      if (target) handleSelect(String(target.id));
    }
  };

  const dropdownNode = open
    ? createPortal(
        <div
          ref={dropdownRef}
          style={{
            position: 'fixed',
            top: coords.openUp ? 'auto' : `${coords.top}px`,
            bottom: coords.openUp ? `${window.innerHeight - coords.top}px` : 'auto',
            left: `${coords.left}px`,
            width: `${coords.width}px`,
          }}
          className="z-[9999] bg-white rounded-xl border border-slate-200 shadow-2xl overflow-hidden flex flex-col max-h-80"
        >
          {/* Buscador con icono de lupa */}
          <div className="p-2 border-b border-slate-100 bg-slate-50/80">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="Escribe nombre, referencia o marca..."
                className="w-full pl-8 pr-7 py-1.5 text-xs bg-white border border-slate-300 rounded-lg text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery('');
                    inputRef.current?.focus();
                  }}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                  title="Limpiar búsqueda"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Lista filtrada */}
          <div className="overflow-y-auto flex-1 divide-y divide-slate-100">
            {allowClear && !query.trim() && (
              <button
                type="button"
                onClick={() => handleSelect('')}
                className={`w-full text-left px-3 py-2 text-xs hover:bg-slate-50 flex items-center justify-between cursor-pointer ${
                  !selectedProduct ? 'bg-blue-50/60 text-blue-700 font-semibold' : 'text-slate-500'
                }`}
              >
                <span>-- {clearLabel} --</span>
                {!selectedProduct && <Check className="w-3.5 h-3.5 text-blue-600 shrink-0" />}
              </button>
            )}

            {filteredProducts.length === 0 ? (
              <div className="px-3 py-6 text-center text-xs text-slate-400">
                No se encontraron productos para "<span className="font-semibold text-slate-600">{query}</span>".
              </div>
            ) : (
              filteredProducts.map((p, idx) => {
                const isSelected = selectedProduct && String(selectedProduct.id) === String(p.id);
                const isHighlighted = idx === activeIndex;
                const taxRate = Number(p.default_tax_percent ?? 0);
                const stock = Number(p.qty_available ?? 0);
                const priceToShow = priceMode === 'cost' ? p.standard_price : p.list_price;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => handleSelect(String(p.id))}
                    className={`w-full text-left px-3 py-2 transition flex items-start justify-between gap-2 cursor-pointer ${
                      isHighlighted
                        ? 'bg-blue-50'
                        : isSelected
                        ? 'bg-slate-50'
                        : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        {p.default_code && (
                          <span className="text-[10px] font-mono font-bold text-blue-700 bg-blue-50 border border-blue-200/70 px-1.5 py-0.2 rounded shrink-0">
                            {p.default_code}
                          </span>
                        )}
                        <span className="text-xs font-semibold text-slate-900 truncate">
                          {p.name}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 mt-1 text-[10px]">
                        {p.type === 'product' && (
                          <span
                            className={`px-1.5 py-0.2 rounded font-bold tabular-nums ${
                              stock <= 0
                                ? 'bg-rose-50 text-rose-700 border border-rose-200'
                                : stock <= 5
                                ? 'bg-amber-50 text-amber-800 border border-amber-200'
                                : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            }`}
                          >
                            {stock <= 0 ? 'Agotado (0)' : `Stock: ${stock}`}
                          </span>
                        )}
                        <span
                          className={`px-1.5 py-0.2 rounded font-bold ${
                            taxRate === 0
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-indigo-50 text-indigo-700'
                          }`}
                        >
                          {taxRate === 0 ? 'Sin IVA' : `IVA ${taxRate}%`}
                        </span>
                        {p.uom_name && (
                          <span className="text-slate-500">{p.uom_name}</span>
                        )}
                      </div>
                    </div>

                    <div className="text-right shrink-0 flex flex-col items-end">
                      <span className="text-xs font-bold text-slate-800 tabular-nums">
                        {formatCOP(priceToShow || 0)}
                      </span>
                      {isSelected && <Check className="w-3.5 h-3.5 text-blue-600 mt-0.5" />}
                    </div>
                  </button>
                );
              })
            )}
          </div>

          <div className="px-3 py-1.5 border-t border-slate-100 bg-slate-50 text-[10px] text-slate-500 flex items-center justify-between">
            <span>{filteredProducts.length} de {products.length} productos</span>
            <span>↑↓ navegar · Enter elegir</span>
          </div>
        </div>,
        document.body
      )
    : null;

  return (
    <div className={`relative ${className}`}>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className={`w-full flex items-center justify-between gap-1.5 px-2.5 py-1.5 border rounded-lg text-left text-xs transition cursor-pointer ${
          open
            ? 'border-blue-600 ring-2 ring-blue-600/15 bg-white'
            : 'border-slate-300 bg-white hover:border-slate-400'
        }`}
      >
        <div className="flex items-center gap-1.5 min-w-0 flex-1">
          <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          {selectedProduct ? (
            <span className="truncate font-semibold text-slate-800" title={selectedProduct.name}>
              {selectedProduct.default_code ? `[${selectedProduct.default_code}] ` : ''}
              {selectedProduct.name}
            </span>
          ) : (
            <span className="truncate text-slate-400 font-medium">{placeholder}</span>
          )}
        </div>
        <ChevronDown
          className={`w-3.5 h-3.5 text-slate-400 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`}
        />
      </button>
      {dropdownNode}
    </div>
  );
}
