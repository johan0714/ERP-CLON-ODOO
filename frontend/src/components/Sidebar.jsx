import React, { useState, useRef, useEffect } from 'react';
import {
  LayoutDashboard,
  ShoppingCart,
  Boxes,
  Receipt,
  Users,
  Truck,
  Building2,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  MapPin,
  FileText,
  X,
  Wallet,
  PackagePlus,
  Check,
  BookOpen,
  Settings,
} from 'lucide-react';

const BRANCH_OPTIONS = [
  {
    id: 'Bucaramanga (Sede Principal)',
    short: 'Bucaramanga',
    subtitle: 'Gerencia y finanzas',
  },
  {
    id: 'El Centro, Barrancabermeja',
    short: 'Barrancabermeja',
    subtitle: 'Almacén y logística',
  },
];

function BrandMarkGS() {
  return (
    <div
      className="w-8 h-8 rounded-md shrink-0 flex items-center justify-center bg-[#0f5f73] text-white font-bold text-xs tracking-tight"
      style={{ fontFamily: 'var(--font-display)' }}
      aria-hidden="true"
    >
      GS
    </div>
  );
}

export default function Sidebar({
  activeApp,
  activeSubView,
  onSelectApp,
  collapsed,
  setCollapsed,
  mobileOpen = false,
  onCloseMobile,
  currentUser,
  onChangeCity,
  sidebarStats = {},
}) {
  const [branchMenuOpen, setBranchMenuOpen] = useState(false);
  const branchRef = useRef(null);

  const dianPendingCount = Number(sidebarStats.dianPendingCount || 0);
  const overdueCount = Number(sidebarStats.overdueCount || 0);
  const operationMode = sidebarStats.operationMode || 'simulation';

  const modeMeta =
    operationMode === 'produccion'
      ? { label: 'Producción', dot: 'bg-emerald-600', text: 'text-emerald-700' }
      : operationMode === 'habilitacion'
      ? { label: 'Habilitación', dot: 'bg-[#0f5f73]', text: 'text-[#0f5f73]' }
      : { label: 'Simulación', dot: 'bg-amber-500', text: 'text-amber-700' };

  useEffect(() => {
    if (!branchMenuOpen) return;
    const onOutside = (e) => {
      if (branchRef.current && !branchRef.current.contains(e.target)) {
        setBranchMenuOpen(false);
      }
    };
    const onEsc = (e) => {
      if (e.key === 'Escape') setBranchMenuOpen(false);
    };
    document.addEventListener('mousedown', onOutside);
    document.addEventListener('keydown', onEsc);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('keydown', onEsc);
    };
  }, [branchMenuOpen]);

  const menuGroups = [
    {
      title: 'Principal',
      items: [
        {
          id: 'dashboard',
          subView: 'main',
          label: 'Tablero',
          icon: LayoutDashboard,
          badgeCount: 0,
        },
      ],
    },
    {
      title: 'Operaciones y ventas',
      items: [
        { id: 'sales', subView: 'quotations', label: 'Cotizaciones', icon: FileText, badgeCount: 0 },
        { id: 'sales', subView: 'orders', label: 'Pedidos de venta', icon: ShoppingCart, badgeCount: 0 },
        { id: 'inventory', subView: 'pickings', label: 'Remisiones', icon: Truck, badgeCount: 0 },
        { id: 'inventory', subView: 'products', label: 'Lubricantes y filtros', icon: Boxes, badgeCount: 0 },
      ],
    },
    {
      title: 'Finanzas',
      items: [
        {
          id: 'invoicing',
          subView: 'invoices',
          label: 'Facturación',
          icon: Receipt,
          badgeCount: dianPendingCount,
          badgeTone: 'amber',
          badgeTitle: `${dianPendingCount} pendiente${dianPendingCount === 1 ? '' : 's'} de enviar a la DIAN`,
        },
        {
          id: 'invoicing',
          subView: 'receivables',
          label: 'Cartera (CxC)',
          icon: Wallet,
          badgeCount: overdueCount,
          badgeTone: 'red',
          badgeTitle: `${overdueCount} factura${overdueCount === 1 ? '' : 's'} vencida${overdueCount === 1 ? '' : 's'}`,
        },
        { id: 'invoicing', subView: 'purchases', label: 'Compras', icon: PackagePlus, badgeCount: 0 },
      ],
    },
    {
      title: 'Terceros',
      items: [
        { id: 'contacts', subView: 'customers', label: 'Clientes', icon: Users, badgeCount: 0 },
        { id: 'contacts', subView: 'suppliers', label: 'Proveedores', icon: Building2, badgeCount: 0 },
        { id: 'contacts', subView: 'all', label: 'Directorio', icon: BookOpen, badgeCount: 0 },
      ],
    },
    {
      title: 'Sistema',
      items: [
        { id: 'settings', subView: 'appearance', label: 'Configuración', icon: Settings, badgeCount: 0 },
      ],
    },
  ];

  const isItemActive = (appId, subView) => {
    if (appId !== activeApp) return false;
    if (appId === 'dashboard') return true;
    if (subView) return activeSubView === subView;
    return true;
  };

  const handleItemClick = (appId, subView) => {
    onSelectApp(appId, subView);
    if (onCloseMobile) onCloseMobile();
  };

  const handleSelectBranch = (cityId) => {
    setBranchMenuOpen(false);
    if (onChangeCity) onChangeCity(cityId);
  };

  const isCompact = collapsed && !mobileOpen;
  const activeCity = currentUser?.city || 'Bucaramanga (Sede Principal)';
  const currentBranchMeta =
    BRANCH_OPTIONS.find((b) => activeCity.includes(b.short)) || BRANCH_OPTIONS[0];

  return (
    <>
      {mobileOpen && (
        <div
          onClick={onCloseMobile}
          className="fixed inset-0 bg-slate-900/35 backdrop-blur-[1px] z-40 md:hidden transition-opacity"
        />
      )}

      <aside
        className={`fixed inset-y-0 left-0 z-50 md:static bg-white border-r border-slate-200 text-slate-600 flex flex-col shrink-0 transition-all duration-200 ease-in-out select-none ${
          mobileOpen ? 'translate-x-0 w-64 shadow-xl' : '-translate-x-full md:translate-x-0'
        } ${collapsed ? 'md:w-16' : 'md:w-56'}`}
        aria-label="Navegación principal"
      >
        {/* Cabecera de marca */}
        <div className="h-14 flex items-center justify-between px-3 border-b border-slate-100 shrink-0">
          <button
            type="button"
            onClick={() => handleItemClick('dashboard', 'main')}
            className={`flex items-center gap-2.5 cursor-pointer overflow-hidden text-left rounded-md ${
              isCompact ? 'mx-auto' : 'min-w-0 flex-1'
            }`}
            title="Grupo Soluciones — Lubricantes y filtros"
          >
            <BrandMarkGS />
            {!isCompact && (
              <div className="min-w-0">
                <span className="block text-[13px] font-semibold text-slate-900 leading-tight truncate">
                  Grupo Soluciones
                </span>
                <span className="block text-[10px] text-slate-400 leading-tight truncate">
                  Facturación DIAN
                </span>
              </div>
            )}
          </button>

          {!isCompact && (
            <button
              type="button"
              onClick={() => setCollapsed(true)}
              className="hidden md:flex p-1 rounded text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition cursor-pointer"
              title="Contraer menú"
              aria-label="Contraer menú"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
          )}

          <button
            type="button"
            onClick={onCloseMobile}
            className="md:hidden p-1 rounded text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition cursor-pointer"
            title="Cerrar menú"
            aria-label="Cerrar menú"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Botón expandir cuando está colapsada */}
        {isCompact && (
          <div className="hidden md:flex justify-center pt-2">
            <button
              type="button"
              onClick={() => setCollapsed(false)}
              className="p-1.5 rounded text-slate-400 hover:text-[#0f5f73] hover:bg-slate-50 transition cursor-pointer"
              title="Expandir menú"
              aria-label="Expandir menú"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Grupos de navegación */}
        <nav className="flex-1 overflow-y-auto py-3 px-2 space-y-4">
          {menuGroups.map((group) => (
            <div key={group.title} className="space-y-0.5">
              {!isCompact && (
                <p className="px-2.5 pb-1 text-[10px] font-medium uppercase tracking-wider text-slate-400">
                  {group.title}
                </p>
              )}
              {group.items.map((item) => {
                const active = isItemActive(item.id, item.subView);
                const Icon = item.icon;
                const showBadge = item.badgeCount > 0;
                const badgeCls =
                  item.badgeTone === 'red'
                    ? 'bg-rose-50 text-rose-700 border border-rose-200'
                    : 'bg-slate-100 text-slate-600 border border-slate-200';
                const dotCls = item.badgeTone === 'red' ? 'bg-rose-500' : 'bg-amber-500';

                return (
                  <button
                    key={`${item.id}-${item.subView}`}
                    type="button"
                    onClick={() => handleItemClick(item.id, item.subView)}
                    title={
                      isCompact
                        ? showBadge
                          ? `${item.label} (${item.badgeTitle || item.badgeCount})`
                          : item.label
                        : undefined
                    }
                    aria-current={active ? 'page' : undefined}
                    className={`relative w-full flex items-center gap-2.5 py-2 rounded-md text-xs transition cursor-pointer group ${
                      active
                        ? 'bg-[#f0f7f9] text-[#0f5f73] font-semibold'
                        : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900 font-medium'
                    } ${isCompact ? 'justify-center px-0' : 'px-2.5'}`}
                  >
                    {active && (
                      <span
                        className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r bg-[#0f5f73]"
                        aria-hidden="true"
                      />
                    )}

                    <span className="relative shrink-0">
                      <Icon
                        className={`w-4 h-4 transition-colors ${
                          active ? 'text-[#0f5f73]' : 'text-slate-400 group-hover:text-slate-600'
                        }`}
                        strokeWidth={active ? 2 : 1.75}
                      />
                      {isCompact && showBadge && (
                        <span
                          className={`absolute -top-0.5 -right-0.5 w-1.5 h-1.5 rounded-full ring-2 ring-white ${dotCls}`}
                          aria-hidden="true"
                        />
                      )}
                    </span>

                    {!isCompact && <span className="truncate flex-1 text-left">{item.label}</span>}

                    {!isCompact && showBadge && (
                      <span
                        title={item.badgeTitle}
                        className={`ml-auto min-w-[20px] h-[18px] px-1.5 rounded text-[10px] font-semibold inline-flex items-center justify-center tabular-nums ${badgeCls}`}
                      >
                        {item.badgeCount > 99 ? '99+' : item.badgeCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ))}
        </nav>

        {/* Pie: selector de sede y estado */}
        <div className="p-2.5 border-t border-slate-100 shrink-0 space-y-2">
          <div className="relative" ref={branchRef}>
            <button
              type="button"
              onClick={() => setBranchMenuOpen((prev) => !prev)}
              aria-haspopup="listbox"
              aria-expanded={branchMenuOpen}
              title={`Sede activa: ${activeCity}. Clic para cambiar.`}
              className={`w-full px-2 py-1.5 rounded-md border border-slate-200 bg-white hover:bg-slate-50 transition cursor-pointer text-left flex items-center ${
                isCompact ? 'justify-center' : 'gap-2'
              }`}
            >
              <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              {!isCompact && (
                <>
                  <div className="min-w-0 flex-1">
                    <span className="block text-[10px] text-slate-400 leading-none mb-0.5">
                      Sede
                    </span>
                    <span className="block text-xs font-medium text-slate-800 truncate leading-tight">
                      {currentBranchMeta.short}
                    </span>
                  </div>
                  <ChevronUp
                    className={`w-3.5 h-3.5 text-slate-400 shrink-0 transition-transform ${
                      branchMenuOpen ? 'rotate-180' : ''
                    }`}
                  />
                </>
              )}
            </button>

            {branchMenuOpen && (
              <div
                role="listbox"
                aria-label="Seleccionar sede activa"
                className={`absolute bottom-full mb-1.5 z-50 bg-white border border-slate-200 rounded-md shadow-lg p-1 space-y-0.5 ${
                  isCompact ? 'left-0 w-52' : 'left-0 right-0'
                }`}
              >
                <div className="px-2 py-1 text-[10px] font-medium text-slate-400">Cambiar sede</div>
                {BRANCH_OPTIONS.map((b) => {
                  const selected = activeCity.includes(b.short);
                  return (
                    <button
                      key={b.id}
                      type="button"
                      role="option"
                      aria-selected={selected}
                      onClick={() => handleSelectBranch(b.id)}
                      className={`w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded text-left transition cursor-pointer ${
                        selected
                          ? 'bg-[#f0f7f9] text-[#0f5f73]'
                          : 'text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-medium truncate">{b.short}</div>
                        <div className="text-[10px] text-slate-400 truncate">{b.subtitle}</div>
                      </div>
                      {selected && <Check className="w-3.5 h-3.5 text-[#0f5f73] shrink-0" />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {!isCompact ? (
            <div className="px-1 flex items-center justify-between gap-1 text-[10px] text-slate-400">
              <span>v2.5 · Nube</span>
              <span
                className={`inline-flex items-center gap-1 font-medium ${modeMeta.text}`}
                title={`Modo de facturación electrónica DIAN: ${modeMeta.label}`}
              >
                <span className={`w-1.5 h-1.5 rounded-full ${modeMeta.dot}`} aria-hidden="true" />
                <span>{modeMeta.label}</span>
              </span>
            </div>
          ) : (
            <div className="flex justify-center" title={`DIAN: ${modeMeta.label}`}>
              <span className={`w-1.5 h-1.5 rounded-full ${modeMeta.dot}`} aria-hidden="true" />
            </div>
          )}
        </div>
      </aside>
    </>
  );
}
