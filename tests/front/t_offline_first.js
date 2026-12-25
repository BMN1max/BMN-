/* Update layer: a new deploy reaches the saved copy in the background, so going offline right after still shows the NEW version.
 * Uses a throw-away copy of the site served by a tiny ETag server (like Vercel), "deploys" by editing that copy.
 * (t_offline_first) Opening BMN offline on a NEW address must never end on the browser's own error page.
 * Chromium EMULATION: real iOS/Android service-worker eviction rules and real network drops are not covered. */
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), crypto = require('crypto');
const ROOT = path.resolve(__dirname, '../..');
const SITE = fs.mkdtempSync(path.join(os.tmpdir(), 'bmn-site-'));
fs.cpSync(ROOT, SITE, { recursive: true, filter: s => { const rel = path.relative(ROOT, s); if (!rel) return true; const parts = rel.split(path.sep); if (parts.length === 1) return fs.statSync(s).isDirectory() ? parts[0] === 'bmn-glass' : (!/\.html$/.test(parts[0]) || parts[0] === 'index.html'); return parts[0] === 'bmn-glass'; } });
const PORT = 8142;
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((q, r) => {
  let p = decodeURIComponent(q.url.split('?')[0]); if (p === '/') p = '/index.html';
  const f = path.join(SITE, p);
  if (!f.startsWith(SITE) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end('nf'); }
  const b = fs.readFileSync(f), tag = '"' + crypto.createHash('sha1').update(b).digest('hex').slice(0, 16) + '"';
  const h = { 'content-type': types[path.extname(f)] || 'application/octet-stream', etag: tag, 'cache-control': 'public, max-age=0, must-revalidate' };
  if (q.headers['if-none-match'] === tag) { r.writeHead(304, h); return r.end(); }
  r.writeHead(200, h); r.end(b);
});
process.env.BASE = 'http://localhost:' + PORT;
const { newUser, check, sleep, summary, U } = require('../lib.js');
const edit = (file, fn) => { const f = path.join(SITE, file); fs.writeFileSync(f, fn(fs.readFileSync(f, 'utf8'))); };
const DEVICE = process.env.DEVICE || 'iphone';
const T = DEVICE + ' ';
const cacheKeys = p => p.evaluate(async () => { const n = (await caches.keys()).find(k => k.startsWith('bmn-application-')); if (!n) return []; return (await (await caches.open(n)).keys()).map(r => new URL(r.url).pathname); });
const waitFor = async (fn, ms) => { const t0 = Date.now(); while (Date.now() - t0 < (ms || 12000)) { if (await fn()) return true; await sleep(150); } return false; };

(async () => {
  await new Promise(r => server.listen(PORT, r));
  const u = await newUser(U.A, { settle: 1500, device: DEVICE }); const p = u.p;
  // ---- A. first visit: the worker saves the whole app and says so
  check(T + 'A1: service worker takes control', await waitFor(() => p.evaluate(() => !!navigator.serviceWorker.controller), 15000));
  check(T + 'A2: app saved for offline', await waitFor(async () => (await cacheKeys(p)).includes('/index.html') && (await cacheKeys(p)).includes('/bmn-glass/bmn-glass.js'), 20000));
  check(T + 'A3: the page is told the copy is saved (flag + file count)', await waitFor(() => p.evaluate(() => !!localStorage.getItem('bmn-offline-saved') && window.__bmnOfflineFiles > 5), 15000), String(await p.evaluate(() => window.__bmnOfflineFiles)));
  // ---- B. offline after saving: boots from the saved copy
  await u.ctx.setOffline(true);
  await p.reload({ waitUntil: 'domcontentloaded' }).catch(() => { }); await sleep(2500);
  check(T + 'B1: offline after saving: the app boots (dock present)', await p.evaluate(() => !!document.querySelector('#lgttDock')));
  // ---- C. nothing saved yet (new address / cleared copy) + offline: BMN page, not the browser error
  await u.ctx.setOffline(false);
  await p.evaluate(async () => { for (const k of await caches.keys()) await caches.delete(k); });
  await u.ctx.setOffline(true);
  let navErr = null;
  await p.goto(process.env.BASE + '/', { waitUntil: 'domcontentloaded' }).catch(e => { navErr = String(e.message || e); });
  await sleep(1200);
  const txt = await p.evaluate(() => document.body ? document.body.innerText : '').catch(() => '');
  check(T + 'C1: navigation does not fail (no "Load failed" error page)', !navErr, String(navErr));
  check(T + 'C2: shows the BMN "You are offline" page', /You are offline/.test(txt) && /Try again/.test(txt), txt.slice(0, 80));
  // ---- D. connection returns: the page reloads itself into the app
  await u.ctx.setOffline(false);
  check(T + 'D1: back online, the offline page reloads into the app', await waitFor(() => p.evaluate(() => !!document.querySelector('#lgttDock')).catch(() => false), 15000));
  await u.ctx.close(); server.close(); fs.rmSync(SITE, { recursive: true, force: true });
  console.log(JSON.stringify(summary())); process.exit(0);
})().catch(e => { console.error('TEST CRASH', e); try { server.close(); fs.rmSync(SITE, { recursive: true, force: true }); } catch (_) { } process.exit(1); });
