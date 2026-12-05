/* ホリバト service worker.
   CACHE_VERSION is stamped by build.sh from a hash of the published app shell. */
const CACHE_VERSION = '97703e7ce9aa';
const CACHE = 'horibato-' + CACHE_VERSION;
const SHELL = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icon-192.png',
  './icon-512.png',
  './icon-512-maskable.png',
  './apple-touch-icon.png'
];
// Script only (not signalling / WebSocket). Optional precache for offline vs-CPU.
const PEER_CDNS = [
  'https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js',
  'https://cdn.jsdelivr.net/npm/peerjs@1.5.4/dist/peerjs.min.js'
];

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })));
    try {
      await cache.add(new Request(PEER_CDNS[0], { mode: 'cors', cache: 'reload' }));
    } catch (e) {}
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys
      .filter(k => k.startsWith('horibato-') && k !== CACHE)
      .map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  let url;
  try { url = new URL(req.url); } catch (e) { return; }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

  const isPeerScript = PEER_CDNS.indexOf(url.href) !== -1;
  // Never intercept cross-origin traffic (PeerJS signalling, WebSockets, other CDNs),
  // except the PeerJS library script itself (stale-while-revalidate).
  if (url.origin !== self.location.origin && !isPeerScript) return;
  // Let the browser update this worker; do not serve sw.js from the cache.
  if (url.pathname.endsWith('/sw.js')) return;

  if (isPeerScript) {
    event.respondWith(staleWhileRevalidate(req));
    return;
  }

  const isNav = req.mode === 'navigate'
    || req.destination === 'document'
    || /\/index\.html$/.test(url.pathname)
    || /\/$/.test(url.pathname);
  if (isNav) {
    event.respondWith(networkFirst(req));
    return;
  }

  const isShell = /\/(manifest\.webmanifest|icon-192\.png|icon-512\.png|icon-512-maskable\.png|apple-touch-icon\.png)$/.test(url.pathname);
  if (isShell) {
    event.respondWith(cacheFirst(req));
    return;
  }
  // Other same-origin files (tests, sources): do not intercept.
});

async function networkFirst(req) {
  const cache = await caches.open(CACHE);
  try {
    const fresh = await fetch(req);
    if (fresh && fresh.ok) cache.put(req, fresh.clone());
    return fresh;
  } catch (err) {
    const cached = await cache.match(req)
      || await cache.match('./index.html')
      || await cache.match('./');
    if (cached) return cached;
    throw err;
  }
}

async function cacheFirst(req) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(req);
  if (cached) return cached;
  const fresh = await fetch(req);
  if (fresh && fresh.ok) cache.put(req, fresh.clone());
  return fresh;
}

async function staleWhileRevalidate(req) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(req);
  const fetching = fetch(req).then(res => {
    if (res && res.ok) cache.put(req, res.clone());
    return res;
  }).catch(() => null);
  if (cached) {
    fetching.catch(() => {});
    return cached;
  }
  const fresh = await fetching;
  if (fresh) return fresh;
  return new Response('', { status: 504, statusText: 'offline' });
}
