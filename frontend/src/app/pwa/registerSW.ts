export interface SwRegistrationCallbacks {
  onUpdateAvailable?: (registration: ServiceWorkerRegistration) => void;
  onRegistered?: (registration: ServiceWorkerRegistration) => void;
}

/**
 * Registers the service worker only in production builds so Vite HMR/dev
 * sessions are never polluted with cached assets.
 */
export function registerServiceWorker(callbacks: SwRegistrationCallbacks = {}): () => void {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return () => {};
  }

  if (!import.meta.env.PROD) {
    return () => {};
  }

  let registration: ServiceWorkerRegistration | undefined;
  let refreshing = false;

  const handleControllerChange = () => {
    if (refreshing) return;
    refreshing = true;
    window.location.reload();
  };

  navigator.serviceWorker.addEventListener('controllerchange', handleControllerChange);

  const register = async () => {
    try {
      registration = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
      callbacks.onRegistered?.(registration);

      if (registration.waiting && navigator.serviceWorker.controller) {
        callbacks.onUpdateAvailable?.(registration);
      }

      registration.addEventListener('updatefound', () => {
        const installing = registration?.installing;
        if (!installing) return;

        installing.addEventListener('statechange', () => {
          if (
            installing.state === 'installed' &&
            navigator.serviceWorker.controller &&
            registration
          ) {
            callbacks.onUpdateAvailable?.(registration);
          }
        });
      });
    } catch {
      // Service worker registration failure must not block normal app usage
    }
  };

  if (document.readyState === 'complete') {
    void register();
  } else {
    window.addEventListener('load', () => void register(), { once: true });
  }

  return () => {
    navigator.serviceWorker.removeEventListener('controllerchange', handleControllerChange);
  };
}

export function applyServiceWorkerUpdate(registration: ServiceWorkerRegistration | null): void {
  if (!registration?.waiting) return;
  registration.waiting.postMessage({ type: 'SKIP_WAITING' });
}
