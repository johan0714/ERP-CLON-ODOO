import React from 'react';
import { Search, Plus, List, LayoutGrid, ChevronRight, ArrowLeft } from 'lucide-react';

export default function ControlPanel({
  breadcrumbs = [],
  onNew,
  newButtonLabel = 'Nuevo',
  searchTerm = '',
  onSearchChange,
  viewMode = 'list',
  onViewModeChange,
  showViewSwitcher = true,
  extraButtons = null,
  onHome = null,
}) {
  return (
    <div className="bg-white border-b border-slate-200 px-3 sm:px-5 py-2.5 flex flex-wrap items-center justify-between gap-2.5 select-none">
      {/* Izquierda: Volver, acción primaria y breadcrumbs */}
      <div className="flex flex-wrap items-center gap-2 sm:gap-2.5">
        {onHome && (
          <button
            type="button"
            onClick={onHome}
            title="Volver al Tablero principal"
            className="flex items-center space-x-1 px-2.5 py-1.5 rounded-md bg-white hover:bg-slate-50 text-slate-600 hover:text-slate-900 border border-slate-200 text-xs font-medium transition cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Inicio</span>
          </button>
        )}

        {onNew && (
          <button
            type="button"
            onClick={onNew}
            className="erp-btn-primary flex items-center space-x-1.5 px-3 py-1.5 text-xs font-medium cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{newButtonLabel}</span>
          </button>
        )}

        {extraButtons}

        <nav className="flex items-center space-x-1.5 text-xs text-slate-500 pl-1">
          {breadcrumbs.map((crumb, idx) => {
            const isLast = idx === breadcrumbs.length - 1;
            return (
              <React.Fragment key={idx}>
                {idx > 0 && <ChevronRight className="w-3 h-3 text-slate-300" />}
                {crumb.onClick && !isLast ? (
                  <button
                    type="button"
                    onClick={crumb.onClick}
                    className="hover:text-[#0f5f73] hover:underline font-medium text-slate-600 cursor-pointer"
                  >
                    {crumb.label}
                  </button>
                ) : (
                  <span className={isLast ? 'font-semibold text-slate-900' : 'font-normal text-slate-500'}>
                    {crumb.label}
                  </span>
                )}
              </React.Fragment>
            );
          })}
        </nav>
      </div>

      {/* Derecha: Búsqueda y selector de vista */}
      <div className="flex items-center space-x-2">
        {onSearchChange && (
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              placeholder="Buscar..."
              value={searchTerm}
              onChange={(e) => onSearchChange(e.target.value)}
              className="pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:border-[#0f5f73] focus:ring-2 focus:ring-[#0f5f73]/12 w-36 sm:w-56 transition"
            />
          </div>
        )}

        {showViewSwitcher && onViewModeChange && (
          <div className="flex items-center border border-slate-200 rounded-md p-0.5 bg-slate-50/70">
            <button
              type="button"
              onClick={() => onViewModeChange('list')}
              title="Vista lista"
              className={`p-1 rounded transition cursor-pointer ${
                viewMode === 'list' ? 'bg-white text-[#0f5f73] shadow-2xs' : 'text-slate-400 hover:text-slate-700'
              }`}
            >
              <List className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onViewModeChange('kanban')}
              title="Vista tarjetas"
              className={`p-1 rounded transition cursor-pointer ${
                viewMode === 'kanban' ? 'bg-white text-[#0f5f73] shadow-2xs' : 'text-slate-400 hover:text-slate-700'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
