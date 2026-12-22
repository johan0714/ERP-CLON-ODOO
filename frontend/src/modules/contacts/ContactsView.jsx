import React, { useState, useEffect, useMemo } from 'react';
import api, { getCached } from '../../api/client';
import ControlPanel from '../../components/ControlPanel';
import ImportExcelModal from '../../components/ImportExcelModal';
import useAutoSync from '../../hooks/useAutoSync';
import {
  Mail,
  Phone,
  MapPin,
  X,
  Plus,
  AlertCircle,
  SearchX,
  Building2,
  UserRound,
  FileSpreadsheet,
  ChevronDown,
  ChevronUp,
  ArrowUpDown,
  Save,
} from 'lucide-react';

function getInitials(name = '') {
  const words = name
    .trim()
    .split(/\s+/)
    .filter((w) => w.length > 0 && !/^(s\.a\.s\.?|s\.a\.?|ltda\.?|de|del|la|el|y)$/i.test(w));
  if (words.length === 0) return '?';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0]}${words[1][0]}`.toUpperCase();
}

export default function ContactsView({ subView = 'all', onHome }) {
  const [contacts, setContacts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [entityFilter, setEntityFilter] = useState('all'); // all | company | person
  const [viewMode, setViewMode] = useState('list');
  const [colNameFilter, setColNameFilter] = useState('');
  const [colPhoneFilter, setColPhoneFilter] = useState('');
  const [colEmailFilter, setColEmailFilter] = useState('');
  const [colCityFilter, setColCityFilter] = useState('');
  const [colRoleFilter, setColRoleFilter] = useState('all'); // all | customer | supplier
  const [sortConfig, setSortConfig] = useState({ field: 'name', dir: 'asc' });
  const [expandedId, setExpandedId] = useState(null);
  const [inlineForm, setInlineForm] = useState(null);
  const [savingInline, setSavingInline] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingContact, setEditingContact] = useState(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');

  const [formData, setFormData] = useState({
    name: '',
    is_company: false,
    email: '',
    phone: '',
    vat: '',
    street: '',
    city: '',
    country: 'Colombia',
    is_customer: true,
    is_supplier: false,
    comment: '',
  });

  useEffect(() => {
    fetchContacts(false);
  }, [searchTerm, subView]);

  useEffect(() => {
    if (!modalOpen) return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setModalOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [modalOpen]);

  useAutoSync(() => fetchContacts(true), { intervalMs: 12000, enabled: !modalOpen && expandedId === null });

  const fetchContacts = async (silent = false) => {
    const params = {};
    if (searchTerm) params.search = searchTerm;
    if (subView === 'customers') params.is_customer = true;
    if (subView === 'suppliers') params.is_supplier = true;

    const cached = getCached('/contacts/', params);
    if (Array.isArray(cached) && !silent) {
      setContacts(cached);
      setLoading(false);
    }
    try {
      if (!silent && !Array.isArray(cached)) setLoading(true);
      const res = await api.get('/contacts/', { params });
      setContacts(res.data);
    } catch (err) {
      console.error('Error fetching contacts', err);
    } finally {
      if (!silent) setLoading(false);
    }
  };

  const summary = useMemo(() => {
    const total = contacts.length;
    const customers = contacts.filter((c) => c.is_customer).length;
    const suppliers = contacts.filter((c) => c.is_supplier).length;
    const companies = contacts.filter((c) => c.is_company).length;
    const people = total - companies;
    return { total, customers, suppliers, companies, people };
  }, [contacts]);

  const visibleContacts = useMemo(() => {
    const nameQ = colNameFilter.trim().toLowerCase();
    const phoneQ = colPhoneFilter.trim().toLowerCase();
    const emailQ = colEmailFilter.trim().toLowerCase();
    const cityQ = colCityFilter.trim().toLowerCase();

    const filtered = contacts.filter((c) => {
      if (entityFilter === 'company' && !c.is_company) return false;
      if (entityFilter === 'person' && c.is_company) return false;
      if (nameQ && !`${c.name || ''} ${c.vat || ''}`.toLowerCase().includes(nameQ)) return false;
      if (phoneQ && !String(c.phone || '').toLowerCase().includes(phoneQ)) return false;
      if (emailQ && !String(c.email || '').toLowerCase().includes(emailQ)) return false;
      if (cityQ && !String(c.city || '').toLowerCase().includes(cityQ)) return false;
      if (colRoleFilter === 'customer' && !c.is_customer) return false;
      if (colRoleFilter === 'supplier' && !c.is_supplier) return false;
      return true;
    });

    const dir = sortConfig.dir === 'asc' ? 1 : -1;
    return [...filtered].sort((a, b) =>
      String(a[sortConfig.field] || '').localeCompare(String(b[sortConfig.field] || ''), 'es') * dir
    );
  }, [contacts, entityFilter, colNameFilter, colPhoneFilter, colEmailFilter, colCityFilter, colRoleFilter, sortConfig]);

  const toggleSort = (field) => {
    setSortConfig((prev) => ({
      field,
      dir: prev.field === field && prev.dir === 'asc' ? 'desc' : 'asc',
    }));
  };

  const hasColFilters =
    colNameFilter.trim() !== '' ||
    colPhoneFilter.trim() !== '' ||
    colEmailFilter.trim() !== '' ||
    colCityFilter.trim() !== '' ||
    colRoleFilter !== 'all';

  const clearColFilters = () => {
    setColNameFilter('');
    setColPhoneFilter('');
    setColEmailFilter('');
    setColCityFilter('');
    setColRoleFilter('all');
  };

  const handleToggleExpand = (c) => {
    if (expandedId === c.id) {
      setExpandedId(null);
      setInlineForm(null);
      return;
    }
    setExpandedId(c.id);
    setInlineForm({
      name: c.name || '',
      is_company: Boolean(c.is_company),
      email: c.email || '',
      phone: c.phone || '',
      vat: c.vat || '',
      street: c.street || '',
      city: c.city || '',
      country: c.country || 'Colombia',
      is_customer: Boolean(c.is_customer),
      is_supplier: Boolean(c.is_supplier),
      comment: c.comment || '',
    });
  };

  const handleSaveInline = async (c) => {
    if (!inlineForm) return;
    try {
      setSavingInline(true);
      await api.put(`/contacts/${c.id}`, inlineForm);
      setContacts((prev) => prev.map((item) => (item.id === c.id ? { ...item, ...inlineForm } : item)));
      setExpandedId(null);
      setInlineForm(null);
    } catch (err) {
      alert('Error al guardar contacto: ' + (err.response?.data?.detail || err.message));
    } finally {
      setSavingInline(false);
    }
  };

  const handleOpenNew = () => {
    setEditingContact(null);
    setSaveError('');
    setFormData({
      name: '',
      is_company: false,
      email: '',
      phone: '',
      vat: '',
      street: '',
      city: '',
      country: 'Colombia',
      is_customer: subView !== 'suppliers',
      is_supplier: subView === 'suppliers',
      comment: '',
    });
    setModalOpen(true);
  };

  const handleOpenEdit = (c) => {
    setEditingContact(c);
    setSaveError('');
    setFormData({
      name: c.name,
      is_company: c.is_company,
      email: c.email || '',
      phone: c.phone || '',
      vat: c.vat || '',
      street: c.street || '',
      city: c.city || '',
      country: c.country || 'Colombia',
      is_customer: c.is_customer,
      is_supplier: c.is_supplier,
      comment: c.comment || '',
    });
    setModalOpen(true);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    try {
      setSaving(true);
      setSaveError('');
      if (editingContact) {
        await api.put(`/contacts/${editingContact.id}`, formData);
      } else {
        await api.post('/contacts/', formData);
      }
      setModalOpen(false);
      fetchContacts();
    } catch (err) {
      const detail = err.response?.data?.detail;
      setSaveError(
        typeof detail === 'string'
          ? detail
          : 'No se pudo guardar el contacto. Revisa los datos e intenta de nuevo.'
      );
    } finally {
      setSaving(false);
    }
  };

  const subViewTitle =
    subView === 'customers' ? 'Clientes' : subView === 'suppliers' ? 'Proveedores' : 'Directorio';

  return (
    <div
      className="flex-1 flex flex-col overflow-hidden bg-[#f7f8fa]"
      style={{ fontFamily: 'var(--font-body)' }}
    >
      <ControlPanel
        onHome={onHome}
        breadcrumbs={[{ label: 'Contactos' }, { label: subViewTitle }]}
        onNew={handleOpenNew}
        newButtonLabel="Nuevo contacto"
        searchTerm={searchTerm}
        onSearchChange={setSearchTerm}
        viewMode={viewMode}
        onViewModeChange={setViewMode}
        extraButtons={
          <button
            type="button"
            onClick={() => setImportModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 text-xs font-medium transition cursor-pointer"
            title="Importar clientes o proveedores desde Excel (.xlsx) o CSV"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-[#0f5f73]" />
            <span>Importar Excel</span>
          </button>
        }
      />

      {/* Quiet hairline summary & entity filter strip */}
      <div className="bg-white border-b border-[#dde3ec] px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1">
          <h1
            className="text-lg font-bold text-[#111820] tracking-tight"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            {subViewTitle}
          </h1>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 tabular-nums">
            <span>
              <strong className="font-semibold text-[#111820]">{summary.total}</strong>{' '}
              {summary.total === 1 ? 'registro' : 'registros'}
            </span>
            {subView === 'all' && (
              <>
                <span className="h-3 w-px bg-[#d8dfe8]" aria-hidden="true" />
                <span>
                  <strong className="font-semibold text-emerald-700">{summary.customers}</strong>{' '}
                  {summary.customers === 1 ? 'cliente' : 'clientes'}
                </span>
                <span>
                  <strong className="font-semibold text-[#1c2836]">{summary.suppliers}</strong>{' '}
                  {summary.suppliers === 1 ? 'proveedor' : 'proveedores'}
                </span>
              </>
            )}
          </div>
        </div>

        {/* Entity quick filter segmented control */}
        <div
          className="inline-flex items-center border border-[#d8dfe8] rounded-lg p-0.5 bg-[#f7f8fa] text-xs"
          role="group"
          aria-label="Filtrar por tipo de entidad"
        >
          {[
            { id: 'all', label: `Todos (${summary.total})` },
            { id: 'company', label: `Empresas (${summary.companies})` },
            { id: 'person', label: `Particulares (${summary.people})` },
          ].map((opt) => {
            const active = entityFilter === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setEntityFilter(opt.id)}
                className={`px-2.5 py-1 rounded-md font-medium transition-colors cursor-pointer tabular-nums ${
                  active
                    ? 'bg-[#111820] text-white'
                    : 'text-slate-600 hover:text-[#111820]'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Directory Canvas */}
      <div className="flex-1 overflow-auto px-4 sm:px-6 py-5">
        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5">
            {Array.from({ length: 8 }).map((_, i) => (
              <div
                key={i}
                className="h-40 rounded-lg border border-[#dde3ec] bg-white p-4 space-y-3"
              >
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-md erp-skeleton" />
                  <div className="flex-1 space-y-2">
                    <div className="h-3.5 w-3/4 rounded erp-skeleton" />
                    <div className="h-2.5 w-1/3 rounded erp-skeleton" />
                  </div>
                </div>
                <div className="h-3 w-5/6 rounded erp-skeleton" />
                <div className="h-3 w-2/3 rounded erp-skeleton" />
              </div>
            ))}
          </div>
        ) : visibleContacts.length === 0 ? (
          <div className="max-w-md mx-auto my-12 bg-white border border-[#dde3ec] rounded-lg p-8 text-center">
            <div className="w-11 h-11 rounded-md bg-[#f1f4f8] text-slate-500 flex items-center justify-center mx-auto mb-3.5">
              <SearchX className="w-5 h-5" />
            </div>
            <h2
              className="text-lg font-bold text-[#111820]"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              {searchTerm || entityFilter !== 'all'
                ? 'Sin coincidencias en el directorio'
                : 'Aún no hay contactos registrados'}
            </h2>
            <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">
              {searchTerm || entityFilter !== 'all'
                ? 'Prueba con otro término de búsqueda o quita el filtro de tipo para ver todos los registros.'
                : 'Agrega tu primer cliente o proveedor para usarlo en cotizaciones, pedidos y facturas.'}
            </p>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
              {(searchTerm || entityFilter !== 'all') && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchTerm('');
                    setEntityFilter('all');
                  }}
                  className="px-3.5 py-2 rounded-lg border border-[#cfd7e2] bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
                >
                  Limpiar filtros
                </button>
              )}
              <button
                type="button"
                onClick={handleOpenNew}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#111820] hover:bg-[#1c2836] text-white text-xs font-semibold cursor-pointer border-b-2 border-[#c87a19]"
              >
                <Plus className="w-3.5 h-3.5 text-[#c87a19]" />
                <span>Nuevo contacto</span>
              </button>
            </div>
          </div>
        ) : viewMode === 'kanban' ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5">
            {visibleContacts.map((c) => {
              const isCompany = Boolean(c.is_company);
              const addressText = [c.street, c.city].filter(Boolean).join(', ');
              return (
                <article
                  key={c.id}
                  onClick={() => handleOpenEdit(c)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      handleOpenEdit(c);
                    }
                  }}
                  role="button"
                  tabIndex={0}
                  className={`bg-white rounded-lg border border-[#d8dfe8] border-l-[3px] ${
                    isCompany ? 'border-l-[#c87a19]' : 'border-l-[#475569]'
                  } p-4 hover:border-[#94a3b8] hover:bg-[#fcfcfd] transition-colors cursor-pointer flex flex-col justify-between text-left`}
                >
                  <div>
                    <div className="flex items-start gap-3">
                      <div
                        className={`w-10 h-10 rounded-md shrink-0 flex items-center justify-center text-xs font-bold tracking-tight ${
                          isCompany
                            ? 'bg-[#111820] text-[#f4c078]'
                            : 'bg-[#eef2f6] text-[#1c2836] border border-[#d8dfe8]'
                        }`}
                        style={{ fontFamily: 'var(--font-display)' }}
                        aria-hidden="true"
                      >
                        {getInitials(c.name)}
                      </div>
                      <div className="min-w-0 flex-1">
                        <h3
                          className="text-[15px] font-bold text-[#111820] leading-snug line-clamp-2"
                          style={{ fontFamily: 'var(--font-display)' }}
                        >
                          {c.name}
                        </h3>
                        <p className="text-xs text-slate-500 mt-0.5 flex items-center gap-1">
                          {isCompany ? (
                            <Building2 className="w-3 h-3 text-[#c87a19] shrink-0" />
                          ) : (
                            <UserRound className="w-3 h-3 text-slate-400 shrink-0" />
                          )}
                          <span>{isCompany ? 'Empresa' : 'Particular'}</span>
                        </p>
                      </div>
                    </div>

                    <div className="mt-3.5 space-y-1.5 text-xs text-slate-600">
                      {c.phone && (
                        <div className="flex items-center gap-2 tabular-nums">
                          <Phone className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <span className="truncate">{c.phone}</span>
                        </div>
                      )}
                      {c.email && (
                        <div className="flex items-center gap-2 truncate">
                          <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <span className="truncate">{c.email}</span>
                        </div>
                      )}
                      {addressText && (
                        <div className="flex items-center gap-2 truncate">
                          <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <span className="truncate">{addressText}</span>
                        </div>
                      )}
                      {!c.phone && !c.email && !addressText && (
                        <p className="text-slate-400 italic">Sin datos de contacto registrados</p>
                      )}
                    </div>
                  </div>

                  <div className="mt-4 pt-2.5 border-t border-[#eef1f5] flex items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {c.is_customer && (
                        <span className="bg-slate-50 text-slate-700 border border-slate-200 text-[11px] font-medium px-2 py-0.5 rounded">
                          Cliente
                        </span>
                      )}
                      {c.is_supplier && (
                        <span className="bg-white text-slate-600 border border-slate-200 text-[11px] font-medium px-2 py-0.5 rounded">
                          Proveedor
                        </span>
                      )}
                    </div>
                    {c.vat && (
                      <span className="text-[11px] text-slate-500 tabular-nums truncate">
                        {c.vat}
                      </span>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <div className="erp-card overflow-x-auto">
            <table className="w-full min-w-[780px] text-left text-xs border-collapse">
              <thead className="bg-white border-b border-slate-200">
                <tr className="text-slate-600 text-[11px] font-semibold">
                  <th className="pt-3 pb-1.5 px-4 w-[28%]">
                    <button
                      type="button"
                      onClick={() => toggleSort('name')}
                      className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer"
                    >
                      <span>Contacto / NIT</span>
                      <ArrowUpDown className={`w-3 h-3 ${sortConfig.field === 'name' ? 'text-[#0f5f73]' : 'text-slate-300'}`} />
                    </button>
                  </th>
                  <th className="pt-3 pb-1.5 px-3 w-[15%]">Teléfono</th>
                  <th className="pt-3 pb-1.5 px-3 w-[22%]">Correo electrónico</th>
                  <th className="pt-3 pb-1.5 px-3 w-[15%]">
                    <button
                      type="button"
                      onClick={() => toggleSort('city')}
                      className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer"
                    >
                      <span>Ciudad</span>
                      <ArrowUpDown className={`w-3 h-3 ${sortConfig.field === 'city' ? 'text-[#0f5f73]' : 'text-slate-300'}`} />
                    </button>
                  </th>
                  <th className="pt-3 pb-1.5 px-3 w-[14%]">Rol</th>
                  <th className="pt-3 pb-1.5 px-3 w-[6%] text-right">
                    {hasColFilters && (
                      <button
                        type="button"
                        onClick={clearColFilters}
                        className="text-[11px] font-medium text-[#0f5f73] hover:underline cursor-pointer"
                      >
                        Limpiar
                      </button>
                    )}
                  </th>
                </tr>
                <tr className="text-left">
                  <th className="pb-2.5 px-4 font-normal">
                    <input
                      type="text"
                      value={colNameFilter}
                      onChange={(e) => setColNameFilter(e.target.value)}
                      placeholder="Nombre o NIT..."
                      className="erp-col-filter"
                    />
                  </th>
                  <th className="pb-2.5 px-3 font-normal">
                    <input
                      type="text"
                      value={colPhoneFilter}
                      onChange={(e) => setColPhoneFilter(e.target.value)}
                      placeholder="Teléfono..."
                      className="erp-col-filter"
                    />
                  </th>
                  <th className="pb-2.5 px-3 font-normal">
                    <input
                      type="text"
                      value={colEmailFilter}
                      onChange={(e) => setColEmailFilter(e.target.value)}
                      placeholder="Correo..."
                      className="erp-col-filter"
                    />
                  </th>
                  <th className="pb-2.5 px-3 font-normal">
                    <input
                      type="text"
                      value={colCityFilter}
                      onChange={(e) => setColCityFilter(e.target.value)}
                      placeholder="Ciudad..."
                      className="erp-col-filter"
                    />
                  </th>
                  <th className="pb-2.5 px-3 font-normal">
                    <select
                      value={colRoleFilter}
                      onChange={(e) => setColRoleFilter(e.target.value)}
                      className="erp-col-filter cursor-pointer"
                    >
                      <option value="all">Todos</option>
                      <option value="customer">Cliente</option>
                      <option value="supplier">Proveedor</option>
                    </select>
                  </th>
                  <th className="pb-2.5 px-3 font-normal" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visibleContacts.map((c) => {
                  const isCompany = Boolean(c.is_company);
                  const isExpanded = expandedId === c.id;
                  return (
                    <React.Fragment key={c.id}>
                      <tr
                        onClick={() => handleToggleExpand(c)}
                        className={`cursor-pointer transition-colors ${
                          isExpanded ? 'bg-[#f4f8f9] border-l-[3px] border-l-[#0f5f73]' : 'hover:bg-slate-50/70'
                        }`}
                      >
                        <td className="py-3 px-4">
                          <div className="erp-link text-xs truncate max-w-xs" title={c.name}>
                            {c.name}
                          </div>
                          <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                            {c.vat ? `${c.vat} · ` : ''}
                            {isCompany ? 'Empresa' : 'Particular'}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-slate-700 tabular-nums">{c.phone || '—'}</td>
                        <td className="py-3 px-3 text-slate-600 truncate max-w-[200px]">{c.email || '—'}</td>
                        <td className="py-3 px-3 text-slate-600">{c.city || '—'}</td>
                        <td className="py-3 px-3">
                          <div className="flex flex-wrap gap-1">
                            {c.is_customer && (
                              <span className="bg-slate-50 text-slate-700 border border-slate-200 text-[11px] font-medium px-2 py-0.5 rounded">
                                Cliente
                              </span>
                            )}
                            {c.is_supplier && (
                              <span className="bg-white text-slate-600 border border-slate-200 text-[11px] font-medium px-2 py-0.5 rounded">
                                Proveedor
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-right text-slate-400">
                          {isExpanded ? <ChevronUp className="w-4 h-4 text-[#0f5f73] inline" /> : <ChevronDown className="w-4 h-4 inline" />}
                        </td>
                      </tr>

                      {isExpanded && inlineForm && (
                        <tr className="erp-expanded-panel">
                          <td colSpan="6" className="px-5 py-4">
                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                              <div className="lg:col-span-2">
                                <label className="block text-[11px] text-slate-500 mb-1">Nombre / razón social</label>
                                <input
                                  type="text"
                                  value={inlineForm.name}
                                  onChange={(e) => setInlineForm({ ...inlineForm, name: e.target.value })}
                                  className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded focus:outline-none focus:border-[#0f5f73]"
                                />
                              </div>
                              <div>
                                <label className="block text-[11px] text-slate-500 mb-1">NIT / Cédula</label>
                                <input
                                  type="text"
                                  value={inlineForm.vat}
                                  onChange={(e) => setInlineForm({ ...inlineForm, vat: e.target.value })}
                                  className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded font-mono focus:outline-none focus:border-[#0f5f73]"
                                />
                              </div>
                              <div>
                                <label className="block text-[11px] text-slate-500 mb-1">Tipo</label>
                                <select
                                  value={inlineForm.is_company ? 'company' : 'person'}
                                  onChange={(e) => setInlineForm({ ...inlineForm, is_company: e.target.value === 'company' })}
                                  className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded focus:outline-none focus:border-[#0f5f73] cursor-pointer"
                                >
                                  <option value="company">Empresa</option>
                                  <option value="person">Particular</option>
                                </select>
                              </div>

                              <div>
                                <label className="block text-[11px] text-slate-500 mb-1">Teléfono</label>
                                <input
                                  type="text"
                                  value={inlineForm.phone}
                                  onChange={(e) => setInlineForm({ ...inlineForm, phone: e.target.value })}
                                  className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded tabular-nums focus:outline-none focus:border-[#0f5f73]"
                                />
                              </div>
                              <div>
                                <label className="block text-[11px] text-slate-500 mb-1">Correo electrónico</label>
                                <input
                                  type="email"
                                  value={inlineForm.email}
                                  onChange={(e) => setInlineForm({ ...inlineForm, email: e.target.value })}
                                  className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded focus:outline-none focus:border-[#0f5f73]"
                                />
                              </div>
                              <div>
                                <label className="block text-[11px] text-slate-500 mb-1">Ciudad</label>
                                <input
                                  type="text"
                                  value={inlineForm.city}
                                  onChange={(e) => setInlineForm({ ...inlineForm, city: e.target.value })}
                                  className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded focus:outline-none focus:border-[#0f5f73]"
                                />
                              </div>
                              <div className="flex items-end justify-between gap-2">
                                <div className="flex items-center gap-3 pb-1.5 text-[11px] text-slate-600">
                                  <label className="inline-flex items-center gap-1 cursor-pointer">
                                    <input
                                      type="checkbox"
                                      checked={inlineForm.is_customer}
                                      onChange={(e) => setInlineForm({ ...inlineForm, is_customer: e.target.checked })}
                                      className="rounded border-slate-300 text-[#0f5f73]"
                                    />
                                    Cliente
                                  </label>
                                  <label className="inline-flex items-center gap-1 cursor-pointer">
                                    <input
                                      type="checkbox"
                                      checked={inlineForm.is_supplier}
                                      onChange={(e) => setInlineForm({ ...inlineForm, is_supplier: e.target.checked })}
                                      className="rounded border-slate-300 text-[#0f5f73]"
                                    />
                                    Proveedor
                                  </label>
                                </div>
                                <button
                                  type="button"
                                  disabled={savingInline}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleSaveInline(c);
                                  }}
                                  className="erp-btn-primary px-4 py-1.5 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer shrink-0"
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
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal Contacto */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 bg-[#111820]/60 flex items-center justify-center p-3 sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setModalOpen(false);
          }}
          role="dialog"
          aria-modal="true"
          aria-labelledby="contact-modal-title"
        >
          <div className="bg-white rounded-xl border border-[#d8dfe8] border-t-[3px] border-t-[#c87a19] shadow-xl max-w-lg w-full max-h-[92vh] overflow-y-auto p-5 sm:p-6">
            <div className="flex items-start justify-between pb-3.5 border-b border-[#e5eaf0] mb-4">
              <div>
                <h2
                  id="contact-modal-title"
                  className="text-xl font-bold text-[#111820] tracking-tight"
                  style={{ fontFamily: 'var(--font-display)' }}
                >
                  {editingContact ? 'Editar contacto' : 'Nuevo contacto'}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Registra los datos fiscales y de comunicación para ventas o compras.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Cerrar ventana"
                className="text-slate-400 hover:text-[#111820] p-1 rounded-md cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {saveError && (
              <div
                role="alert"
                className="mb-4 p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-900 text-xs flex items-start gap-2"
              >
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <span>{saveError}</span>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4 text-sm">
              {/* Role & Entity toggles */}
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2 pb-3 border-b border-[#eef1f5]">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formData.is_company}
                    onChange={(e) => setFormData({ ...formData, is_company: e.target.checked })}
                    className="rounded border-slate-300 accent-[#c87a19]"
                  />
                  <span className="text-xs font-semibold text-slate-800">Es empresa</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formData.is_customer}
                    onChange={(e) => setFormData({ ...formData, is_customer: e.target.checked })}
                    className="rounded border-slate-300 accent-[#111820]"
                  />
                  <span className="text-xs font-semibold text-slate-800">Cliente</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formData.is_supplier}
                    onChange={(e) => setFormData({ ...formData, is_supplier: e.target.checked })}
                    className="rounded border-slate-300 accent-[#111820]"
                  />
                  <span className="text-xs font-semibold text-slate-800">Proveedor</span>
                </label>
              </div>

              <div>
                <label
                  htmlFor="contact-name"
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  Nombre o razón social *
                </label>
                <input
                  id="contact-name"
                  type="text"
                  required
                  placeholder="Ej. Lubricantes y Filtros del Oriente S.A.S."
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  className="w-full px-3 py-2 bg-white border border-[#cfd7e2] rounded-lg text-sm text-[#111820] placeholder-slate-400 focus:border-[#c87a19] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label
                    htmlFor="contact-email"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    Correo electrónico
                  </label>
                  <input
                    id="contact-email"
                    type="email"
                    placeholder="contacto@empresa.com"
                    value={formData.email}
                    onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                    className="w-full px-3 py-2 bg-white border border-[#cfd7e2] rounded-lg text-sm text-[#111820] placeholder-slate-400 focus:border-[#c87a19] focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="contact-phone"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    Teléfono
                  </label>
                  <input
                    id="contact-phone"
                    type="text"
                    placeholder="+57 310 000 0000"
                    value={formData.phone}
                    onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                    className="w-full px-3 py-2 bg-white border border-[#cfd7e2] rounded-lg text-sm text-[#111820] placeholder-slate-400 focus:border-[#c87a19] focus:outline-none tabular-nums"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label
                    htmlFor="contact-vat"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    NIT / Cédula / RUT
                  </label>
                  <input
                    id="contact-vat"
                    type="text"
                    placeholder="900.123.456-7"
                    value={formData.vat}
                    onChange={(e) => setFormData({ ...formData, vat: e.target.value })}
                    className="w-full px-3 py-2 bg-white border border-[#cfd7e2] rounded-lg text-sm text-[#111820] placeholder-slate-400 focus:border-[#c87a19] focus:outline-none tabular-nums"
                  />
                </div>
                <div>
                  <label
                    htmlFor="contact-city"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    Ciudad
                  </label>
                  <input
                    id="contact-city"
                    type="text"
                    placeholder="Bucaramanga / Barrancabermeja"
                    value={formData.city}
                    onChange={(e) => setFormData({ ...formData, city: e.target.value })}
                    className="w-full px-3 py-2 bg-white border border-[#cfd7e2] rounded-lg text-sm text-[#111820] placeholder-slate-400 focus:border-[#c87a19] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="contact-street"
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  Dirección
                </label>
                <input
                  id="contact-street"
                  type="text"
                  placeholder="Carrera 27 # 36-14"
                  value={formData.street}
                  onChange={(e) => setFormData({ ...formData, street: e.target.value })}
                  className="w-full px-3 py-2 bg-white border border-[#cfd7e2] rounded-lg text-sm text-[#111820] placeholder-slate-400 focus:border-[#c87a19] focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-4 border-t border-[#e5eaf0]">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-[#cfd7e2] bg-white text-slate-700 hover:bg-slate-50 text-xs font-semibold cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 disabled:opacity-65 text-white text-xs font-semibold cursor-pointer"
                >
                  {saving ? 'Guardando...' : 'Guardar contacto'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ImportExcelModal
        open={importModalOpen}
        onClose={() => setImportModalOpen(false)}
        title="Importar clientes y proveedores"
        description="Carga contactos desde Siigo, Alegra, Excel o CSV"
        templatePath="/contacts/import-template"
        uploadPath="/contacts/import"
        columnsHint="Nombre, NIT, Correo, Teléfono, Dirección, Ciudad, Es Empresa, Es Cliente, Es Proveedor"
        onImported={() => fetchContacts()}
      />
    </div>
  );
}
