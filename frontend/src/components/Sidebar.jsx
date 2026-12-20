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
} from 'lucide-react';

const BRANCH_OPTIONS = [
  {
    id: 'Bucaramanga (Sede Principal)',
    short: 'Bucaramanga',
    subtitle: 'Gerencia y Finanzas',
  },
  {
    id: 'El Centro, Barrancabermeja',
    short: 'Barrancabermeja',
    subtitle: 'Almacén y Logística',
  },
];

const GROUP_ACCENTS = {
  principal: {
    color: 'var(--accent-principal)',
    activeBg: 'var(--accent-principal-bg)',
    iconIdle: 'text-slate-400 group-hover:text-slate-200',
    iconActive: 'text-slate-100',
    labelCls: 'text-slate-400',
  },
  operations: {
    color: 'var(--accent-ops)',
    activeBg: 'var(--accent-ops-bg)',
    iconIdle: 'text-blue-400/80 group-hover:text-blue-300',
    iconActive: 'text-blue-300',
    labelCls: 'text-blue-400/80',
  },
  finance: {
    color: 'var(--accent-finance)',
    activeBg: 'var(--accent-finance-bg)',
    iconIdle: 'text-emerald-400/80 group-hover:text-emerald-300',
    iconActive: 'text-emerald-300',
    labelCls: 'text-emerald-400/80',
  },
  contacts: {
    color: 'var(--accent-contacts)',
    activeBg: 'var(--accent-contacts-bg)',
    iconIdle: 'text-slate-400 group-hover:text-slate-200',
    iconActive: 'text-slate-100',
    labelCls: 'text-slate-400',
  },
};

