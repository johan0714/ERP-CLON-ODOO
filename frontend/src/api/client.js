import axios from 'axios';

// Normalizar la URL del backend tanto para local como para Render / Vercel
let rawUrl = import.meta.env.VITE_API_URL || 'http://127.0.0.1:8000/api';

// Si Render inyecta solo el nombre del servicio ('erp-odoo-backend'), completar con '.onrender.com'
if (!rawUrl.includes('.') && !rawUrl.includes('localhost') && !rawUrl.includes('127.0.0.1')) {
  rawUrl = `${rawUrl}.onrender.com`;
}

if (!rawUrl.startsWith('http://') && !rawUrl.startsWith('https://')) {
  rawUrl = `https://${rawUrl}`;
}
if (!rawUrl.endsWith('/api')) {
  rawUrl = rawUrl.endsWith('/') ? `${rawUrl}api` : `${rawUrl}/api`;
}

const api = axios.create({
  baseURL: rawUrl,
  headers: {
    'Content-Type': 'application/json',
  },
});

// Interceptor para inyectar token JWT automáticamente
api.interceptors.request.use((config) => {
  const token = localStorage.getItem('erp_token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// Si el token expira o es inválido (401 fuera de /auth/login), limpiar sesión y volver al login
api.interceptors.response.use(
  (response) => response,
  (error) => {
    const reqUrl = error.config?.url || '';
    if (error.response?.status === 401 && !reqUrl.includes('/auth/login')) {
      localStorage.removeItem('erp_token');
      localStorage.removeItem('erp_user');
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new Event('erp:unauthorized'));
      }
    }
    return Promise.reject(error);
  }
);

/**
 * Adjunta el token JWT como query param ?token= para enlaces directos de descarga/impresión
 * (PDF, XML, ZIP, Tirilla 80mm, Excel, Logo, QR) que el navegador abre sin header Authorization.
 */
export function withAuthToken(pathOrUrl) {
  const token = localStorage.getItem('erp_token');
  const full = pathOrUrl.startsWith('http')
    ? pathOrUrl
    : `${api.defaults.baseURL}${pathOrUrl.startsWith('/') ? '' : '/'}${pathOrUrl}`;
  if (!token) return full;
  const sep = full.includes('?') ? '&' : '?';
  return `${full}${sep}token=${encodeURIComponent(token)}`;
}

export default api;
