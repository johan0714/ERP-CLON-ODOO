import { useEffect, useRef } from 'react';

export function triggerGlobalSync() {
  window.dispatchEvent(new CustomEvent('erp:sync-now'));
}

export function notifySynced() {
  window.dispatchEvent(new CustomEvent('erp:synced', { detail: { at: Date.now() } }));
}

/**
 * Sincronización automática en tiempo real multi-usuario:
 *  - Refresca silenciosamente cada `intervalMs` (por defecto 12 segundos) mientras la pestaña está activa.
 *  - Refresca inmediatamente al volver a enfocar la ventana/pestaña.
 *  - Refresca inmediatamente al pulsar el botón global "Sincronizar" del Header.
 */
export default function useAutoSync(syncFn, { intervalMs = 12000, enabled = true } = {}) {
  const fnRef = useRef(syncFn);
  const inFlightRef = useRef(false);

  useEffect(() => {
    fnRef.current = syncFn;
  }, [syncFn]);

  useEffect(() => {
    if (!enabled) return;

    const runSync = async () => {
      if (inFlightRef.current || document.hidden) return;
      inFlightRef.current = true;
      try {
        await fnRef.current?.();
        notifySynced();
      } catch {
        // Silencioso en background para no interrumpir al usuario
      } finally {
        inFlightRef.current = false;
      }
    };

    const timer = setInterval(runSync, intervalMs);
    const onFocus = () => runSync();
    const onVisibility = () => {
      if (!document.hidden) runSync();
    };
    const onManual = () => {
      inFlightRef.current = false;
      runSync();
    };

    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('erp:sync-now', onManual);

    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('erp:sync-now', onManual);
    };
  }, [intervalMs, enabled]);
}
