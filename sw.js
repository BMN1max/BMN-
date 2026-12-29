/* BMN Community service worker — delivery/cache/update layer + Web Push.
   SUPABASE = source of truth · FRONTEND = application · SERVICE WORKER = static delivery + updates.
   Never caches: Supabase/API traffic, private media, realtime, non-GET requests, range/media requests.
   v1.0.9: network-first WITH A TIMEOUT (a slow connection falls back to the saved copy instead of a white screen).
   v1.1.0: Web Push (push, notificationclick, pushsubscriptionchange).
   v1.2.0: complete offline shell + update awareness.
     - The WHOLE app (index.html, every script/stylesheet it uses, the glass files, the Supabase/tus CDN scripts) is downloaded
       and kept current in the background, so going offline right after a deploy still shows the NEW version, never a half-old one.
     - The page is stamped with the build it was served from (window.__BMN_BUILD) and the worker tells it when a newer build is
       ready (message 'bmn-build'), so the page can offer / apply the update instead of silently staying on the old code.
     - v1.2.1: a failed or slow request is never reported as a new version (that caused unwanted "updates" and reloads).
     - v1.2.2: opening the app offline can never end on Safari's "Load failed" page again. If nothing is saved yet (first visit on a new
       address, or the saved copy was cleared) a small BMN page explains it and reloads by itself when the connection returns. The
       worker also saves the shell when it activates, and tells the page when the whole app is saved ('ready' + file count).
     - The shell is re-checked on every online page load, when the app returns to the foreground, when the connection comes
       back and every few minutes while open (page sends 'bmn-check'). Conditional requests only: unchanged files cost no data. */
const CACHE_NAME = 'bmn-application-v1.2.8';
const META_KEY = '/__bmn_meta';
const SHELL = ['/', '/index.html', '/manifest.webmanifest', '/bmn-icon.svg', '/bmn-icon-192.png', '/bmn-icon-180.png', '/bmn-icon-512.png'];
// Files the page loads by building a URL in code (so they are not visible in the HTML text).
const EXTRA = ['/version.json', '/bmn-glass/bmn-glass.js', '/bmn-glass/bmn-glass.css', '/bmn-glass/bmn-glass-lite.css', '/bmn-glass/bmn-glass-flat.css', '/bmn-glass/bmn-glass-skin.css'];
// Third-party scripts the app needs to start. Cached (stale-while-revalidate) so the app also boots offline.
const CDN_HOSTS = ['cdn.jsdelivr.net', 'unpkg.com'];
const NAV_TIMEOUT_MS = 3500;     // page loads: give the network 3.5 s, then use the saved copy
const ASSET_TIMEOUT_MS = 5000;   // icons, manifest and other same-origin files
const SYNC_MIN_GAP_MS = 45000;   // do not re-check the whole shell more often than this

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(syncShell('install', true).catch(() => undefined));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((names) => Promise.all(names.map((n) =>
        // delete only OLD BMN application caches — never unrelated caches
        (n.startsWith('bmn-application-') && n !== CACHE_NAME) ? caches.delete(n) : undefined
      )))
      .then(() => self.clients.claim())
      .then(() => caches.open(CACHE_NAME).then((c) => c.match('/index.html')).then((hit) => (hit ? undefined : syncShell('activate', true).catch(() => undefined))))
  );
});

self.addEventListener('message', (event) => {
  const d = event.data || {};
  if (d.type === 'SKIP_WAITING') self.skipWaiting();
  if (d.type === 'bmn-check') {
    const from = event.source;
    event.waitUntil(syncShell('page', !!d.force, d.path).catch(() => undefined).then(async () => {
      // a skipped (recent) sync still answers, so the page always learns the current build
      try { const m = await caches.match(META_KEY); if (m && from) from.postMessage(Object.assign({ type: 'bmn-build' }, await m.json())); } catch (_) { }
    }));
  }
});

function timeout(ms) {
  return new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), ms));
}

