/* ==========================================================================
   Service Worker — Lune de miel en Polynésie 2027
   Cache complet des pages HTML, CSS, JS, icône PWA, Leaflet & tuiles carte
   ========================================================================== */
const CACHE_STATIC = 'ldm-polynesie-static-v10';
const CACHE_TILES  = 'ldm-polynesie-tiles-v10';
const MAX_TILES    = 450;

const PRECACHE_LOCAL = [
  './',
  './index.html',
  './hotels.html',
  './programme.html',
  './savoir.html',
  './bagage.html',
  './styles.css',
  './app.js',
  './manifest.webmanifest',
  './icon.svg',
  './polynesie-2027.kml'
];

const PRECACHE_CDN = [
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css',
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_STATIC).then(async (cache) => {
      await cache.addAll(PRECACHE_LOCAL);
      for (const url of PRECACHE_CDN) {
        try { await cache.add(url); } catch (e) {}
      }
    }).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => k !== CACHE_STATIC && k !== CACHE_TILES)
          .map((k) => caches.delete(k))
      )
    ).then(() => self.clients.claim())
  );
});

async function trimCache(cacheName, maxItems) {
  const cache = await caches.open(cacheName);
  const keys = await cache.keys();
  if (keys.length > maxItems) {
    const toDelete = keys.slice(0, keys.length - maxItems);
    await Promise.all(toDelete.map((req) => cache.delete(req)));
  }
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);

  // 1. Map tiles (ArcGIS) -> Cache-First with background cap for offline lagoon viewing
  if (url.hostname.includes('arcgisonline.com')) {
    event.respondWith(
      caches.open(CACHE_TILES).then(async (cache) => {
        const hit = await cache.match(req);
        if (hit) return hit;
        try {
          const net = await fetch(req);
          if (net && (net.ok || net.type === 'opaque')) {
            cache.put(req, net.clone());
            trimCache(CACHE_TILES, MAX_TILES);
          }
          return net;
        } catch (e) {
          return hit || Response.error();
        }
      })
    );
    return;
  }

  // 2. CDN Libraries (Leaflet) -> Cache-First
  if (url.hostname.includes('unpkg.com')) {
    event.respondWith(
      caches.open(CACHE_STATIC).then(async (cache) => {
        const hit = await cache.match(req);
        if (hit) return hit;
        const net = await fetch(req);
        if (net && net.ok) cache.put(req, net.clone());
        return net;
      })
    );
    return;
  }

  // 3. Same-origin HTML, CSS, JS, SVG, manifest -> Stale-While-Revalidate
  if (url.origin === self.location.origin) {
    event.respondWith(
      caches.open(CACHE_STATIC).then(async (cache) => {
        const cached = await cache.match(req, { ignoreSearch: true });
        const networkPromise = fetch(req).then((net) => {
          if (net && net.ok) cache.put(req, net.clone());
          return net;
        }).catch(() => null);

        if (cached) return cached;
        const net = await networkPromise;
        if (net) return net;
        if (req.mode === 'navigate') {
          return (await cache.match('./index.html')) || Response.error();
        }
        return Response.error();
      })
    );
  }
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'PRECACHE_ALL') {
    event.waitUntil(
      caches.open(CACHE_STATIC).then(async (cache) => {
        await cache.addAll(PRECACHE_LOCAL);
        for (const url of PRECACHE_CDN) {
          try { await cache.add(url); } catch (e) {}
        }
        const clients = await self.clients.matchAll();
        clients.forEach((c) => c.postMessage({ type: 'PRECACHE_DONE' }));
      })
    );
  }
});
