/* Update layer: a new deploy reaches the saved copy in the background, so going offline right after still shows the NEW version.
 * Uses a throw-away copy of the site served by a tiny ETag server (like Vercel), "deploys" by editing that copy.
 * Chromium EMULATION: real iOS/Android service-worker eviction rules and real network drops are not covered. */
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), crypto = require('crypto');
const ROOT = path.resolve(__dirname, '../..');
const SITE = fs.mkdtempSync(path.join(os.tmpdir(), 'bmn-site-'));
fs.cpSync(ROOT, SITE, { recursive: true, filter: s => { const rel = path.relative(ROOT, s); if (!rel) return true; const parts = rel.split(path.sep); if (parts.length === 1) return fs.statSync(s).isDirectory() ? parts[0] === 'bmn-glass' : (!/\.html$/.test(parts[0]) || parts[0] === 'index.html'); return parts[0] === 'bmn-glass'; } });
const PORT = 8141;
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
  const errs0 = u.errs.length;
  check(T + 'A1: service worker takes control', await waitFor(() => p.evaluate(() => !!navigator.serviceWorker.controller), 15000));
  check(T + 'A2: the whole app is saved for offline (scripts, styles, glass files)', await waitFor(async () => { const k = await cacheKeys(p); return ['/bmn-motion.js', '/bmn-studio.js', '/bmn-messaging.js', '/bmn-front.css', '/bmn-glass/bmn-glass.js', '/bmn-glass/bmn-glass.css', '/index.html'].every(x => k.includes(x)); }, 20000), JSON.stringify((await cacheKeys(p)).length));
  await p.reload({ waitUntil: 'load' }); await sleep(1200);
  const stamp1 = await p.evaluate(() => window.__BMN_BUILD);
  check(T + 'A3: the page is stamped with the build it came from', !!stamp1 && stamp1.length > 3, String(stamp1));
  check(T + 'A4: the stamp does not break the page (dock present, no errors)', await p.evaluate(() => !!document.querySelector('#lgttDock')) && u.errs.length === errs0, u.errs.slice(errs0).join('|'));
  await sleep(4500);   // the page's first background check sets its baseline

  // ---- B. deploy a new version while the app is open, then go offline straight away
  edit('index.html', t => t.replace('<head>', '<head><script>window.__DEPLOY="v2"</script>'));
  edit('bmn-front.js', t => t + '\nwindow.__FRONTV=2;\n');
  await p.evaluate(() => window.dispatchEvent(new Event('online')));        // what coming back to the app / reconnecting does
  check(T + 'B1: the app learns a new version is ready', await waitFor(() => p.evaluate(() => window.__bmnUpdateReady === true), 12000));
  check(T + 'B2: an "update" pill is shown', await p.evaluate(() => !!document.getElementById('bmnUpdatePill')));
  await u.ctx.setOffline(true);
  await p.reload({ waitUntil: 'domcontentloaded' }).catch(() => { });
  await sleep(2500);
  check(T + 'B3: OFFLINE reload shows the NEW version, not the old one', await p.evaluate(() => window.__DEPLOY === 'v2'), String(await p.evaluate(() => window.__DEPLOY)));
  check(T + 'B4: OFFLINE reload also runs the NEW scripts', await p.evaluate(() => window.__FRONTV === 2));
  check(T + 'B5: the app still boots offline (dock present)', await p.evaluate(() => !!document.querySelector('#lgttDock')));
  const stamp2 = await p.evaluate(() => window.__BMN_BUILD);
  check(T + 'B6: the offline page carries the new build stamp', !!stamp2 && stamp2 !== stamp1, stamp1 + ' -> ' + stamp2);
  await u.ctx.setOffline(false);
  await sleep(500);

  // ---- C. a script-only change (index.html untouched) is also noticed
  await p.reload({ waitUntil: 'load' }); await sleep(5200);
  check(T + 'C0: no update pending after loading the new version', await p.evaluate(() => !window.__bmnUpdateReady));
  edit('bmn-front.js', t => t + '\nwindow.__FRONTV=3;\n');
  await p.evaluate(() => window.dispatchEvent(new Event('online')));
  check(T + 'C1: a changed script alone raises the update notice', await waitFor(() => p.evaluate(() => window.__bmnUpdateReady === true), 12000));
  await p.evaluate(() => document.getElementById('bmnUpdatePill').click());
  await sleep(3000);
  check(T + 'C2: tapping the pill loads the new script', await p.evaluate(() => window.__FRONTV === 3));
  check(T + 'C3: after updating there is nothing pending', await waitFor(() => p.evaluate(() => !window.__bmnUpdateReady), 8000));

  // ---- D. old caches are removed, no errors
  const names = await p.evaluate(async () => (await caches.keys()).filter(k => k.startsWith('bmn-application-')));
  check(T + 'D1: exactly one BMN application cache', names.length === 1, names.join(','));
  const real = u.errs.slice(errs0).filter(e => !/Failed to fetch/.test(e));   // the fixture API is unreachable on purpose while offline
  check(T + 'D2: no page errors (offline network failures excluded)', real.length === 0, real.join('|'));
  await u.ctx.close(); server.close(); fs.rmSync(SITE, { recursive: true, force: true });
  console.log(JSON.stringify(summary())); process.exit(0);
})().catch(e => { console.error('TEST CRASH', e); try { server.close(); fs.rmSync(SITE, { recursive: true, force: true }); } catch (_) { } process.exit(1); });
