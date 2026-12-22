import React, { useState, useEffect } from 'react';
import api from '../../api/client';
import ControlPanel from '../../components/ControlPanel';
import {
  Sun,
  Moon,
  Users,
  Palette,
  Plus,
  X,
  Save,
  Check,
  ChevronDown,
  ChevronUp,
  Shield,
} from 'lucide-react';

const BRANCHES = [
  'Bucaramanga (Sede Principal)',
  'El Centro, Barrancabermeja',
];

export default function SettingsView({
  currentUser,
  theme = 'light',
  onChangeTheme,
  subView = 'appearance',
  onHome,
}) {
  const isAdmin = currentUser?.role === 'admin' || currentUser?.email === 'admin@empresa.com';
  const [activeTab, setActiveTab] = useState(subView === 'users' && isAdmin ? 'users' : 'appearance');

  const [users, setUsers] = useState([]);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [userError, setUserError] = useState('');

  // Crear usuario modal
  const [createOpen, setCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createForm, setCreateForm] = useState({
    name: '',
    email: '',
    password: '',
    role: 'employee',
    city: BRANCHES[0],
  });

  // Edición en línea
  const [expandedId, setExpandedId] = useState(null);
  const [inlineForm, setInlineForm] = useState(null);
  const [savingInline, setSavingInline] = useState(false);

  useEffect(() => {
    if (subView === 'users' && isAdmin) setActiveTab('users');
    if (subView === 'appearance') setActiveTab('appearance');
  }, [subView, isAdmin]);

  useEffect(() => {
    if (activeTab === 'users' && isAdmin) {
      fetchUsers();
    }
  }, [activeTab, isAdmin]);

  const fetchUsers = async () => {
    try {
      setLoadingUsers(true);
      setUserError('');
      const res = await api.get('/auth/users');
      setUsers(Array.isArray(res.data) ? res.data : []);
    } catch (err) {
      setUserError(err.response?.data?.detail || 'No se pudo cargar el listado de usuarios.');
    } finally {
      setLoadingUsers(false);
    }
  };

  const handleCreateUser = async (e) => {
    e.preventDefault();
    try {
      setCreating(true);
      setUserError('');
      await api.post('/auth/users', createForm);
      setCreateOpen(false);
      setCreateForm({
        name: '',
        email: '',
        password: '',
        role: 'employee',
        city: BRANCHES[0],
      });
      await fetchUsers();
    } catch (err) {
      alert(err.response?.data?.detail || 'Error al crear el usuario.');
    } finally {
      setCreating(false);
    }
  };

  const handleToggleExpand = (u) => {
    if (expandedId === u.id) {
      setExpandedId(null);
      setInlineForm(null);
      return;
    }
    setExpandedId(u.id);
    setInlineForm({
      name: u.name || '',
      role: u.role || 'employee',
      city: u.city || BRANCHES[0],
      active: u.active !== false,
      password: '',
    });
  };

  const handleSaveInline = async (u) => {
    if (!inlineForm) return;
    try {
      setSavingInline(true);
      const payload = {
        name: inlineForm.name,
        role: inlineForm.role,
        city: inlineForm.city,
        active: inlineForm.active,
      };
      if (inlineForm.password && inlineForm.password.trim().length > 0) {
        payload.password = inlineForm.password.trim();
      }
      const res = await api.put(`/auth/users/${u.id}`, payload);
      setUsers((prev) => prev.map((item) => (item.id === u.id ? res.data : item)));
      setExpandedId(null);
      setInlineForm(null);
    } catch (err) {
      alert(err.response?.data?.detail || 'Error al actualizar el usuario.');
    } finally {
      setSavingInline(false);
    }
  };

  const tabs = [
    { id: 'appearance', label: 'Apariencia', icon: Palette },
    ...(isAdmin ? [{ id: 'users', label: 'Usuarios y accesos', icon: Users }] : []),
  ];

  return (
    <div className="flex-1 flex flex-col overflow-hidden">
      <ControlPanel
        onHome={onHome}
        breadcrumbs={[
          { label: 'Configuración' },
          { label: activeTab === 'users' ? 'Usuarios y accesos' : 'Apariencia' },
        ]}
        onNew={activeTab === 'users' && isAdmin ? () => setCreateOpen(true) : null}
        newButtonLabel="Nuevo usuario"
        showViewSwitcher={false}
        extraButtons={
          <div className="flex items-center space-x-0.5 bg-slate-100 p-0.5 rounded-md border border-slate-200 text-xs font-medium">
            {tabs.map((t) => {
              const Icon = t.icon;
              const active = activeTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveTab(t.id)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded transition cursor-pointer ${
                    active ? 'bg-white text-slate-900 shadow-2xs font-semibold' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{t.label}</span>
                </button>
              );
            })}
          </div>
        }
      />

      <div className="flex-1 overflow-auto p-4 sm:p-6">
        {activeTab === 'appearance' ? (
          <div className="max-w-3xl space-y-5">
            <div className="erp-card p-5 space-y-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900">Tema del aplicativo</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Elige cómo quieres visualizar el ERP. El cambio se aplica de inmediato y se guarda en este dispositivo.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {/* Opción Claro */}
                <button
                  type="button"
                  onClick={() => onChangeTheme('light')}
                  className={`text-left rounded-lg border p-3.5 transition cursor-pointer ${
                    theme === 'light'
                      ? 'border-[#0f5f73] bg-[#f0f7f9]'
                      : 'border-slate-200 bg-white hover:bg-slate-50'
                  }`}
                >
                  <div className="h-24 rounded-md border border-slate-200 bg-[#f7f9fb] overflow-hidden flex mb-3" aria-hidden="true">
                    <div className="w-1/4 bg-white border-r border-slate-200 p-2 space-y-1.5">
                      <div className="w-4 h-4 rounded bg-[#0f5f73]" />
                      <div className="h-1.5 w-full rounded bg-slate-200" />
                      <div className="h-1.5 w-4/5 rounded bg-[#cbe2e8]" />
                      <div className="h-1.5 w-3/4 rounded bg-slate-200" />
                    </div>
                    <div className="flex-1 p-2.5 space-y-2">
                      <div className="h-2 w-1/3 rounded bg-slate-300" />
                      <div className="h-12 rounded border border-slate-200 bg-white p-2 space-y-1.5">
                        <div className="h-1.5 w-2/3 rounded bg-slate-200" />
                        <div className="h-1.5 w-1/2 rounded bg-slate-100" />
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Sun className="w-4 h-4 text-slate-600" />
                      <div>
                        <div className="text-sm font-semibold text-slate-900">Modo claro</div>
                        <div className="text-[11px] text-slate-500">Sobrio y luminoso (actual)</div>
                      </div>
                    </div>
                    {theme === 'light' && (
                      <span className="w-5 h-5 rounded-full bg-[#0f5f73] text-white flex items-center justify-center">
                        <Check className="w-3 h-3" />
                      </span>
                    )}
                  </div>
                </button>

                {/* Opción Oscuro */}
                <button
                  type="button"
                  onClick={() => onChangeTheme('dark')}
                  className={`text-left rounded-lg border p-3.5 transition cursor-pointer ${
                    theme === 'dark'
                      ? 'border-[#0f5f73] bg-[#f0f7f9]'
                      : 'border-slate-200 bg-white hover:bg-slate-50'
                  }`}
                >
                  <div className="h-24 rounded-md border border-[#273240] bg-[#0e1319] overflow-hidden flex mb-3" aria-hidden="true">
                    <div className="w-1/4 bg-[#11171f] border-r border-[#273240] p-2 space-y-1.5">
                      <div className="w-4 h-4 rounded bg-[#2d95ae]" />
                      <div className="h-1.5 w-full rounded bg-[#273240]" />
                      <div className="h-1.5 w-4/5 rounded bg-[#2d95ae]/60" />
                      <div className="h-1.5 w-3/4 rounded bg-[#273240]" />
                    </div>
                    <div className="flex-1 p-2.5 space-y-2">
                      <div className="h-2 w-1/3 rounded bg-[#334155]" />
                      <div className="h-12 rounded border border-[#273240] bg-[#151c24] p-2 space-y-1.5">
                        <div className="h-1.5 w-2/3 rounded bg-[#334155]" />
                        <div className="h-1.5 w-1/2 rounded bg-[#273240]" />
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Moon className="w-4 h-4 text-slate-600" />
                      <div>
                        <div className="text-sm font-semibold text-slate-900">Modo oscuro</div>
                        <div className="text-[11px] text-slate-500">Grafito descansado para la vista</div>
                      </div>
                    </div>
                    {theme === 'dark' && (
                      <span className="w-5 h-5 rounded-full bg-[#0f5f73] text-white flex items-center justify-center">
                        <Check className="w-3 h-3" />
                      </span>
                    )}
                  </div>
                </button>
              </div>
            </div>

            {!isAdmin && (
              <div className="erp-card p-4 flex items-center gap-3 text-xs text-slate-600">
                <Shield className="w-4 h-4 text-slate-400 shrink-0" />
                <span>La creación y gestión de cuentas de empleados solo está disponible para el administrador.</span>
              </div>
            )}
          </div>
        ) : (
          /* TAB USUARIOS Y ACCESOS */
          <div className="max-w-5xl space-y-3">
            {userError && (
              <div className="p-3 rounded-md border border-rose-200 bg-rose-50 text-rose-700 text-xs">
                {userError}
              </div>
            )}

            <div className="erp-card overflow-x-auto">
              <table className="w-full min-w-[680px] text-left text-xs border-collapse">
                <thead className="bg-white border-b border-slate-200 text-slate-600 text-[11px] font-semibold">
                  <tr>
                    <th className="py-2.5 px-4">Usuario / correo</th>
                    <th className="py-2.5 px-3">Rol</th>
                    <th className="py-2.5 px-3">Sede</th>
                    <th className="py-2.5 px-3 text-center">Estado</th>
                    <th className="py-2.5 px-3 w-10 text-right"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loadingUsers ? (
                    <tr>
                      <td colSpan="5" className="py-10 text-center text-slate-400">
                        Cargando usuarios...
                      </td>
                    </tr>
                  ) : users.length === 0 ? (
                    <tr>
                      <td colSpan="5" className="py-10 text-center text-slate-400">
                        No hay usuarios registrados.
                      </td>
                    </tr>
                  ) : (
                    users.map((u) => {
                      const isExpanded = expandedId === u.id;
                      const isSelf = u.id === currentUser?.id;
                      return (
                        <React.Fragment key={u.id}>
                          <tr
                            onClick={() => handleToggleExpand(u)}
                            className={`cursor-pointer transition-colors ${
                              isExpanded ? 'bg-[#f4f8f9] border-l-[3px] border-l-[#0f5f73]' : 'hover:bg-slate-50/70'
                            }`}
                          >
                            <td className="py-3 px-4">
                              <div className="erp-link text-xs">
                                {u.name} {isSelf && <span className="text-[10px] font-normal text-slate-400">(tú)</span>}
                              </div>
                              <div className="text-[11px] text-slate-500 mt-0.5">{u.email}</div>
                            </td>
                            <td className="py-3 px-3 text-slate-700">
                              {u.role === 'admin' ? 'Administrador' : 'Empleado'}
                            </td>
                            <td className="py-3 px-3 text-slate-600">{u.city || '—'}</td>
                            <td className="py-3 px-3 text-center">
                              <span
                                className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-medium border ${
                                  u.active
                                    ? 'bg-slate-50 text-slate-700 border-slate-200'
                                    : 'bg-rose-50 text-rose-700 border-rose-200'
                                }`}
                              >
                                {u.active ? 'Activo' : 'Inactivo'}
                              </span>
                            </td>
                            <td className="py-3 px-3 text-right text-slate-400">
                              {isExpanded ? <ChevronUp className="w-4 h-4 text-[#0f5f73] inline" /> : <ChevronDown className="w-4 h-4 inline" />}
                            </td>
                          </tr>

                          {isExpanded && inlineForm && (
                            <tr className="erp-expanded-panel">
                              <td colSpan="5" className="px-5 py-4">
                                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                                  <div>
                                    <label className="block text-[11px] text-slate-500 mb-1">Nombre completo</label>
                                    <input
                                      type="text"
                                      value={inlineForm.name}
                                      onChange={(e) => setInlineForm({ ...inlineForm, name: e.target.value })}
                                      className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded focus:outline-none focus:border-[#0f5f73]"
                                    />
                                  </div>
                                  <div>
                                    <label className="block text-[11px] text-slate-500 mb-1">Rol</label>
                                    <select
                                      value={inlineForm.role}
                                      disabled={isSelf}
                                      onChange={(e) => setInlineForm({ ...inlineForm, role: e.target.value })}
                                      className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded focus:outline-none focus:border-[#0f5f73] disabled:opacity-60"
                                    >
                                      <option value="employee">Empleado</option>
                                      <option value="admin">Administrador</option>
                                    </select>
                                  </div>
                                  <div>
                                    <label className="block text-[11px] text-slate-500 mb-1">Sede asignada</label>
                                    <select
                                      value={inlineForm.city}
                                      onChange={(e) => setInlineForm({ ...inlineForm, city: e.target.value })}
                                      className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded focus:outline-none focus:border-[#0f5f73]"
                                    >
                                      {BRANCHES.map((b) => (
                                        <option key={b} value={b}>
                                          {b}
                                        </option>
                                      ))}
                                    </select>
                                  </div>
                                  <div>
                                    <label className="block text-[11px] text-slate-500 mb-1">Nueva contraseña (opcional)</label>
                                    <input
                                      type="password"
                                      placeholder="Dejar vacío para conservar"
                                      value={inlineForm.password}
                                      onChange={(e) => setInlineForm({ ...inlineForm, password: e.target.value })}
                                      className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded focus:outline-none focus:border-[#0f5f73]"
                                    />
                                  </div>
                                </div>
                                <div className="mt-3 pt-3 border-t border-slate-200/70 flex items-center justify-between gap-2">
                                  <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                                    <input
                                      type="checkbox"
                                      disabled={isSelf}
                                      checked={inlineForm.active}
                                      onChange={(e) => setInlineForm({ ...inlineForm, active: e.target.checked })}
                                      className="rounded border-slate-300 text-[#0f5f73]"
                                    />
                                    <span>Cuenta activa (puede iniciar sesión)</span>
                                  </label>
                                  <button
                                    type="button"
                                    disabled={savingInline}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleSaveInline(u);
                                    }}
                                    className="erp-btn-primary px-4 py-1.5 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
                                  >
                                    <Save className="w-3.5 h-3.5" />
                                    <span>{savingInline ? 'Guardando...' : 'Guardar'}</span>
                                  </button>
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
              <div className="px-4 py-2 border-t border-slate-100 bg-slate-50/40 text-[11px] text-slate-500">
                Clic en un usuario para editar sus datos, sede, estado o restablecer contraseña.
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Modal Crear Usuario */}
      {createOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white rounded-lg shadow-xl max-w-md w-full p-5 border border-slate-200">
            <div className="flex items-start justify-between pb-3 border-b border-slate-100 mb-4">
              <div>
                <h3 className="text-base font-semibold text-slate-900">Nuevo usuario</h3>
                <p className="text-xs text-slate-500 mt-0.5">Crea acceso al ERP para un empleado del negocio</p>
              </div>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="p-1 rounded text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateUser} className="space-y-3.5 text-xs">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Nombre completo *</label>
                <input
                  type="text"
                  required
                  placeholder="Ej. María Gómez"
                  value={createForm.name}
                  onChange={(e) => setCreateForm({ ...createForm, name: e.target.value })}
                  className="w-full px-3 py-2 bg-white border border-slate-200 rounded-md focus:outline-none focus:border-[#0f5f73]"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Correo electrónico *</label>
                <input
                  type="email"
                  required
                  placeholder="empleado@gruposoluciones.com"
                  value={createForm.email}
                  onChange={(e) => setCreateForm({ ...createForm, email: e.target.value })}
                  className="w-full px-3 py-2 bg-white border border-slate-200 rounded-md focus:outline-none focus:border-[#0f5f73]"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Contraseña inicial * (mín. 6 caracteres)</label>
                <input
                  type="password"
                  required
                  minLength={6}
                  placeholder="••••••••"
                  value={createForm.password}
                  onChange={(e) => setCreateForm({ ...createForm, password: e.target.value })}
                  className="w-full px-3 py-2 bg-white border border-slate-200 rounded-md focus:outline-none focus:border-[#0f5f73]"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Rol</label>
                  <select
                    value={createForm.role}
                    onChange={(e) => setCreateForm({ ...createForm, role: e.target.value })}
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-md focus:outline-none focus:border-[#0f5f73]"
                  >
                    <option value="employee">Empleado</option>
                    <option value="admin">Administrador</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Sede</label>
                  <select
                    value={createForm.city}
                    onChange={(e) => setCreateForm({ ...createForm, city: e.target.value })}
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-md focus:outline-none focus:border-[#0f5f73]"
                  >
                    {BRANCHES.map((b) => (
                      <option key={b} value={b}>
                        {b}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="px-3.5 py-1.5 rounded-md border border-slate-200 text-slate-600 hover:bg-slate-50 font-medium cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="erp-btn-primary px-4 py-1.5 font-medium inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{creating ? 'Creando...' : 'Crear usuario'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
