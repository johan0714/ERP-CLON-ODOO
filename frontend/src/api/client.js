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

// Caché SWR en memoria para navegación instantánea (0 ms) entre módulos
const memoryCache = new Map();

function buildCacheKey(url = '', params = undefined) {
  const cleanUrl = url.startsWith('/') ? url : `/${url}`;
  if (!params || typeof params !== 'object') return cleanUrl;
  const entries = Object.entries(params)
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .sort(([a], [b]) => a.localeCompare(b));
  if (entries.length === 0) return cleanUrl;
  return `${cleanUrl}?${entries.map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`).join('&')}`;
}

export function getCached(url, params) {
  const key = buildCacheKey(url, params);
  return memoryCache.has(key) ? memoryCache.get(key) : undefined;
}

export function setCached(url, params, data) {
  const key = buildCacheKey(url, params);
  memoryCache.set(key, data);
}

export function clearApiCache() {
  memoryCache.clear();
}

// Interceptor para inyectar token JWT automáticamente
api.interceptors.request.use((config) => {
  const token = localStorage.getItem('erp_token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// Cachear GET exitosos e invalidar caché ante cualquier cambio (POST/PUT/PATCH/DELETE)
api.interceptors.response.use(
  (response) => {
    const method = (response.config?.method || 'get').toLowerCase();
    const reqUrl = response.config?.url || '';
    if (method === 'get' && response.data !== undefined && !reqUrl.includes('/auth/')) {
      const key = buildCacheKey(reqUrl, response.config?.params);
      memoryCache.set(key, response.data);
    } else if (method !== 'get') {
      memoryCache.clear();
    }
    return response;
  },
  (error) => {
    const reqUrl = error.config?.url || '';
    if (error.response?.status === 401 && !reqUrl.includes('/auth/login')) {
      memoryCache.clear();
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
