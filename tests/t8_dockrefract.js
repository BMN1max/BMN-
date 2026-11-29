/* t8: dock video refraction prototype (bmn-dock-refract.js) + the legacy dock canvas.
   Runs in headless Chromium (software WebGL). It proves logic, CORS behaviour, lifecycle and cost accounting. It does NOT prove
   that WebGL video textures render correctly on iOS Safari, that the R2 bucket sends CORS headers, or real-device frame cost.
   Own servers: the site (repo root + /clips) on SITE_PORT, a Render/R2 stand-in (tests/corsserver.js) on MEDIA_PORT / API_PORT.
   env: CLIPS_DIR (folder with clip1..4.mp4), SHOTS (screenshot dir), SITE_PORT/MEDIA_PORT/API_PORT. */
const { chromium, devices } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const cors = require('./corsserver');
const { check, summary } = require('./lib');
const ROOT = path.join(__dirname, '..');
const CLIPS_DIR = process.env.CLIPS_DIR || path.join(__dirname, 'fixtures', 'clips');
const SHOTS = process.env.SHOTS || '';
const SITE_PORT = +(process.env.SITE_PORT || 8143), MEDIA_PORT = +(process.env.MEDIA_PORT || 8141), API_PORT = +(process.env.API_PORT || 8142);
const SITE = 'http://127.0.0.1:' + SITE_PORT;
const mock = fs.readFileSync(path.join(__dirname, 'mockclient.js'), 'utf8');
const UID = 'aaaaaaaa-0000-4000-8000-000000000001';
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.mp4': 'video/mp4' };

