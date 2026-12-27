// Bottom safe-area (home indicator) regression tests. TEST ONLY: Playwright Chromium + fixture backend, never production.
// What is measured: the real screenshot pixels inside the bottom safe-area band, the computed canvas colour (html/body/#lgtt),
// the surface that is actually at the bottom of the screen, and the dock's distance from the bottom edge.
// Chromium is not iOS: "iPhone standalone" = full-screen 390x844 viewport + navigator.standalone + display-mode standalone +
// safe-area insets 47/34 via CDP. The "iOS gap" case reproduces a home-screen app whose page is 34px shorter than the screen.
const { newUser, check, sleep, summary, close } = require('../lib.js');
const { seed, U } = require('./seed.js');
const { IPHONE, ctxOpts, standaloneInit, insets } = require('./iphone_env.js');
const zlib = require('zlib'), fs = require('fs');
const OUT = process.env.OUT || __dirname + '/shots';
fs.mkdirSync(OUT, { recursive: true });

/* minimal PNG reader (8-bit RGB/RGBA, non-interlaced: what Chromium screenshots produce) */
function png(buf) {
  let p = 8, w = 0, h = 0, ct = 0; const idat = [];
  while (p < buf.length) { const len = buf.readUInt32BE(p), type = buf.toString('ascii', p + 4, p + 8), d = buf.slice(p + 8, p + 8 + len);
    if (type === 'IHDR') { w = d.readUInt32BE(0); h = d.readUInt32BE(4); ct = d[9]; } else if (type === 'IDAT') idat.push(d); else if (type === 'IEND') break; p += 12 + len; }
  const bpp = ct === 6 ? 4 : 3, raw = zlib.inflateSync(Buffer.concat(idat)), out = Buffer.alloc(w * h * bpp), st = w * bpp;
  for (let y = 0; y < h; y++) { const f = raw[y * (st + 1)], src = y * (st + 1) + 1;
    for (let x = 0; x < st; x++) { const a = x >= bpp ? out[y * st + x - bpp] : 0, b = y ? out[(y - 1) * st + x] : 0, c = x >= bpp && y ? out[(y - 1) * st + x - bpp] : 0; let v = raw[src + x];
      if (f === 1) v += a; else if (f === 2) v += b; else if (f === 3) v += (a + b) >> 1; else if (f === 4) { const pp = a + b - c, pa = Math.abs(pp - a), pb = Math.abs(pp - b), pc = Math.abs(pp - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      out[y * st + x] = v & 255; } }
  return { w, h, px: (x, y) => { const i = y * st + x * bpp; return [out[i], out[i + 1], out[i + 2]]; } };
}
const lum = c => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
const near = (a, b, t) => Math.abs(a[0] - b[0]) <= t && Math.abs(a[1] - b[1]) <= t && Math.abs(a[2] - b[2]) <= t;
const rgb = s => (/(\d+),\s*(\d+),\s*(\d+)/.exec(s) || []).slice(1).map(Number);

async function view(p, v) {
  if (v === 'spotlight') { await p.evaluate(() => document.querySelector('#lgttTop [data-act="goto-discover"]').click()); await sleep(900); return; }
  await p.evaluate(() => { const b = document.querySelector('.bsp [data-spot="back"]'); if (document.getElementById('lgttStage').dataset.view === 'spotlight' && b) b.click(); const m = document.querySelector('#bmnMsg.open [data-close], #bmnMsg.open .bm-close'); m && m.click(); });
  await p.evaluate(v => { const b = document.querySelector('#lgttDock [data-dock="' + v + '"]'); b && b.click(); }, v); await sleep(900);
}
/* The band = bottom 34px of the screen (home-indicator zone). Measured left and right of the dock and under it. */
async function band(p, label, H) {
  const buf = await p.screenshot({ path: OUT + '/band-' + label + '.png' });
  const im = png(buf); H = H || im.h; const W = im.w;
  const pts = [[3, H - 3], [W - 4, H - 3], [3, H - 18], [Math.round(W / 2), H - 2]].map(([x, y]) => im.px(x, y));
  const above = [im.px(3, H - 70), im.px(W - 4, H - 70)];
  return { pts, above, W, H };
}
async function state(p) {
  return p.evaluate(() => {
    const H = innerHeight, d = document.getElementById('lgttDock').getBoundingClientRect(), lg = document.getElementById('lgtt').getBoundingClientRect();
    const surf = (() => { for (const e of document.elementsFromPoint(2, H - 2)) { if (e.tagName === 'HTML' || e.tagName === 'BODY' || e.id === 'lgtt') continue; const c = getComputedStyle(e).backgroundColor; const m = /rgba?\(([^)]+)\)/.exec(c); if (m) { const a = m[1].split(',').map(Number); if ((a[3] === undefined ? 1 : a[3]) >= .98) return 'rgb(' + a.slice(0, 3).join(', ') + ')'; } } return ''; })();
    const gs = document.querySelector('#lgttTop .bmn-gs-host');
    return { H, W: innerWidth, theme: document.documentElement.dataset.bmnTheme, view: document.getElementById('lgttStage').dataset.view, canvas: window.BMNFront && BMNFront.canvas(), html: getComputedStyle(document.documentElement).backgroundColor, body: getComputedStyle(document.body).backgroundColor, lgttBg: getComputedStyle(document.getElementById('lgtt')).backgroundColor, surf, dockBottomGap: Math.round((H - d.bottom) * 10) / 10, dockH: Math.round(d.height), lgttBottom: Math.round(lg.bottom), gap: window.__bmnFrontGap || 0, extra: window.__bmnExtra || 0, gsTop: gs ? Math.round(gs.getBoundingClientRect().top) : null };
  });
}
/* 'discover' (the dock's Friends button) is now the full-bleed Friends video feed like For You, so it has no page surface band; the feed itself is covered by t_friends_feed.js and t_feed_fit.js */
const PAGES = ['profile', 'spotlight'];

async function runIphoneStandalone(theme) {
  const u = await newUser(U.A, { settle: 3200, theme, scheme: theme, ctx: ctxOpts(), init: standaloneInit });
  const p = u.p; await insets(p, IPHONE.top, IPHONE.bottom, true); await sleep(1800);
  const tag = 'iPhone standalone ' + theme;
  for (const v of ['feed'].concat(PAGES, ['inbox'])) {
    await view(p, v); await sleep(500);
    const s = await state(p), b = await band(p, 'standalone-' + theme + '-' + v);
    const canvasOk = s.html === s.surf && s.body === s.surf && s.lgttBg === s.surf;
    check(tag + ' / ' + v + ': canvas (html, body, #lgtt) = the surface at the bottom edge, not hard-coded black', canvasOk && s.canvas === s.surf, JSON.stringify({ surf: s.surf, html: s.html, body: s.body, lgtt: s.lgttBg }));
    const cont = b.pts.slice(0, 3).every((c, i) => near(c, b.above[i % 2], 10));
    if (v === 'feed') {
      const im = png(await p.screenshot()), H = im.h, edge = [3, 386].every(x => near(im.px(x, H - 30), im.px(x, H - 40), 12));
      const notFlat = b.pts.slice(0, 3).every(c => !near(c, rgb(s.html), 4) && lum(c) > 8);
      check(tag + ' / feed: the video runs through the home-indicator band (no edge, not the flat canvas, not black)', edge && notFlat, JSON.stringify({ band: b.pts, canvas: s.html }));
    }
    else {
      check(tag + ' / ' + v + ': home-indicator band pixels continue the page surface (no strip)', cont, JSON.stringify(b));
      if (theme === 'light') check(tag + ' / ' + v + ': band is light in light theme', b.pts.slice(0, 3).every(c => lum(c) > 200), JSON.stringify(b.pts));
      else check(tag + ' / ' + v + ': band is the dark theme surface (dark: plain OLED black is the design now)', b.pts.slice(0, 3).every(c => lum(c) < 60), JSON.stringify({ px: b.pts, surf: s.surf }));
    }
  }
  await view(p, 'feed'); const s = await state(p);
  check(tag + ': dock sits above the home indicator (≥ 12px from the bottom edge), 64px tall', s.dockBottomGap >= 12 && s.dockBottomGap <= 24 && s.dockH === 64, JSON.stringify(s));
  check(tag + ': app is not stretched past the viewport (no clipped dock)', s.lgttBottom === s.H && s.extra === 0, JSON.stringify(s));
  const vp = await p.evaluate(() => window.BMNFront.viewport());
  check(tag + ': full-screen viewport: document is screen height, no gap, nothing extended', vp.doc === IPHONE.h && vp.gap === 0 && !vp.extended, JSON.stringify(vp));
  check(tag + ': no page errors', u.errs.length === 0, u.errs.slice(0, 2).join(' || '));
  return u;
}

(async () => {
  await seed();
  // 1 + 3 + 4: dark
  let u = await runIphoneStandalone('dark');
  // 8: theme switching without refreshing (System mode follows the device; switch device appearance live)
  await u.ctx.close();
  u = await newUser(U.A, { settle: 3200, theme: 'system', scheme: 'dark', ctx: ctxOpts(), init: standaloneInit });
  let p = u.p; await insets(p, IPHONE.top, IPHONE.bottom, true); await sleep(1200);
  await view(p, 'profile');
  const before = await state(p);
  await p.emulateMedia({ colorScheme: 'light' }); await sleep(1200);
  const after = await state(p), bandAfter = await band(p, 'switch-to-light');
  check('theme switch without refresh: dark → light repaints the canvas and the band', before.theme === 'dark' && after.theme === 'light' && after.canvas === after.surf && lum(rgb(after.canvas)) > 200 && bandAfter.pts.slice(0, 3).every(c => lum(c) > 200), JSON.stringify({ before: before.canvas, after: after.canvas, band: bandAfter.pts }));
  await p.emulateMedia({ colorScheme: 'dark' }); await sleep(1200);
  const back = await state(p);
  check('theme switch without refresh: light → dark repaints again', back.theme === 'dark' && back.canvas === back.surf && lum(rgb(back.canvas)) < 40, JSON.stringify(back));
  // 9: rotation and returning to the app
  await p.setViewportSize({ width: IPHONE.h, height: IPHONE.w }); await p.evaluate(() => window.dispatchEvent(new Event('orientationchange'))); await sleep(900);
  await p.setViewportSize({ width: IPHONE.w, height: IPHONE.h }); await p.evaluate(() => window.dispatchEvent(new Event('orientationchange'))); await sleep(1300);
  const rot = await state(p);
  check('after rotating and back: canvas, dock and glass switch are correct', rot.canvas === rot.surf && rot.dockBottomGap >= 12 && rot.lgttBottom === rot.H && (rot.gsTop === null || rot.gsTop >= IPHONE.top), JSON.stringify(rot));
  await p.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })); }); await sleep(1300);
  await view(p, 'feed'); await sleep(400);
  const ret = await state(p);
  check('after leaving and returning to the app: canvas follows the feed, dock unchanged', ret.canvas === ret.surf && ret.dockBottomGap >= 12 && ret.dockH === 64, JSON.stringify(ret));
  check('theme/rotation run: no page errors', u.errs.length === 0, u.errs.slice(0, 2).join(' || '));
  await u.ctx.close();
  // 2 + 3 + 4: light
  u = await runIphoneStandalone('light'); await u.ctx.close();

  // The real iPhone bug (installed app, black-translucent status bar): iOS reports a viewport one status bar SHORT
  // (844 - 47 = 797) while the document is no taller than that. Chromium cannot reproduce WebKit's behaviour, so the short
  // viewport is emulated (window 797, screen 844) and the LAYOUT is checked: the document and every page layer must reach the
  // physical bottom (844), the dock must stay inside the reported viewport, and nothing may scroll. Pixels beyond the reported
  // viewport cannot be screenshotted in Chromium; only a real iPhone shows them.
  const SHORT = IPHONE.h - IPHONE.top;
  const layers = p => p.evaluate(() => {
    const H = innerHeight, W = innerWidth, st = document.getElementById('lgttStage');
    const big = [...new Set(document.elementsFromPoint(3, H - 3).concat(document.elementsFromPoint(W - 4, H - 3)))].filter(e => st.contains(e) && !e.closest('#lgttDock')).map(e => [e, e.getBoundingClientRect()]).filter(([, r]) => r.width >= W * .9 && r.height >= H * .5);
    const d = e => e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + (typeof e.className === 'string' && e.className ? '.' + e.className.trim().split(/\s+/)[0] : '');
    const dk = document.getElementById('lgttDock').getBoundingClientRect(), r = e => Math.round(document.getElementById(e).getBoundingClientRect().bottom);
    return { H, view: st.dataset.view, api: window.BMNFront.viewport(), docH: Math.round(document.documentElement.getBoundingClientRect().height), bodyMin: getComputedStyle(document.body).minHeight, lgtt: r('lgtt'), stage: r('lgttStage'), short: big.filter(([, b]) => b.bottom < screen.height - 1).map(([e, b]) => d(e) + '→' + Math.round(b.bottom)), n: big.length, dockBottom: Math.round(dk.bottom * 10) / 10, dockH: Math.round(dk.height), scrollY: window.scrollY, msg: (() => { const m = document.querySelector('#bmnMsg'); return m && getComputedStyle(m).display !== 'none' ? Math.round(m.getBoundingClientRect().bottom) : null; })() };
  });
  for (const theme of ['dark', 'light']) {
    u = await newUser(U.A, { settle: 3200, theme, scheme: theme, ctx: ctxOpts({ h: SHORT }), init: standaloneInit });
    p = u.p; await insets(p, IPHONE.top, IPHONE.bottom, true); await sleep(1800);
    const tag = 'short iOS viewport ' + SHORT + '/' + IPHONE.h + ' (' + theme + ')';
    for (const v of ['feed', 'profile', 'inbox', 'spotlight']) {
      await view(p, v); await sleep(500);
      const L = await layers(p);
      check(tag + ' / ' + v + ': document, app shell and stage reach the physical bottom (' + IPHONE.h + ')', L.docH === IPHONE.h && L.bodyMin === IPHONE.h + 'px' && L.lgtt === IPHONE.h && L.stage === IPHONE.h && L.api.extended && L.api.gap === IPHONE.top, JSON.stringify(L));
      check(tag + ' / ' + v + ': every page layer at the bottom runs to the physical bottom (none stops at ' + SHORT + ')', L.n > 0 && L.short.length === 0 && (L.msg === null || L.msg === IPHONE.h), JSON.stringify(L));
      check(tag + ' / ' + v + ': dock 64px, stays inside the reported viewport (8px above ' + SHORT + '), page does not scroll', L.dockH === 64 && L.dockBottom === SHORT - 8 && L.scrollY === 0, JSON.stringify(L));
    }
    // a programmatic scroll of the taller document is undone
    await p.evaluate(() => window.scrollTo(0, 30)); await sleep(400);
    check(tag + ': the taller document never stays scrolled', (await p.evaluate(() => window.scrollY)) === 0, '');
    // WebKit then gives the app the full screen: everything returns to the normal layout, no extension left over
    await p.setViewportSize({ width: IPHONE.w, height: IPHONE.h }); await p.evaluate(() => window.dispatchEvent(new Event('resize'))); await sleep(1500);
    await view(p, 'profile'); const F = await layers(p), s2 = await state(p);
    check(tag + ': when iOS reports the full screen, the extension is removed and the dock is at its normal place', F.api.gap === 0 && !F.api.extended && F.lgtt === IPHONE.h && s2.extra === 0 && Math.abs(s2.dockBottomGap - 20.4) < 0.6 && F.short.length === 0, JSON.stringify({ F, s2 }));
    check(tag + ': no page errors', u.errs.length === 0, u.errs.slice(0, 2).join(' || '));
    await u.ctx.close();
  }
  // Short viewport but iOS reports no home-indicator inset: the shell is not extended (bars could sit under the indicator)
  u = await newUser(U.A, { settle: 3200, theme: 'dark', scheme: 'dark', ctx: ctxOpts({ h: SHORT }), init: standaloneInit });
  p = u.p; await insets(p, IPHONE.top, 0, true); await sleep(1800); await view(p, 'profile');
  { const L = await layers(p); check('short viewport without a bottom inset: document still full height, shell not extended, dock visible', L.docH === IPHONE.h && !L.api.extended && L.lgtt === SHORT && L.dockBottom === SHORT - 8, JSON.stringify(L)); }
  await u.ctx.close();
  // Layout Lab experiments ("Extend app", "100lvh") switched on: they win, bmn-front does not extend on top of them
  u = await newUser(U.A, { settle: 3200, theme: 'dark', scheme: 'dark', ctx: ctxOpts({ h: SHORT }), init: standaloneInit + ';try{localStorage.setItem("bmn-lab",JSON.stringify({ext34:true}))}catch(e){}' });
  p = u.p; await insets(p, IPHONE.top, IPHONE.bottom, true); await sleep(1800); await view(p, 'profile');
  { const L = await layers(p); check('Layout Lab "Extend app" on: bmn-front leaves the extension to the Lab', !L.api.extended && L.lgtt === SHORT + 34, JSON.stringify(L)); }
  await u.ctx.close();

  // 5: Safari browser mode (not installed): 390x664 page, Safari's own bars around it
  for (const theme of ['dark', 'light']) {
    u = await newUser(U.A, { settle: 3200, theme, scheme: theme }); p = u.p; await insets(p, IPHONE.top, IPHONE.bottom, false); await sleep(1200);
    await view(p, 'profile'); const s = await state(p), b = await band(p, 'safari-' + theme + '-profile');
    check('Safari browser mode (' + theme + '): canvas = page surface (Safari tints its toolbar from it), no gap logic', s.canvas === s.surf && s.gap === 0 && b.pts.slice(0, 3).every((c, i) => near(c, b.above[i % 2], 10)), JSON.stringify({ s, px: b.pts }));
    check('Safari browser mode (' + theme + '): dock 64px, ≥ 12px from the bottom', s.dockH === 64 && s.dockBottomGap >= 12, JSON.stringify(s));
    await u.ctx.close();
  }
  // 6: Android, 7: desktop
  for (const dev of ['android', 'desktop']) for (const theme of ['dark', 'light']) {
    u = await newUser(U.A, { settle: 3200, theme, scheme: theme, device: dev }); p = u.p; await sleep(600);
    await view(p, 'profile'); const s = await state(p), b = await band(p, dev + '-' + theme + '-profile');
    if (dev === 'android') check(dev + ' (' + theme + '): canvas follows the page surface, bottom band continues the page', s.canvas === s.surf && s.gap === 0 && b.pts.slice(0, 2).every((c, i) => near(c, b.above[i % 2], 10)), JSON.stringify({ canvas: s.canvas, surf: s.surf, px: b.pts.slice(0, 2), above: b.above }));
    else {
      const m = await p.evaluate(() => { const st = document.getElementById('lgttStage').getBoundingClientRect(); return { stageW: Math.round(st.width), W: innerWidth, lgttInline: document.getElementById('lgtt').style.getPropertyValue('background-color'), lgttBg: getComputedStyle(document.getElementById('lgtt')).backgroundColor }; });
      check('desktop (' + theme + '): margins beside the centred stage are the plain page colour (black / white), set by CSS only (#lgtt has no inline colour)', m.stageW < m.W && !m.lgttInline && m.lgttBg === (theme === 'dark' ? 'rgb(0, 0, 0)' : 'rgb(255, 255, 255)'), JSON.stringify(m));
      check('desktop (' + theme + '): canvas follows the theme, no gap logic', s.gap === 0 && s.html === (theme === 'light' ? 'rgb(243, 245, 251)' : 'rgb(5, 6, 13)'), JSON.stringify(s));
    }
    if (dev === 'android') check('android (' + theme + '): dock 64px, 12px from the bottom (no safe area on this device)', s.dockH === 64 && Math.abs(s.dockBottomGap - 12) <= 1, JSON.stringify(s));
    check(dev + ' (' + theme + '): no page errors', u.errs.length === 0, u.errs.slice(0, 2).join(' || '));
    await u.ctx.close();
  }
  const r = summary(); console.log('\nRESULT bottom safe area: ' + r.pass + ' passed, ' + r.fail + ' failed');
  await close(); process.exit(r.fail ? 1 : 0);
})().catch(async e => { console.error(e); await close(); process.exit(1); });
