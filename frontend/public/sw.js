/* ==========================================================================
 * RPSIT CONNECT — Service Worker (Safe Static Shell & Offline Fallback)
 *
 * SECURITY & PRIVACY GUARANTEES:
 * - Caches ONLY explicitly allowlisted static application assets.
 * - NEVER caches API requests (/api/*, /auth/*), non-GET requests,
 *   cross-origin responses, authenticated requests, or private attachments.
 * - Navigations use Network-First so authenticated views are never stale;
 *   when offline, falls back cleanly to /offline.html.
 * - Versioned cache prefix guarantees stale assets are purged on update.
 * ========================================================================== */

const CACHE_VERSION = 'v1';
const STATIC_CACHE = `rpsit-connect-static-${CACHE_VERSION}`;

const PRECACHE_URLS = [
  '/offline.html',
  '/manifest.webmanifest',
  '/icons/favicon.svg',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
];

const NEVER_CACHE_PATH_PREFIXES = ['/api/', '/auth/', '/health/'];

function isNeverCacheRequest(request, url) {
  if (request.method !== 'GET') return true;
  if (url.origin !== self.location.origin) return true;
  if (request.headers.has('authorization')) return true;

  for (const prefix of NEVER_CACHE_PATH_PREFIXES) {
    if (url.pathname.startsWith(prefix)) return true;
  }

  // Never cache signed/private download URLs or query-tokenized media requests
  if (
    url.searchParams.has('token') ||
    url.searchParams.has('signature') ||
    url.searchParams.has('X-Amz-Signature')
  ) {
    return true;
  }

  return false;
}

function isImmutableStaticAsset(url) {
  return (
    url.pathname.startsWith('/assets/') ||
    url.pathname.startsWith('/icons/') ||
    url.pathname === '/manifest.webmanifest' ||
    url.pathname === '/offline.html'
  );
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(STATIC_CACHE)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .catch(() => {
        // Allow installation to proceed even if a single optional asset fails temporarily
      }),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith('rpsit-connect-') && key !== STATIC_CACHE)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);

  if (isNeverCacheRequest(request, url)) {
    return;
  }

  // Navigation requests: strictly Network-First, falling back to /offline.html when offline.
  // Never serves cached authenticated responses or stale route HTML.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(async () => {
        const cache = await caches.open(STATIC_CACHE);
        const fallback = await cache.match('/offline.html');
        return (
          fallback ||
          new Response(
            'You are currently offline. Live complaint submission and tracking require an internet connection.',
            {
              status: 503,
              statusText: 'Service Unavailable',
              headers: { 'Content-Type': 'text/plain; charset=utf-8' },
            },
          )
        );
      }),
    );
    return;
  }

  // Static versioned assets (/assets/*, /icons/*, manifest, offline page): Cache-First
  if (isImmutableStaticAsset(url)) {
    event.respondWith(
      caches.open(STATIC_CACHE).then(async (cache) => {
        const cached = await cache.match(request);
        if (cached) return cached;

        const response = await fetch(request);
        if (response && response.ok && response.type === 'basic') {
          const cacheControl = response.headers.get('cache-control') || '';
          if (!cacheControl.includes('no-store') && !cacheControl.includes('private')) {
            cache.put(request, response.clone());
          }
        }
        return response;
      }),
    );
  }
});

/* ==========================================================================
 * Push Notification Readiness (No hardcoded keys, no fake notifications)
 * Future backend integration will deliver signed Web Push payloads.
 * ========================================================================== */

self.addEventListener('push', (event) => {
  if (!event.data) return;

  let payload;
  try {
    payload = event.data.json();
  } catch {
    payload = { title: 'RPSIT CONNECT', body: event.data.text() };
  }

  const title = typeof payload.title === 'string' ? payload.title : 'RPSIT CONNECT';
  const body = typeof payload.body === 'string' ? payload.body : '';
  const rawUrl = typeof payload.url === 'string' ? payload.url : '/';

  // Only allow same-origin relative notification target URLs
  const safeUrl = rawUrl.startsWith('/') && !rawUrl.startsWith('//') ? rawUrl : '/';

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: '/icons/icon-192.png',
      badge: '/icons/icon-192.png',
      tag: typeof payload.tag === 'string' ? payload.tag : undefined,
      data: { url: safeUrl },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();

  const rawTarget =
    event.notification.data && typeof event.notification.data.url === 'string'
      ? event.notification.data.url
      : '/';
  const targetUrl =
    rawTarget.startsWith('/') && !rawTarget.startsWith('//') ? rawTarget : '/';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if ('focus' in client) {
          client.focus();
          if ('navigate' in client) {
            return client.navigate(targetUrl);
          }
          return client;
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    }),
  );
});
