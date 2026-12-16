import React from 'react';
import { Calendar, ChevronLeft, ChevronRight, X } from 'lucide-react';

const MONTH_NAMES_ES = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
];

export const DEFAULT_DATE_FILTER = {
  mode: 'all', // 'all' | 'month' | 'range'
  month: '', // 'YYYY-MM'
  dateFrom: '', // 'YYYY-MM-DD'
  dateTo: '', // 'YYYY-MM-DD'
};

function pad2(n) {
  return String(n).padStart(2, '0');
}

export function getCurrentMonthKey() {
  const now = new Date();
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}`;
}

export function getPrevMonthKey(monthKey) {
  const base = monthKey || getCurrentMonthKey();
  const [yStr, mStr] = base.split('-');
  let y = parseInt(yStr, 10);
  let m = parseInt(mStr, 10) - 1;
  if (m < 1) {
    m = 12;
    y -= 1;
  }
  return `${y}-${pad2(m)}`;
}

export function getNextMonthKey(monthKey) {
  const base = monthKey || getCurrentMonthKey();
  const [yStr, mStr] = base.split('-');
  let y = parseInt(yStr, 10);
  let m = parseInt(mStr, 10) + 1;
  if (m > 12) {
    m = 1;
    y += 1;
  }
  return `${y}-${pad2(m)}`;
}

export function toIsoDate(rawDate) {
  if (!rawDate) return '';
  if (typeof rawDate === 'string' && /^\d{4}-\d{2}-\d{2}/.test(rawDate)) {
    return rawDate.slice(0, 10);
  }
  const d = new Date(rawDate);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function matchesDateFilter(rawDate, filter) {
  if (!filter || filter.mode === 'all') return true;
  const iso = toIsoDate(rawDate);
  if (!iso) return false;

  if (filter.mode === 'month') {
    if (!filter.month) return true;
    return iso.startsWith(filter.month);
  }

  if (filter.mode === 'range') {
    if (filter.dateFrom && iso < filter.dateFrom) return false;
    if (filter.dateTo && iso > filter.dateTo) return false;
    return true;
  }

  return true;
}

export function formatMonthLabel(monthKey) {
  if (!monthKey || !/^\d{4}-\d{2}$/.test(monthKey)) return '';
  const [yStr, mStr] = monthKey.split('-');
  const idx = parseInt(mStr, 10) - 1;
  return `${MONTH_NAMES_ES[idx] || mStr} ${yStr}`;
}

function formatShortDate(iso) {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso || '';
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

export function getDateFilterLabel(filter) {
  if (!filter || filter.mode === 'all') return 'Todo el historial';
  if (filter.mode === 'month' && filter.month) {
    return formatMonthLabel(filter.month);
  }
  if (filter.mode === 'range') {
    if (filter.dateFrom && filter.dateTo) {
      return `${formatShortDate(filter.dateFrom)} – ${formatShortDate(filter.dateTo)}`;
    }
    if (filter.dateFrom) return `Desde ${formatShortDate(filter.dateFrom)}`;
    if (filter.dateTo) return `Hasta ${formatShortDate(filter.dateTo)}`;
  }
  return 'Todo el historial';
}

export function getDateFilterRange(filter) {
  if (!filter || filter.mode === 'all') {
    return { date_from: '', date_to: '' };
  }
  if (filter.mode === 'month' && filter.month && /^\d{4}-\d{2}$/.test(filter.month)) {
    const [yStr, mStr] = filter.month.split('-');
    const y = parseInt(yStr, 10);
    const m = parseInt(mStr, 10);
    const lastDay = new Date(y, m, 0).getDate();
    return {
      date_from: `${yStr}-${mStr}-01`,
      date_to: `${yStr}-${mStr}-${pad2(lastDay)}`,
    };
  }
  return {
    date_from: filter.dateFrom || '',
    date_to: filter.dateTo || '',
  };
}

export default function DateFilterBar({
  value = DEFAULT_DATE_FILTER,
  onChange,
  totalCount,
  extraAction = null,
}) {
  const currentMonth = getCurrentMonthKey();
  const prevMonth = getPrevMonthKey(currentMonth);

  const isAll = value.mode === 'all';
  const isThisMonth = value.mode === 'month' && value.month === currentMonth;
  const isPrevMonth = value.mode === 'month' && value.month === prevMonth;

  const setPresetAll = () => onChange({ ...DEFAULT_DATE_FILTER });

  const setPresetMonth = (monthKey) =>
    onChange({
      mode: 'month',
      month: monthKey,
      dateFrom: '',
      dateTo: '',
    });

  const handleMonthInput = (e) => {
    const m = e.target.value;
    if (!m) {
      setPresetAll();
    } else {
      setPresetMonth(m);
    }
  };

  const handleStepMonth = (dir) => {
    const base = value.mode === 'month' && value.month ? value.month : currentMonth;
    const target = dir < 0 ? getPrevMonthKey(base) : getNextMonthKey(base);
    setPresetMonth(target);
  };

  const handleRangeChange = (field, val) => {
    const next = {
      mode: 'range',
      month: '',
      dateFrom: field === 'dateFrom' ? val : value.dateFrom,
      dateTo: field === 'dateTo' ? val : value.dateTo,
    };
    if (!next.dateFrom && !next.dateTo) {
      setPresetAll();
    } else {
      onChange(next);
    }
  };

  return (
    <div className="bg-white border border-slate-200 rounded-xl px-3 py-2.5 shadow-2xs flex flex-wrap items-center justify-between gap-2.5 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center space-x-1.5 text-slate-500 font-semibold pr-1">
          <Calendar className="w-3.5 h-3.5 text-slate-400" />
          <span>Periodo:</span>
        </div>

        {/* Accesos rápidos */}
        <div className="inline-flex bg-slate-100 rounded-lg p-0.5 gap-0.5">
          <button
            type="button"
            onClick={setPresetAll}
            className={`px-2.5 py-1 rounded-md font-semibold transition cursor-pointer ${
              isAll ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Todo
          </button>
          <button
            type="button"
            onClick={() => setPresetMonth(currentMonth)}
            className={`px-2.5 py-1 rounded-md font-semibold transition cursor-pointer ${
              isThisMonth ? 'bg-blue-700 text-white shadow-2xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Este mes
          </button>
          <button
            type="button"
            onClick={() => setPresetMonth(prevMonth)}
            className={`px-2.5 py-1 rounded-md font-semibold transition cursor-pointer ${
              isPrevMonth ? 'bg-blue-700 text-white shadow-2xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Mes anterior
          </button>
        </div>

        {/* Selector de Mes específico con flechas mes anterior / siguiente */}
        <div className="inline-flex items-center border border-slate-200 rounded-lg bg-slate-50/70 overflow-hidden">
          <button
            type="button"
            onClick={() => handleStepMonth(-1)}
            className="px-1.5 py-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-200/60 transition cursor-pointer"
            title="Mes anterior"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
          <input
            type="month"
            value={value.mode === 'month' ? value.month : ''}
            onChange={handleMonthInput}
            aria-label="Filtrar por mes"
            title="Seleccionar mes y año"
            className="px-2 py-1 bg-transparent text-slate-800 font-semibold text-xs focus:outline-none cursor-pointer"
          />
          <button
            type="button"
            onClick={() => handleStepMonth(1)}
            className="px-1.5 py-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-200/60 transition cursor-pointer"
            title="Mes siguiente"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Rango personalizado Desde / Hasta */}
        <div className="flex flex-wrap items-center gap-1.5 pl-1 border-l border-slate-200">
          <span className="text-[11px] text-slate-500 font-medium">Desde</span>
          <input
            type="date"
            value={value.mode === 'range' ? value.dateFrom : ''}
            onChange={(e) => handleRangeChange('dateFrom', e.target.value)}
            aria-label="Fecha desde"
            className="px-2 py-1 border border-slate-200 rounded-lg bg-white text-slate-800 font-mono text-[11px] focus:outline-none focus:border-blue-500"
          />
          <span className="text-[11px] text-slate-500 font-medium">Hasta</span>
          <input
            type="date"
            value={value.mode === 'range' ? value.dateTo : ''}
            onChange={(e) => handleRangeChange('dateTo', e.target.value)}
            aria-label="Fecha hasta"
            className="px-2 py-1 border border-slate-200 rounded-lg bg-white text-slate-800 font-mono text-[11px] focus:outline-none focus:border-blue-500"
          />
        </div>

        {!isAll && (
          <button
            type="button"
            onClick={setPresetAll}
            className="inline-flex items-center space-x-1 px-2 py-1 rounded-lg bg-slate-100 hover:bg-rose-50 text-slate-600 hover:text-rose-700 font-semibold transition cursor-pointer"
            title="Quitar filtro de fecha"
          >
            <X className="w-3 h-3" />
            <span>Limpiar</span>
          </button>
        )}
      </div>

      <div className="flex items-center gap-2.5 ml-auto">
        {typeof totalCount === 'number' && (
          <span className="text-[11px] text-slate-500">
            <b className="text-slate-800 tabular-nums">{totalCount}</b>{' '}
            {totalCount === 1 ? 'registro' : 'registros'} ·{' '}
            <span className="font-semibold text-blue-700">{getDateFilterLabel(value)}</span>
          </span>
        )}
        {extraAction}
      </div>
    </div>
  );
}