/* Shown instead of the browser's error page when the network is down AND nothing is saved yet. */
function offlinePage() {
  const html = '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="color-scheme" content="light dark"><title>BMN</title>'
    + '<style>html,body{margin:0;height:100%;background:#fff;color:#111;font:16px/1.45 -apple-system,system-ui,sans-serif}@media(prefers-color-scheme:dark){html,body{background:#000;color:#f5f5f5}}'
    + 'main{min-height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:32px;box-sizing:border-box}'
    + '.m{width:68px;height:68px;border-radius:20px;background:#ed1c3d;color:#fff;font-weight:800;font-size:22px;display:grid;place-items:center;margin-bottom:20px}'
    + 'h1{font-size:22px;margin:0 0 8px}p{margin:0 0 20px;max-width:320px;opacity:.7}button{font:600 16px system-ui;padding:13px 26px;border-radius:12px;border:0;background:#ed1c3d;color:#fff}</style></head>'
    + '<body><main><div class="m">BMN</div><h1>You are offline</h1><p>BMN has not been saved on this device yet. Connect once and open the app: it is then saved and opens without a connection.</p>'
    + '<button onclick="location.reload()">Try again</button></main><script>addEventListener("online",function(){location.reload()})</script></body></html>';
  return new Response(html, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
}

/* ---------------------------------------------------------------- shell sync ---------------------------------------------------- */
let syncing = null, lastSync = 0;
// One normal form for a build tag. The page stamp and the sync must compare equal for the SAME file, so weak-validator prefixes
// (a CDN adds W/ when it compresses on the fly) and unsafe characters are removed in one place only.
const tagOf = (r) => String((r && (r.headers.get('etag') || r.headers.get('last-modified') || r.headers.get('content-length'))) || '0')
  .replace(/^W\//, '').replace(/[^\w.\-"/: ]/g, '').slice(0, 80);
const localAssets = (html) => {
  const out = new Set(EXTRA);
  const re = /["'`(]\/?((?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9._-]+\.(?:js|css|webmanifest|svg|png))["'`)?]/g;
  let m; while ((m = re.exec(html))) { const p = '/' + m[1]; if (!/^\/(?:https?|data):/.test(p) && p !== '/sw.js' && p.length < 90 && !/\.min\.js$/.test(p)) out.add(p); }
  return [...out];
};

async function syncShell(reason, force, path) {
  if (syncing) return syncing;
  if (!force && Date.now() - lastSync < SYNC_MIN_GAP_MS) return undefined;
  syncing = (async () => {
    const cache = await caches.open(CACHE_NAME);
    const page = path === '/index.html' ? '/index.html' : '/';
    // 1. the page itself — always revalidated against the server
    const res = await fetch(new Request(page, { cache: 'no-cache' }));
    if (!res.ok || res.type !== 'basic') throw new Error('shell ' + res.status);
    const indexTag = tagOf(res);
    const html = await res.clone().text();
    await cache.put('/index.html', res.clone());
    await cache.put('/', res.clone());
    // 2. every local file it uses, revalidated, 4 at a time
    const list = [...new Set(SHELL.concat(localAssets(html)))].filter((u) => u !== '/' && u !== '/index.html');
    const tags = [];
    let i = 0, incomplete = false;
    // A request that fails (weak signal, server busy) is NOT a new version: count the saved copy's tag instead, otherwise the
    // signature changes and the app announces an update that does not exist. A file that simply is not there (404) stays left out.
    const keepSaved = async (u) => { const hit = await cache.match(u); if (hit) tags.push(u + '=' + tagOf(hit)); else incomplete = true; };
    const worker = async () => {
      while (i < list.length) {
        const u = list[i++];
        try {
          const r = await fetch(new Request(u, { cache: 'no-cache' }));
          if (r.ok && r.type === 'basic') { await cache.put(u, r.clone()); tags.push(u + '=' + tagOf(r)); }
          else if (r.status >= 500 || r.status === 429 || r.status === 408) await keepSaved(u);
        } catch (_) { await keepSaved(u).catch(() => { incomplete = true; }); /* a missing or offline file must never break the sync */ }
      }
    };
    await Promise.all([worker(), worker(), worker(), worker()]);
    // 3. third-party scripts named in the page
    const cdn = [...html.matchAll(/<script[^>]+src="(https:\/\/(?:cdn\.jsdelivr\.net|unpkg\.com)\/[^"]+)"/g)].map((m) => m[1]);
    await Promise.all(cdn.map(async (u) => {
      try { if (!(await cache.match(u))) { const r = await fetch(new Request(u, { mode: 'no-cors' })); if (r.ok || r.type === 'opaque') await cache.put(u, r); } } catch (_) { }
    }));
    tags.sort();
    let sig = String(tags.length) + ':' + hash(tags.join('|'));
    if (incomplete) {                       // we could not see every file: keep the last complete answer, try again next time
      const prev = await cache.match(META_KEY).then((m) => (m ? m.json() : null)).catch(() => null);
      sig = (prev && prev.sig) || null;
    }
    lastSync = incomplete ? 0 : Date.now();
    const files = tags.length + 2;
    await cache.put(META_KEY, new Response(JSON.stringify({ index: indexTag, sig, at: lastSync, reason, files, ready: true, complete: !incomplete }), { headers: { 'content-type': 'application/json' } }));
    await broadcast({ type: 'bmn-build', index: indexTag, sig, files, ready: true, complete: !incomplete });
  })().finally(() => { syncing = null; });
  return syncing;
}

function hash(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); }

async function broadcast(msg) {
  const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  wins.forEach((c) => { try { c.postMessage(msg); } catch (_) { } });
}

/* ---------------------------------------------------------------- navigation ---------------------------------------------------- */
async function fromCache(request) {
  const cached = await caches.match(request, { ignoreSearch: request.mode === 'navigate' });
  if (cached) return cached;
  if (request.mode === 'navigate') {
    return (await caches.match('/index.html')) || (await caches.match('/'));
  }
  return undefined;
}

/* Streams the HTML through unchanged, adding one tiny script right after <head> that records which build this page came from. */
function stamp(response) {
  const ct = response.headers.get('content-type') || '';
  if (!response.body || !/text\/html/i.test(ct)) return response;
  const tag = tagOf(response);
  const enc = new TextEncoder();
  const inject = enc.encode('<script>window.__BMN_BUILD=' + JSON.stringify(tag) + ';</script>');
  const reader = response.body.getReader();
  let buf = new Uint8Array(0), done = false;
  const find = (hay, needle) => { outer: for (let i = 0; i <= hay.length - needle.length; i++) { for (let j = 0; j < needle.length; j++) if (hay[i + j] !== needle.charCodeAt(j)) continue outer; return i; } return -1; };
  const stream = new ReadableStream({
    async pull(controller) {
      if (done) { const r = await reader.read(); if (r.done) controller.close(); else controller.enqueue(r.value); return; }
      for (;;) {
        const r = await reader.read();
        if (r.done) { controller.enqueue(buf); controller.close(); done = true; return; }
        const nb = new Uint8Array(buf.length + r.value.length); nb.set(buf); nb.set(r.value, buf.length); buf = nb;
        const h = find(buf, '<head');
        const close = h >= 0 ? buf.indexOf(62, h) : -1;       // the '>' that ends the <head ...> tag
        if (close >= 0) {
          const out = new Uint8Array(buf.length + inject.length);
          out.set(buf.subarray(0, close + 1)); out.set(inject, close + 1); out.set(buf.subarray(close + 1), close + 1 + inject.length);
          controller.enqueue(out); buf = null; done = true; return;
        }
        if (buf.length > 65536) { controller.enqueue(buf); buf = null; done = true; return; }   // no <head> in sight: give up stamping
      }
    },
    cancel() { try { reader.cancel(); } catch (_) { } },
  });
  const headers = new Headers(response.headers); headers.delete('content-length'); headers.delete('content-encoding');
  return new Response(stream, { status: response.status, statusText: response.statusText, headers });
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;                              // never intercept writes
  if (request.headers.has('range')) return;                          // video seeking must hit the network
  if (request.destination === 'video' || request.destination === 'audio') return;

  const url = new URL(request.url);
  if (url.hostname.includes('supabase.co')) return;                  // API, auth, realtime, storage: never cached

  // Third-party startup scripts: saved copy first (so the app boots offline), refreshed quietly in the background.
  if (url.origin !== self.location.origin) {
    if (CDN_HOSTS.indexOf(url.hostname) < 0 || request.destination !== 'script') return;
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      const hit = await cache.match(request);
      const net = fetch(request).then(async (r) => { if (r.ok || r.type === 'opaque') { try { await cache.put(request, r.clone()); } catch (_) { } } return r; });
      if (hit) { event.waitUntil(net.catch(() => undefined)); return hit; }
      return net;
    })());
    return;
  }

  const isNav = request.mode === 'navigate';
  const limit = isNav ? NAV_TIMEOUT_MS : ASSET_TIMEOUT_MS;

  event.respondWith((async () => {
    const network = fetch(request).then(async (response) => {
      if (response.ok && response.type === 'basic') {
        try {
          const cache = await caches.open(CACHE_NAME);
          await cache.put(request, response.clone());              // keeps the saved copy fresh in the background
          if (isNav) { await cache.put('/index.html', response.clone()); await cache.put('/', response.clone()); }
        } catch (e) { /* cache failures must never break the network response */ }
      }
      return response;
    });
    try {
      const r = await Promise.race([network, timeout(limit)]);
      if (isNav) { event.waitUntil(syncShell('nav', false).catch(() => undefined)); return stamp(r); }
      return r;
    } catch (err) {
      const cached = await fromCache(request);
      if (cached) {
        // slow or offline: show the saved copy now; when the slow request lands the shell sync tells the page a newer build is ready
        event.waitUntil(network.then(() => syncShell('late-nav', false)).catch(() => undefined));
        return isNav ? stamp(cached) : cached;
      }
      // nothing saved yet: keep waiting for the network; if it is down, show the BMN offline page (never the browser's error page)
      return network.catch(() => (isNav ? offlinePage() : Response.error()));
    }
  })());
});


/* ------------------------------------------------------------------ Web Push ----------------------------------------------------
   The server sends an ENCRYPTED payload { v, id, type, title, body, url, tag, icon, badge, ts } (see notifications/server/payload.js).
   For a message it carries a short preview line (unless the member switched previews off). A notification is always shown for every push: iOS/Safari and Chrome both require that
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
    // A notification that reuses a tag REPLACES the earlier one. Without renotify the replacement is silent (no banner, no sound,
    // no buzz) — which is exactly "the app shows a mark but nothing pops up" for a second message from the same person.
    renotify: !!clip(d.tag, 80),
    silent: false,
    vibrate: [120, 70, 120],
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