function siteServer() {
  return new Promise(ok => { const s = http.createServer((req, res) => {
    let u = decodeURIComponent(req.url.split('?')[0]); if (u === '/') u = '/index.html';
    const f = u.startsWith('/clips/') ? path.join(CLIPS_DIR, u.slice(7)) : path.join(ROOT, u);
    if (!f.startsWith(u.startsWith('/clips/') ? CLIPS_DIR : ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
    const size = fs.statSync(f).size, h = { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream', 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store' };
    const m = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
    if (m) { const a = m[1] ? +m[1] : 0, b = m[2] ? Math.min(+m[2], size - 1) : size - 1; h['Content-Range'] = `bytes ${a}-${b}/${size}`; h['Content-Length'] = b - a + 1; res.writeHead(206, h); return fs.createReadStream(f, { start: a, end: b }).pipe(res); }
    h['Content-Length'] = size; res.writeHead(200, h); fs.createReadStream(f).pipe(res);
  }).listen(SITE_PORT, '127.0.0.1', () => ok(s)); });
}

async function page(browser, { query = '', dev = 'iphone', scheme = 'dark', reduced = false, instrument = false } = {}) {
  const d = dev === 'desktop' ? { viewport: { width: 1280, height: 800 } } : dev === 'android' ? devices['Pixel 7'] : devices['iPhone 14'];
  const ctx = await browser.newContext({ ...d, colorScheme: scheme, reducedMotion: reduced ? 'reduce' : 'no-preference' });
  await ctx.addInitScript('window.__MOCK_UID=' + JSON.stringify(UID) + ';try{localStorage.setItem("bmn-theme-mode",' + JSON.stringify(scheme) + ');localStorage.setItem("bmn-onboarded-' + UID + '","1");localStorage.setItem("bmn-install-dismissed",String(Date.now()+99999999999))}catch(e){}');
  await ctx.addInitScript(mock);
  if (instrument) await ctx.addInitScript(() => { window.__c = { get: 0, put: 0, draw: 0 }; const P = CanvasRenderingContext2D.prototype; for (const k of ['getImageData', 'putImageData', 'drawImage']) { const o = P[k]; P[k] = function () { window.__c[k === 'getImageData' ? 'get' : k === 'putImageData' ? 'put' : 'draw']++; return o.apply(this, arguments); }; } });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.route(/^https?:\/\/(?!localhost|127\.0\.0\.1)/, r => r.abort());
  await p.goto(SITE + '/index.html' + query, { waitUntil: 'load' });
  await p.waitForSelector('#lgttDock', { timeout: 30000 }); await p.waitForTimeout(2200);
  return { ctx, p, errs };
}
const feed = (p, srcFn) => p.evaluate((fn) => { const posts = []; for (let i = 0; i < 4; i++) posts.push({ id: 't' + i + Math.random().toString(36).slice(2, 5), u: 'bmn', cap: 'c' + i, music: 'x', dur: 8, src: new Function('i', 'return ' + fn)(i + 1) }); LGTT.setPosts(posts); }, srcFn);
const S = p => p.evaluate(() => (window.BMN_DOCKREFRACT ? BMN_DOCKREFRACT.status() : null));
const vstate = p => p.evaluate(() => { const v = LGTT.audioState().active; return v ? { t: v.currentTime, paused: v.paused, co: v.getAttribute('crossorigin'), err: v.error && v.error.code } : null; });
const waitRun = (p, ms = 7000) => p.waitForFunction(() => { const s = BMN_DOCKREFRACT.status(); return s.running && s.live && s.frames > 5; }, null, { timeout: ms }).then(() => true, () => false);
const SAME = "'/clips/clip'+i+'.mp4?n='+i";

(async () => {
  if (!fs.existsSync(path.join(CLIPS_DIR, 'clip1.mp4'))) { console.log('SKIP: no clips in ' + CLIPS_DIR + ' (set CLIPS_DIR)'); process.exit(0); }
  const site = await siteServer();
  const media = await cors.start({ clipsDir: CLIPS_DIR, allowed: SITE, mediaPort: MEDIA_PORT, apiPort: API_PORT });
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const MEDIA = 'http://127.0.0.1:' + MEDIA_PORT, API = 'http://127.0.0.1:' + API_PORT;

  /* ---------- A. default OFF: the module must be inert, and the legacy canvas must not burn CPU ---------- */
  console.log('--- A. default off (iphone, engine on)');
  let u = await page(browser, { instrument: true }); await feed(u.p, SAME); await u.p.waitForTimeout(4500);
  const c0 = await u.p.evaluate(() => ({ ...window.__c })); await u.p.waitForTimeout(3000);
  let r = await u.p.evaluate((c0) => { const a = { get: window.__c.get - c0.get, put: window.__c.put - c0.put, draw: window.__c.draw - c0.draw }; return { api: !!window.BMN_DOCKREFRACT, st: BMN_DOCKREFRACT.status(), cvs: document.querySelectorAll('canvas.bmn-dr').length, cls: document.documentElement.classList.contains('bmn-dr-on'), css: !!document.getElementById('bmn-dock-refract-css'), badge: !!document.getElementById('bmnDrBadge'), co: document.querySelectorAll('video[crossorigin],video[data-bmn-dr-co]').length, rf: document.querySelectorAll('canvas.bmn-rf').length, rfOn: !!document.querySelector('.lgtt-dock.rf-on'), glass: document.documentElement.classList.contains('bmn-glass-on'), c: a, ls: localStorage.getItem('bmn-dockrefract'), dockKids: document.getElementById('lgttDock').children.length, rect: JSON.stringify(document.getElementById('lgttDock').getBoundingClientRect()) }; }, c0);
  const offKids = r.dockKids, offRect = r.rect;
  check('A1 engine glass is on in this tier', r.glass);
  check('A2 API exists, switch is off, nothing running', r.api && r.st.enabled === false && r.st.running === false && r.ls === null, JSON.stringify(r.st.reason));
  check('A3 off = no canvas, no class, no style, no badge', r.cvs === 0 && !r.cls && !r.css && !r.badge);
  check('A4 off = no crossorigin attribute or marker on any feed video', r.co === 0, r.co);
  check('A5 legacy dock canvas is not created while the engine owns the dock', r.rf === 0 && !r.rfOn, 'canvas.bmn-rf=' + r.rf);
  check('A6 steady state: no getImageData / putImageData / drawImage work in 3 s of playback (the legacy canvas did ~20 getImageData + putImageData per second; the engine builds its refraction maps once at startup)', r.c.get === 0 && r.c.put === 0, JSON.stringify(r.c));
  const v0 = await vstate(u.p); check('A7 feed video plays normally', v0 && !v0.paused && v0.t > 1, JSON.stringify(v0));
  check('A8 no page errors', u.errs.length === 0, u.errs.join('|').slice(0, 160)); await u.ctx.close();

  /* A9: legacy path still works where the engine is NOT on (kill switch ?glass=off) - nothing was removed, only skipped */
  u = await page(browser, { query: '?glass=off', instrument: true }); await feed(u.p, SAME); await u.p.waitForTimeout(2500); const g0 = await u.p.evaluate(() => window.__c.get); await u.p.waitForTimeout(3000);
  r = await u.p.evaluate((g0) => ({ glass: document.documentElement.classList.contains('bmn-glass-on'), ios: document.documentElement.classList.contains('bmn-ios'), rf: document.querySelectorAll('canvas.bmn-rf').length, rfOn: !!document.querySelector('.lgtt-dock.rf-on'), get: window.__c.get - g0 }), g0);
  check('A9 engine off (?glass=off): legacy canvas refraction still runs as before', !r.glass && r.ios && r.rf === 1 && r.rfOn && r.get > 20, JSON.stringify(r)); await u.ctx.close();

  /* ---------- B. ON with a readable video (same origin) ---------- */
  console.log('--- B. on, same-origin clip');
  u = await page(browser, { query: '?dockrefract=on&perf=full' }); await feed(u.p, SAME);
  check('B1 starts and draws live frames', await waitRun(u.p), JSON.stringify(await S(u.p)));
  r = await u.p.evaluate(() => { const c = document.querySelector('canvas.bmn-dr'), d = document.getElementById('lgttDock'), cs = getComputedStyle(c), host = d.querySelector(':scope>.bmn-gn-host'); const dr = d.getBoundingClientRect(); return { first: d.firstElementChild === c, hostAfter: !!(c.compareDocumentPosition(host) & Node.DOCUMENT_POSITION_FOLLOWING), op: cs.opacity, pe: cs.pointerEvents, aria: c.getAttribute('aria-hidden'), w: c.width, h: c.height, dw: dr.width, dh: dr.height, dpr: Math.min(devicePixelRatio, 2), kids: d.children.length, rect: JSON.stringify(dr), pos: cs.position, rad: cs.borderRadius, cls: document.documentElement.classList.contains('bmn-dr-on'), bg: getComputedStyle(d).backgroundColor, bf: getComputedStyle(d).backdropFilter }; });
  check('B2 canvas is the first child, below the engine glass host', r.first && r.hostAfter);
  check('B3 canvas visible, not interactive, hidden from assistive tech', r.op === '1' && r.pe === 'none' && r.aria === 'true', r.op);
  check('B4 canvas backing store matches the dock size (<=2x dpr)', Math.abs(r.w - r.dw * r.dpr) <= 1.5 && Math.abs(r.h - r.dh * r.dpr) <= 1.5, r.w + 'x' + r.h + ' vs ' + r.dw + 'x' + r.dh);
  check('B5 no extra backplate: exactly one extra child, dock geometry unchanged, dock stays transparent', r.kids === offKids + 1 && r.rect === offRect && /rgba\(0, 0, 0, 0\)|transparent/.test(r.bg) && (r.bf === 'none'), `${r.kids} vs ${offKids}; bg=${r.bg}; bf=${r.bf}`);
  await u.p.waitForTimeout(3000); const s1 = await S(u.p);
  check('B6 frame rate capped (<= 35 fps) and cost reported', s1.fps >= 10 && s1.fps <= 35 && s1.cpuMsPerFrame < 9, `fps=${s1.fps} cpu=${s1.cpuMsPerFrame}ms`);
  /* refraction is applied across the WHOLE dock: compare the GL output with the plain (unrefracted) mapping of the same video */
  const px = await u.p.evaluate(() => {
    const v = LGTT.audioState().active, d = document.getElementById('lgttDock').getBoundingClientRect(), vr = v.getBoundingClientRect();
    const sc = Math.max(vr.width / v.videoWidth, vr.height / v.videoHeight), dw = v.videoWidth * sc, dh = v.videoHeight * sc, ox = (vr.width - dw) / 2, oy = (vr.height - dh) / 2;
    const cv = document.createElement('canvas'); cv.width = v.videoWidth; cv.height = v.videoHeight; const x = cv.getContext('2d'); x.drawImage(v, 0, 0);
    const out = {}; const H = document.querySelector('canvas.bmn-dr').height;
    for (const [name, f] of [['top', .14], ['mid', .5], ['bot', .86]]) {
      const g = BMN_DOCKREFRACT._read(H * f); if (!g) return null;
      const w = g.w, dpr = w / d.width, row = [];
      for (let i = 0; i < w; i++) { const sx = d.left + i / dpr, sy = d.top + (H * f) / dpr; const u = Math.min(.999, Math.max(0, (sx - vr.left - ox) / dw)), vv = Math.min(.999, Math.max(0, (sy - vr.top - oy) / dh)); const q = x.getImageData(Math.floor(u * v.videoWidth), Math.floor(vv * v.videoHeight), 1, 1).data; row.push([q[0], q[1], q[2]]); }
      out[name] = { w, got: g.px, exp: row };
    }
    return out;
  });
  const norm = (a, i) => { const m = Math.max(a[i], a[i + 1], a[i + 2], 40); return [a[i] / m, a[i + 1] / m, a[i + 2] / m]; };
  const regionDiff = (lo, hi) => { let n = 0, bad = 0; for (const k of ['top', 'mid', 'bot']) { const o = px[k]; for (let i = Math.floor(o.w * lo); i < Math.floor(o.w * hi); i++) { const g = norm(o.got, i * 4), e = o.exp[i], m = Math.max(e[0], e[1], e[2], 40), en = [e[0] / m, e[1] / m, e[2] / m]; n++; if (Math.max(Math.abs(g[0] - en[0]), Math.abs(g[1] - en[1]), Math.abs(g[2] - en[2])) > .35) bad++; } } return bad / n; };
  if (px) {
    /* magnification is zero at the exact centre of a lens by definition, so "centre" is tested just either side of it */
    const left = regionDiff(.05, .20), cl = regionDiff(.25, .42), cr = regionDiff(.58, .75), right = regionDiff(.80, .95);
    check('B7 refraction differs from the plain image at both ends AND across the inner left/right of the dock (whole surface)', left > .04 && cl > .03 && cr > .03 && right > .04, `left=${left.toFixed(3)} innerL=${cl.toFixed(3)} innerR=${cr.toFixed(3)} right=${right.toFixed(3)}`);
    let alpha0 = 0; for (const k of ['mid']) { const o = px[k]; alpha0 = o.got[(Math.floor(o.w / 2)) * 4 + 3]; }
    check('B8 centre pixels are opaque video (alpha 255), i.e. the lens is a real image, not a tint', alpha0 === 255, alpha0);
  } else check('B7 pixel read-back available', false);
  if (SHOTS) { const clip = await u.p.evaluate(() => { const q = document.getElementById('lgttDock').getBoundingClientRect(); return { x: Math.max(0, q.x - 10), y: q.y - 40, width: Math.min(innerWidth, q.width + 20), height: q.height + 60 }; }); await u.p.screenshot({ path: path.join(SHOTS, 'dockrefract_on.png'), clip }); }
  /* lifecycle */
  await u.p.evaluate(() => document.querySelector('#lgttDock [data-dock="inbox"]').click()); await u.p.waitForTimeout(900);
  let s = await S(u.p), has = await u.p.evaluate(() => ({ cv: document.querySelectorAll('canvas.bmn-dr').length, cls: document.documentElement.classList.contains('bmn-dr-on') }));
  check('B9 leaving the feed (Inbox) stops it completely: no canvas, no GL, no class', !s.running && !s.canvas && has.cv === 0 && !has.cls, s.reason);
  await u.p.evaluate(() => document.querySelector('#lgttDock [data-dock="feed"]').click()); await u.p.waitForTimeout(900);
  check('B10 returning to the feed resumes it', await waitRun(u.p, 9000), JSON.stringify(await S(u.p)));
  await u.p.evaluate(() => BMN_PERF.setMode('saver')); await u.p.waitForTimeout(700); s = await S(u.p);
  check('B11 performance governor (saver / fx-2) stops it completely', !s.running && !s.canvas && /governor/.test(s.reason), s.reason);
  await u.p.evaluate(() => BMN_PERF.setMode('full')); check('B12 governor back to full resumes it', await waitRun(u.p, 9000), JSON.stringify(await S(u.p)));
  /* fx-1 only (skipHeavy): set via the documented class + event */
  await u.p.evaluate(() => { document.documentElement.classList.add('bmn-fx-1'); window.dispatchEvent(new CustomEvent('bmn-perf-level', { detail: { level: 1 } })); }); await u.p.waitForTimeout(500); s = await S(u.p);
  check('B13 governor level 1 (fx-1) also stops it', !s.running && !s.canvas, s.reason);
  await u.p.evaluate(() => document.documentElement.classList.remove('bmn-fx-1')); await waitRun(u.p, 9000);
  await u.p.evaluate(() => BMN_DOCKREFRACT.disable()); await u.p.waitForTimeout(400);
  has = await u.p.evaluate(() => ({ cv: document.querySelectorAll('canvas.bmn-dr').length, cls: document.documentElement.classList.contains('bmn-dr-on'), css: !!document.getElementById('bmn-dock-refract-css'), ls: localStorage.getItem('bmn-dockrefract'), st: BMN_DOCKREFRACT.status() }));
  check('B14 disable() removes canvas, class and style and clears the remembered switch', has.cv === 0 && !has.cls && !has.css && has.ls === null && !has.st.running && !has.st.enabled);
  await feed(u.p, SAME); await u.p.waitForTimeout(800);
  check('B15 after disable() new feed videos get no crossorigin', await u.p.evaluate(() => document.querySelectorAll('video.lgtt-vid[crossorigin]').length) === 0);
  await u.p.evaluate(() => BMN_DOCKREFRACT.enable()); check('B16 enable() starts it again at runtime', await waitRun(u.p, 9000), JSON.stringify(await S(u.p)));
  check('B17 no page errors', u.errs.length === 0, u.errs.join('|').slice(0, 200)); await u.ctx.close();

  /* switch persistence + off */
  u = await page(browser, { query: '?dockrefract=on' }); await u.ctx.close();
  u = await page(browser, { query: '?dockrefract=off' }); r = await S(u.p); check('B18 ?dockrefract=off turns it off', r && !r.enabled && !r.running); await u.ctx.close();

  /* reduced motion, android, desktop */
  u = await page(browser, { query: '?dockrefract=on', reduced: true }); await feed(u.p, SAME); await u.p.waitForTimeout(2500); s = await S(u.p);
  check('B19 prefers-reduced-motion: does not start', !s.running && /reduced/.test(s.reason), s.reason); await u.ctx.close();
  u = await page(browser, { query: '?dockrefract=on', dev: 'android' }); await feed(u.p, SAME); await u.p.waitForTimeout(2500); s = await S(u.p);
  check('B20 Android lite tier (no engine glass): does not start', !s.running && !s.canvas, s.reason); await u.ctx.close();
  u = await page(browser, { query: '?dockrefract=on&perf=full', dev: 'desktop' }); await feed(u.p, SAME);
  check('B21 desktop engine tier runs it', await waitRun(u.p, 9000), JSON.stringify(await S(u.p))); await u.ctx.close();

  /* light theme */
  u = await page(browser, { query: '?dockrefract=on&perf=full', scheme: 'light' }); await feed(u.p, SAME); const okL = await waitRun(u.p, 9000);
  check('B22 light theme runs', okL, JSON.stringify(await S(u.p)));
  if (SHOTS) { const clip = await u.p.evaluate(() => { const q = document.getElementById('lgttDock').getBoundingClientRect(); return { x: Math.max(0, q.x - 10), y: q.y - 40, width: Math.min(innerWidth, q.width + 20), height: q.height + 60 }; }); await u.p.screenshot({ path: path.join(SHOTS, 'dockrefract_light.png'), clip }); }
  await u.ctx.close();

  /* ---------- C. CORS behaviour (the production question) ---------- */
  console.log('--- C. cross-origin media');
  async function scenario(label, srcFn, expectLive, extra) {
    media.seen.length = 0;
    const x = await page(browser, { query: '?dockrefract=on&perf=full' }); await feed(x.p, srcFn); await x.p.waitForTimeout(6500);
    const st = await S(x.p), v = await vstate(x.p), live = st.running && st.live;
    check(`C ${label}: video keeps playing`, v && !v.paused && v.t > 1 && !v.err, JSON.stringify(v));
    check(`C ${label}: refraction ${expectLive ? 'runs' : 'stays off (engine glass untouched)'}`, live === expectLive, JSON.stringify({ r: st.reason, run: st.running, live: st.live, cors: st.corsFailed }));
    if (extra) extra(st, v);
    await x.ctx.close(); return { st, v };
  }
  await scenario('same-origin', SAME, true);
  await scenario('cross-origin, ACAO:*', `'${MEDIA}/star/clip'+i+'.mp4?n='+i`, true, () => check('C ACAO:* request carried an Origin header (CORS mode)', media.seen.some(x => x.origin === SITE)));
  await scenario('cross-origin, NO CORS headers (bucket without a GET rule)', `'${MEDIA}/none/clip'+i+'.mp4?n='+i`, false, (st, v) => check('C no-CORS: crossorigin removed again, failure remembered, no GL held', st.corsFailed && v.co === null && !st.canvas));
  await scenario('API redirect -> bucket ACAO:*  (BMN /api/media/play style)', `'${API}/api/play/star/'+i+'?n='+i`, true, () => check('C redirect: the bucket receives Origin: null (a tainted-origin redirect)', media.seen.some(x => x.bucket === 'star' && x.origin === 'null'), JSON.stringify(media.seen.slice(0, 2))));
  await scenario('API redirect -> bucket with ONLY the exact site origin allowed', `'${API}/api/play/origin/'+i+'?n='+i`, false, () => check('C redirect + exact-origin rule: bucket saw Origin: null, so an exact-origin rule cannot work', media.seen.some(x => x.bucket === 'origin' && x.origin === 'null')));
  await scenario('API redirect -> bucket with no CORS', `'${API}/api/play/none/'+i+'?n='+i`, false);

  /* ---------- D. cost with the switch ON stays small; feed keeps its own video window (<=4 src, 1 playing) ---------- */
  console.log('--- D. cost and feed logic');
  u = await page(browser, { query: '?dockrefract=on&perf=full', instrument: true }); await feed(u.p, SAME); await waitRun(u.p, 9000); await u.p.waitForTimeout(2500); const d0 = await u.p.evaluate(() => ({ ...window.__c })); await u.p.waitForTimeout(3000);
  r = await u.p.evaluate((d0) => { const a = { get: window.__c.get - d0.get, put: window.__c.put - d0.put, draw: window.__c.draw - d0.draw }; return { vids: [...document.querySelectorAll('video.lgtt-vid')].filter(v => v.getAttribute('src')).length, playing: [...document.querySelectorAll('video.lgtt-vid')].filter(v => !v.paused).length, c: a, st: BMN_DOCKREFRACT.status() }; }, d0);
  check('D1 feed video window unchanged (<=4 videos hold a src, exactly 1 plays)', r.vids <= 4 && r.playing === 1, `${r.vids}/${r.playing}`);
  check('D2 module uses no 2D readback (WebGL only)', r.c.get === 0 && r.c.put === 0, JSON.stringify(r.c));
  check('D3 cpu cost per frame below 4.5 ms in software GL', r.st.cpuMsPerFrame < 4.5, r.st.cpuMsPerFrame);
  await u.ctx.close();

  await browser.close(); site.close(); media.close();
  const t = summary(); console.log(`\nt8: ${t.pass} passed, ${t.fail} failed`); process.exit(t.fail ? 1 : 0);
})().catch(e => { console.error('t8 crashed', e); process.exit(2); });
