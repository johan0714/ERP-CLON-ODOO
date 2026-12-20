import React, { useState } from 'react';
import api from '../../api/client';
import { ShieldCheck, UserCheck, Lock, Mail, Eye, EyeOff, MapPin, AlertCircle, RefreshCw } from 'lucide-react';

function BrandMarkGS() {
  return (
    <div
      className="w-11 h-11 rounded-lg shrink-0 flex items-center justify-center border border-slate-400/30"
      style={{
        background: 'linear-gradient(135deg, #1d4ed8 0%, #0c1a35 58%, #047857 100%)',
      }}
      aria-hidden="true"
    >
      <svg viewBox="0 0 32 32" className="w-7 h-7" fill="none">
        <path
          d="M16 3L27 9.2V22.8L16 29L5 22.8V9.2L16 3Z"
          stroke="rgba(255,255,255,0.25)"
          strokeWidth="1.2"
        />
        <text
          x="16"
          y="20.5"
          textAnchor="middle"
          fill="#FFFFFF"
          fontSize="13.5"
          fontWeight="800"
          fontFamily="Barlow, system-ui, sans-serif"
          letterSpacing="-0.6"
        >
          GS
        </text>
      </svg>
    </div>
  );
}

export default function LoginView({ onLoginSuccess }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleLogin = async (e, quickEmail = null, quickPass = null) => {
    if (e) e.preventDefault();
    const loginEmail = quickEmail || email;
    const loginPassword = quickPass || password;

    try {
      setLoading(true);
      setError('');
      const res = await api.post('/auth/login', {
        email: loginEmail,
        password: loginPassword,
      });

      localStorage.setItem('erp_token', res.data.access_token);
      localStorage.setItem('erp_user', JSON.stringify(res.data.user));
      onLoginSuccess(res.data.user);
    } catch (err) {
      if (err.response?.data?.detail) {
        setError(err.response.data.detail);
      } else if (err.message && err.message.includes('Network Error')) {
        setError(
          'El servidor en la nube está iniciando (Cold Start de Render). Espera unos 10 a 20 segundos y vuelve a intentar.'
        );
      } else if (err.message) {
        setError(`No se pudo conectar (${err.message}). Servidor: ${api.defaults.baseURL}`);
      } else {
        setError('No se pudo iniciar sesión. Revisa tu correo y contraseña.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="min-h-screen flex flex-col lg:flex-row bg-white"
      style={{ fontFamily: 'var(--font-body)' }}
    >
      {/* Panel de marca Acero Marino (coherente con la barra lateral del ERP) */}
      <aside
        className="relative lg:w-[52%] text-slate-100 px-6 py-8 sm:px-12 lg:px-16 lg:py-12 flex flex-col justify-between overflow-hidden"
        style={{
          background: 'linear-gradient(165deg, #0f172a 0%, #0c1a35 58%, #091326 100%)',
        }}
        aria-label="Identidad corporativa Grupo Soluciones Colombia"
      >
        {/* Líneas técnicas sutiles (plano industrial / contabilidad fiscal) */}
        <svg
          className="absolute inset-0 w-full h-full pointer-events-none opacity-20"
          viewBox="0 0 800 900"
          fill="none"
          preserveAspectRatio="xMidYMid slice"
          aria-hidden="true"
        >
          <path
            d="M-80 620 C 140 520, 260 710, 480 610 C 660 528, 740 390, 880 340"
            stroke="#10b981"
            strokeWidth="1.4"
          />
          <path
            d="M-80 675 C 150 575, 275 765, 495 665 C 675 583, 755 445, 895 395"
            stroke="#3b82f6"
            strokeWidth="1.1"
            opacity="0.7"
          />
          <path
            d="M-80 730 C 160 630, 290 820, 510 720 C 690 638, 770 500, 910 450"
            stroke="#64748b"
            strokeWidth="0.9"
            opacity="0.45"
          />
          <circle cx="640" cy="180" r="140" stroke="#334155" strokeWidth="1" strokeDasharray="4 8" />
          <circle cx="640" cy="180" r="6" fill="#10b981" />
        </svg>

        {/* Marca superior */}
        <div className="relative z-10 flex items-center gap-3.5">
          <BrandMarkGS />
          <div>
            <p
              className="text-lg font-bold tracking-tight text-white leading-tight"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Grupo Soluciones
            </p>
            <p className="text-xs text-emerald-400/90 font-medium">
              Lubricantes, filtros y facturación DIAN
            </p>
          </div>
        </div>

        {/* Titular editorial único */}
        <div className="relative z-10 my-8 lg:my-0 max-w-lg">
          <div className="w-10 h-[3px] bg-emerald-500 mb-6" aria-hidden="true" />
          <h1
            className="text-3xl sm:text-4xl lg:text-[44px] font-bold text-white leading-[1.08] tracking-tight"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            Control operativo desde el almacén hasta la factura DIAN
          </h1>
          <p className="mt-4 text-sm sm:text-base text-slate-300 leading-relaxed max-w-md">
            Pedidos, inventario, cartera y facturación electrónica en un solo espacio para las sedes de Santander.
          </p>
        </div>

        {/* Pie de sedes */}
        <div className="relative z-10 pt-5 border-t border-slate-700/70 grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
          <div className="flex items-start gap-2.5">
            <MapPin className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold text-white">Bucaramanga</p>
              <p className="text-slate-400">Gerencia y facturación</p>
            </div>
          </div>
          <div className="flex items-start gap-2.5">
            <MapPin className="w-4 h-4 text-blue-400 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold text-white">El Centro, Barrancabermeja</p>
              <p className="text-slate-400">Almacén y despacho</p>
            </div>
          </div>
        </div>
      </aside>

      {/* Right Clean Form Panel */}
      <main className="flex-1 flex flex-col justify-center items-center px-6 py-10 sm:px-10 lg:px-14 bg-[#f7f8fa]">
        <div className="w-full max-w-[390px]">
          <div className="mb-7">
            <h2
              className="text-2xl sm:text-[28px] font-bold text-[#111820] tracking-tight"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Iniciar sesión
            </h2>
            <p className="text-sm text-slate-600 mt-1">
              Ingresa tus credenciales para acceder al panel ERP.
            </p>
          </div>

          {error && (
            <div
              role="alert"
              className="mb-5 p-3.5 bg-rose-50 border border-rose-200 text-rose-900 text-xs rounded-lg font-medium flex items-start gap-2.5"
            >
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <div className="flex-1 leading-relaxed">
                <p>{error}</p>
                {error.includes('Cold Start') && (
                  <button
                    type="button"
                    onClick={() => handleLogin(null, email || 'admin@empresa.com', password || 'admin123')}
                    className="mt-2 inline-flex items-center gap-1.5 text-xs font-semibold text-rose-900 underline hover:no-underline cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Reintentar conexión</span>
                  </button>
                )}
              </div>
            </div>
          )}

          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label
                htmlFor="login-email"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                Correo electrónico
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="login-email"
                  type="email"
                  required
                  autoComplete="email"
                  placeholder="nombre@empresa.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full pl-10 pr-3.5 py-2.5 bg-white border border-[#cfd7e2] rounded-lg text-sm text-[#111820] placeholder-slate-400 focus:border-[#c87a19] focus:outline-none transition-colors"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="login-password"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                Contraseña
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete="current-password"
                  placeholder="Ingresa tu contraseña"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full pl-10 pr-10 py-2.5 bg-white border border-[#cfd7e2] rounded-lg text-sm text-[#111820] placeholder-slate-400 focus:border-[#c87a19] focus:outline-none transition-colors"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 p-1 rounded cursor-pointer"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full mt-2 py-2.5 px-4 bg-[#1d4ed8] hover:bg-[#1e40af] disabled:opacity-70 text-white rounded-lg font-semibold text-sm transition-colors cursor-pointer flex items-center justify-center gap-2"
            >
              {loading && <RefreshCw className="w-4 h-4 animate-spin text-white" />}
              <span>{loading ? 'Verificando acceso...' : 'Entrar al sistema'}</span>
            </button>
          </form>

          {/* Quick Profiles for Multi-City Access */}
          <div className="mt-8 pt-6 border-t border-[#dde3ec]">
            <p className="text-xs font-medium text-slate-500 mb-3">
              Acceso rápido por perfil de sede
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={loading}
                onClick={() => handleLogin(null, 'admin@empresa.com', 'admin123')}
                className="p-3 bg-white border border-[#dde3ec] border-l-[3px] border-l-[#047857] rounded-lg hover:bg-emerald-50/40 hover:border-emerald-300 transition-colors text-left cursor-pointer disabled:opacity-60"
              >
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[#0f172a]">
                  <ShieldCheck className="w-4 h-4 text-[#047857] shrink-0" />
                  <span>Administrador</span>
                </div>
                <div className="text-[11px] text-slate-500 mt-1">Gerencia, Bucaramanga</div>
              </button>

              <button
                type="button"
                disabled={loading}
                onClick={() => handleLogin(null, 'empleado@empresa.com', 'empleado123')}
                className="p-3 bg-white border border-[#dde3ec] border-l-[3px] border-l-[#1d4ed8] rounded-lg hover:bg-blue-50/40 hover:border-blue-300 transition-colors text-left cursor-pointer disabled:opacity-60"
              >
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[#0f172a]">
                  <UserCheck className="w-4 h-4 text-[#1d4ed8] shrink-0" />
                  <span>Usuario</span>
                </div>
                <div className="text-[11px] text-slate-500 mt-1">Almacén, El Centro</div>
              </button>
            </div>

            <p className="mt-5 text-[11px] text-slate-400 break-all">
              Servidor: <span className="text-slate-500">{api.defaults.baseURL}</span>
            </p>
          </div>
        </div>
      </main>
    </div>
  );
}