function BrandMarkGS() {
  return (
    <div
      className="w-10 h-10 rounded-xl shrink-0 relative flex items-center justify-center shadow-md group-hover:scale-105 transition-transform"
      style={{
        background: 'linear-gradient(135deg, #1d4ed8 0%, #0f172a 58%, #047857 100%)',
        border: '1px solid rgba(148, 163, 184, 0.28)',
      }}
      aria-hidden="true"
    >
      <svg viewBox="0 0 32 32" className="w-7 h-7" fill="none">
        <path
          d="M16 3L27 9.2V22.8L16 29L5 22.8V9.2L16 3Z"
          stroke="rgba(255,255,255,0.22)"
          strokeWidth="1.2"
        />
        <text
          x="16"
          y="20.5"
          textAnchor="middle"
          fill="#FFFFFF"
          fontSize="13.5"
          fontWeight="800"
          fontFamily="ui-sans-serif, system-ui, -apple-system, sans-serif"
          letterSpacing="-0.8"
        >
          GS
        </text>
      </svg>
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

  const modeChip =
    operationMode === 'produccion'
      ? {
          label: 'Producción',
          cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-400/35',
          dot: 'bg-emerald-400',
        }
      : operationMode === 'habilitacion'
      ? {
          label: 'Habilitación',
          cls: 'bg-blue-500/15 text-blue-300 border-blue-400/35',
          dot: 'bg-blue-400',
        }
      : {
          label: 'Simulación',
          cls: 'bg-amber-500/15 text-amber-300 border-amber-400/35',
          dot: 'bg-amber-400',
        };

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
      title: 'PRINCIPAL',
      accentKey: 'principal',
      items: [
        {
          id: 'dashboard',
          subView: 'main',
          label: 'Tablero',
          icon: LayoutDashboard,
          badgeCount: 0,
          badgeTone: 'neutral',
        },
      ],
    },
    {
      title: 'OPERACIONES & VENTAS',
      accentKey: 'operations',
      items: [
        {
          id: 'sales',
          subView: 'quotations',
          label: 'Cotizaciones',
          icon: FileText,
          badgeCount: 0,
          badgeTone: 'blue',
        },
        {
          id: 'sales',
          subView: 'orders',
          label: 'Pedidos de Venta',
          icon: ShoppingCart,
          badgeCount: 0,
          badgeTone: 'blue',
        },
        {
          id: 'inventory',
          subView: 'pickings',
          label: 'Remisiones & Despachos',
          icon: Truck,
          badgeCount: 0,
          badgeTone: 'blue',
        },
        {
          id: 'inventory',
          subView: 'products',
          label: 'Lubricantes & Filtros',
          icon: Boxes,
          badgeCount: 0,
          badgeTone: 'blue',
        },
      ],
    },
    {
      title: 'FINANZAS',
      accentKey: 'finance',
      items: [
        {
          id: 'invoicing',
          subView: 'invoices',
          label: 'Facturación & Cobros',
          icon: Receipt,
          badgeCount: dianPendingCount,
          badgeTone: 'amber',
          badgeTitle: `${dianPendingCount} pendiente${dianPendingCount === 1 ? '' : 's'} de enviar a la DIAN`,
        },
        {
          id: 'invoicing',
          subView: 'receivables',
          label: 'Cartera Clientes (CxC)',
          icon: Wallet,
          badgeCount: overdueCount,
          badgeTone: 'red',
          badgeTitle: `${overdueCount} factura${overdueCount === 1 ? '' : 's'} vencida${overdueCount === 1 ? '' : 's'}`,
        },
        {
          id: 'invoicing',
          subView: 'purchases',
          label: 'Compras & Proveedores',
          icon: PackagePlus,
          badgeCount: 0,
          badgeTone: 'emerald',
        },
      ],
    },
    {
      title: 'TERCEROS',
      accentKey: 'contacts',
      items: [
        {
          id: 'contacts',
          subView: 'customers',
          label: 'Clientes',
          icon: Users,
          badgeCount: 0,
          badgeTone: 'neutral',
        },
        {
          id: 'contacts',
          subView: 'suppliers',
          label: 'Proveedores',
          icon: Building2,
          badgeCount: 0,
          badgeTone: 'neutral',
        },
        {
          id: 'contacts',
          subView: 'all',
          label: 'Directorio General',
          icon: FileText,
          badgeCount: 0,
          badgeTone: 'neutral',
        },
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
      {/* Mobile Drawer Backdrop */}
      {mobileOpen && (
        <div
          onClick={onCloseMobile}
          className="fixed inset-0 bg-slate-950/70 backdrop-blur-xs z-40 md:hidden transition-opacity"
        />
      )}

      {/* Responsive Sidebar */}
      <aside
        className={`erp-sidebar-surface fixed inset-y-0 left-0 z-50 md:static text-slate-300 flex flex-col shrink-0 transition-all duration-300 ease-in-out border-r select-none ${
          mobileOpen ? 'translate-x-0 w-72 shadow-2xl' : '-translate-x-full md:translate-x-0'
        } ${collapsed ? 'md:w-20' : 'md:w-64'}`}
        aria-label="Navegación principal"
      >
        {/* Brand Header */}
        <div
          className="h-16 flex items-center justify-between px-3.5 border-b shrink-0"
          style={{ borderColor: 'var(--sidebar-border)' }}
        >
          <button
            type="button"
            onClick={() => handleItemClick('dashboard', 'main')}
            className="flex items-center space-x-3 cursor-pointer overflow-hidden group text-left rounded-xl focus-visible:outline-2 focus-visible:outline-blue-400"
            title="Grupo Soluciones — Lubricantes & Filtros"
          >
            <BrandMarkGS />
            {!isCompact && (
              <div className="min-w-0 flex-1">
                <span className="block text-sm font-bold text-white tracking-tight leading-tight truncate">
                  Grupo Soluciones
                </span>
                <span className="block text-[10px] font-semibold text-emerald-400/90 uppercase tracking-wider truncate">
                  Facturación DIAN
                </span>
              </div>
            )}
          </button>

          {/* Desktop Toggle Collapse */}
          <button
            type="button"
            onClick={() => setCollapsed(!collapsed)}
            className="hidden md:flex p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition cursor-pointer"
            title={collapsed ? 'Expandir menú' : 'Contraer menú'}
            aria-label={collapsed ? 'Expandir menú' : 'Contraer menú'}
          >
            {collapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
          </button>

          {/* Mobile Close Button */}
          <button
            type="button"
            onClick={onCloseMobile}
            className="md:hidden p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition cursor-pointer"
            title="Cerrar menú"
            aria-label="Cerrar menú"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Navigation Groups */}
        <nav className="flex-1 overflow-y-auto py-4 px-2.5 space-y-5">
          {menuGroups.map((group) => {
            const accent = GROUP_ACCENTS[group.accentKey] || GROUP_ACCENTS.principal;
            return (
              <div key={group.title} className="space-y-1">
                {!isCompact && (
                  <p
                    className={`px-3 text-[10px] font-bold uppercase tracking-wider mb-1.5 ${accent.labelCls}`}
                  >
                    {group.title}
                  </p>
                )}
                {group.items.map((item) => {
                  const active = isItemActive(item.id, item.subView);
                  const Icon = item.icon;
                  const showBadge = item.badgeCount > 0;
                  const badgeCls =
                    item.badgeTone === 'red'
                      ? 'bg-rose-500 text-white'
                      : 'bg-amber-500 text-slate-950';
                  const dotCls = item.badgeTone === 'red' ? 'bg-rose-500' : 'bg-amber-400';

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
                      style={active ? { background: accent.activeBg } : undefined}
                      className={`relative w-full flex items-center gap-3 py-2.5 rounded-xl text-xs font-semibold transition cursor-pointer group ${
                        active
                          ? 'text-white'
                          : 'text-slate-300 hover:text-white hover:bg-white/[0.06]'
                      } ${isCompact ? 'justify-center px-0' : 'px-3'}`}
                    >
                      {/* Línea vertical de acento para ítem activo */}
                      {active && (
                        <span
                          className="absolute left-0 top-2 bottom-2 w-[3px] rounded-r-full"
                          style={{ backgroundColor: accent.color }}
                          aria-hidden="true"
                        />
                      )}

                      <span className="relative shrink-0">
                        <Icon
                          className={`w-4 h-4 transition-colors ${
                            active ? accent.iconActive : accent.iconIdle
                          }`}
                        />
                        {/* En modo colapsado las insignias se ven como puntos */}
                        {isCompact && showBadge && (
                          <span
                            className={`absolute -top-1 -right-1 w-2 h-2 rounded-full ring-2 ring-slate-900 ${dotCls}`}
                            aria-hidden="true"
                          />
                        )}
                      </span>

                      {!isCompact && (
                        <span className="truncate flex-1 text-left">{item.label}</span>
                      )}

                      {!isCompact && showBadge && (
                        <span
                          title={item.badgeTitle}
                          className={`ml-auto min-w-[20px] h-5 px-1.5 rounded-full text-[10px] font-extrabold inline-flex items-center justify-center tabular-nums shadow-xs ${badgeCls}`}
                        >
                          {item.badgeCount > 99 ? '99+' : item.badgeCount}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            );
          })}
        </nav>

        {/* Sede Dropdown & System Status Footer */}
        <div
          className="p-3 border-t shrink-0 bg-slate-950/35 space-y-2.5"
          style={{ borderColor: 'var(--sidebar-border)' }}
        >
          <div className="relative" ref={branchRef}>
            <button
              type="button"
              onClick={() => setBranchMenuOpen((prev) => !prev)}
              aria-haspopup="listbox"
              aria-expanded={branchMenuOpen}
              title={`Sede activa: ${activeCity}. Clic para cambiar.`}
              className={`w-full p-2 rounded-xl bg-slate-900/80 border border-slate-700/70 hover:border-emerald-400/50 hover:bg-slate-800/80 transition cursor-pointer text-left flex items-center ${
                isCompact ? 'justify-center' : 'gap-2.5'
              }`}
            >
              <div className="w-8 h-8 rounded-lg bg-emerald-500/15 border border-emerald-400/25 flex items-center justify-center text-emerald-300 shrink-0">
                <MapPin className="w-4 h-4" />
              </div>
              {!isCompact && (
                <>
                  <div className="min-w-0 flex-1">
                    <span className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider leading-none mb-0.5">
                      Sede Activa
                    </span>
                    <span className="block text-xs font-semibold text-slate-100 truncate">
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
                className={`absolute bottom-full mb-2 z-50 bg-slate-900 border border-slate-700 rounded-xl shadow-2xl p-1.5 space-y-1 ${
                  isCompact ? 'left-0 w-56' : 'left-0 right-0'
                }`}
              >
                <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Cambiar sede
                </div>
                {BRANCH_OPTIONS.map((b) => {
                  const selected = activeCity.includes(b.short);
                  return (
                    <button
                      key={b.id}
                      type="button"
                      role="option"
                      aria-selected={selected}
                      onClick={() => handleSelectBranch(b.id)}
                      className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-left transition cursor-pointer ${
                        selected
                          ? 'bg-emerald-500/15 text-emerald-200 border border-emerald-400/30'
                          : 'text-slate-200 hover:bg-slate-800 border border-transparent'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold truncate">{b.short}</div>
                        <div className="text-[10px] text-slate-400 truncate">{b.subtitle}</div>
                      </div>
                      {selected && <Check className="w-3.5 h-3.5 text-emerald-300 shrink-0" />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {!isCompact ? (
            <div className="px-1 flex flex-wrap items-center justify-between gap-1.5 text-[10px]">
              <span className="text-slate-400 font-medium">Versión 2.5 • Nube</span>
              <div className="flex items-center gap-1.5">
                <span className="flex items-center gap-1 text-emerald-400 font-semibold">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" aria-hidden="true" />
                  <span>En línea</span>
                </span>
                <span
                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full border font-bold text-[9px] uppercase tracking-wide ${modeChip.cls}`}
                  title={`Modo de facturación electrónica DIAN: ${modeChip.label}`}
                >
                  <span className={`w-1.5 h-1.5 rounded-full ${modeChip.dot}`} aria-hidden="true" />
                  <span>{modeChip.label}</span>
                </span>
              </div>
            </div>
          ) : (
            <div className="flex justify-center" title={`DIAN: ${modeChip.label}`}>
              <span className={`w-2 h-2 rounded-full ${modeChip.dot}`} aria-hidden="true" />
            </div>
          )}
        </div>
      </aside>
    </>
  );
}
