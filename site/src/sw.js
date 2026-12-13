/* Offline PWA Service Worker for Beibei Libros */
const CACHE = 'beibei-libros-v3';
const CORE = [
  '/assets/styles.css',
  '/assets/site.js',
  '/assets/reader.js',
  '/manifest.webmanifest',
  '/libros/',
  '/progreso/',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((c) => c.addAll(CORE)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('beibei-libros-') && k !== CACHE).map((k) => caches.delete(k))))
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  if (['t', 'session', 'session_id', 'token'].some((key) => url.searchParams.has(key))) return;

  if (url.pathname.startsWith('/media/') || url.pathname.startsWith('/assets/')) {
    event.respondWith(
      caches.match(event.request).then((cached) => cached || fetch(event.request).then((resp) => {
        if (resp.ok) {
          const copy = resp.clone();
          caches.open(CACHE).then((c) => c.put(event.request, copy));
        }
        return resp;
      }))
    );
    return;
  }

  event.respondWith(
    fetch(event.request).then((resp) => {
      if (resp.ok && (url.pathname.startsWith('/libros/') || url.pathname === '/progreso/' || url.pathname === '/')) {
        const copy = resp.clone();
        caches.open(CACHE).then((c) => c.put(event.request, copy));
      }
      return resp;
    }).catch(() => caches.match(event.request))
  );
});
