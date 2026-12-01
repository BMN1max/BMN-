/* BMN Community service worker — delivery/cache/update layer only.
   SUPABASE = source of truth · FRONTEND = application · SERVICE WORKER = static delivery + updates.
   Never caches: Supabase/API traffic, private media, realtime, non-GET requests, range/media requests.
   v1.0.9: network-first WITH A TIMEOUT. A slow or hanging connection now falls back to the saved copy
   after a few seconds instead of leaving a blank white screen.
   v1.1.0: Web Push (push, notificationclick, pushsubscriptionchange). Delivery/cache behaviour above is unchanged. */
const CACHE_NAME = 'bmn-application-v1.1.0';
const SHELL = ['/', '/index.html', '/manifest.webmanifest', '/bmn-icon.svg', '/bmn-icon-192.png'];
const NAV_TIMEOUT_MS = 3500;     // page loads: give the network 3.5 s, then use the saved copy
const ASSET_TIMEOUT_MS = 5000;   // icons, manifest and other same-origin files

self.addEventListener('install', (event) => {
  self.skipWaiting();
  // Warm the app shell so the very first slow/offline open still has something to show.
  // Each file is added on its own so one missing file can never break installation.
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      Promise.all(SHELL.map((u) => cache.add(new Request(u, { cache: 'reload' })).catch(() => undefined)))
    )
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((names) => Promise.all(names.map((n) =>
        // delete only OLD BMN application caches — never unrelated caches
        (n.startsWith('bmn-application-') && n !== CACHE_NAME) ? caches.delete(n) : undefined
      )))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

function timeout(ms) {
  return new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), ms));
}

async function fromCache(request) {
  const cached = await caches.match(request, { ignoreSearch: request.mode === 'navigate' });
  if (cached) return cached;
  if (request.mode === 'navigate') {
    return (await caches.match('/index.html')) || (await caches.match('/'));
  }
  return undefined;
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;                              // never intercept writes
  if (request.headers.has('range')) return;                          // video seeking must hit the network
  if (request.destination === 'video' || request.destination === 'audio') return;

  const url = new URL(request.url);
  if (url.hostname.includes('supabase.co')) return;                  // API, auth, realtime, storage: never cached
  if (url.origin !== self.location.origin) return;                   // no blind cross-origin caching

  const limit = request.mode === 'navigate' ? NAV_TIMEOUT_MS : ASSET_TIMEOUT_MS;

  event.respondWith((async () => {
    const network = fetch(request).then(async (response) => {
      if (response.ok && response.type === 'basic') {
        try {
          const cache = await caches.open(CACHE_NAME);
          await cache.put(request, response.clone());              // keeps the saved copy fresh in the background
        } catch (e) { /* cache failures must never break the network response */ }
      }
      return response;
    });
    try {
      return await Promise.race([network, timeout(limit)]);
    } catch (err) {
      const cached = await fromCache(request);
      if (cached) {
        network.catch(() => undefined);                            // let the slow request finish and refresh the cache
        return cached;
      }
      return network;                                              // nothing saved yet: keep waiting for the network
    }
  })());
});


/* ------------------------------------------------------------------ Web Push ----------------------------------------------------
   The server sends an ENCRYPTED payload { v, id, type, title, body, url, tag, icon, badge, ts } (see notifications/server/payload.js).
   It never contains message text. A notification is always shown for every push: iOS/Safari and Chrome both require that
   (userVisibleOnly), and a push that shows nothing can get the subscription revoked. */
const clip = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, n);
const safePath = (u) => (typeof u === 'string' && /^\/(?!\/|\\)/.test(u) ? u.slice(0, 300) : '/#notifications');

self.addEventListener('push', (event) => {
  let d = {};
  try { d = event.data ? event.data.json() : {}; } catch (_) { d = { body: event.data ? clip(event.data.text(), 120) : '' }; }
  const title = clip(d.title, 100) || 'BMN';
  const options = {
    body: clip(d.body, 240) || 'You have a new notification.',
    icon: typeof d.icon === 'string' && d.icon.charAt(0) === '/' ? d.icon : '/bmn-icon-192.png',
    badge: typeof d.badge === 'string' && d.badge.charAt(0) === '/' ? d.badge : '/bmn-icon-192.png',
    tag: clip(d.tag, 80) || undefined,
    timestamp: Number(d.ts) || Date.now(),
    data: { url: safePath(d.url), id: clip(d.id, 64), type: clip(d.type, 20), test: d.test === true },
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const url = safePath(data.url);
  event.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const mine = wins.find((c) => { try { return new URL(c.url).origin === self.location.origin; } catch (_) { return false; } });
    if (mine) {
      try { await mine.focus(); } catch (_) { /* focus can be refused; the message still reaches the page */ }
      mine.postMessage({ type: 'bmn-notification-click', url, id: data.id || '', kind: data.type || '' });
      return;
    }
    if (self.clients.openWindow) await self.clients.openWindow(url);
  })());
});

// The browser rotated or expired the subscription. Re-subscribe with the same server key and tell any open page so it can
// register the new endpoint (a closed app re-registers on its next start; the old endpoint is removed by the server on its first 404/410).
self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil((async () => {
    try {
      const old = event.oldSubscription;
      const key = old && old.options && old.options.applicationServerKey;
      if (!key) return;
      const sub = await self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
      const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      wins.forEach((c) => c.postMessage({ type: 'bmn-push-resubscribed', endpoint: sub.endpoint }));
    } catch (_) { /* nothing more can be done without a signed-in page */ }
  })());
});
