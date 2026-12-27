/* iPhone Liquid Glass refraction over the feed video (bmn-glass/bmn-lgs-refract.js). Chromium EMULATION only, TEST ONLY.
 * (1) maths: the ring painter (scaled-copy bands) vs an exact per-pixel reference of the studio displacement.
 * (2) wiring: canvases behind glass over the video, transparent middle, stop rules, switches, Android flat.
 * (3) pixels: screenshot with refraction on vs off differs at the glass rims and nowhere else.
 * None of this is real Safari. DEVICE=iphone|android */
const { newUser, check, sleep, summary, U } = require('../lib.js');
const { seed } = require('./seed.js');
const DEV = process.env.DEVICE || 'iphone', T = DEV + ' ';
(async () => {
  await seed();
  const u = await newUser(U.A, { settle: 5000, theme: 'dark', scheme: 'dark', device: DEV }); const p = u.p; await sleep(2500);
  if (DEV === 'android') {
    const st = await p.evaluate(() => ({ s: window.BMNLGSRefract && BMNLGSRefract.status(), a: document.documentElement.getAttribute('data-bmn-lgs-refract'), n: document.querySelectorAll('canvas.bmn-lgs-rf').length }));
    check(T + 'RF0: Android is flat, no refraction canvases', st.n === 0 && /off:flat/.test(st.a || ''), JSON.stringify(st));
    await u.ctx.close(); summary(); process.exit(0);
  }
  /* ---------- (1) maths ---------- */
  const m = await p.evaluate(() => {
    const L = window.BMNLGS, R = window.BMNLGSRefract, out = [];
    const shapes = [[340, 56, 28], [44, 44, 22], [347, 44, 16], [193, 36, 18], [48, 44, 22]];
    for (const [w, h, r] of shapes) {
      const S = 2, W = w * S, H = h * S, geo = R._geoFor(w, h, r);
      const src = document.createElement('canvas'); src.width = W; src.height = H; const sg = src.getContext('2d');
      const gr = sg.createLinearGradient(0, 0, W, H); gr.addColorStop(0, '#f00'); gr.addColorStop(.33, '#0f0'); gr.addColorStop(.66, '#00f'); gr.addColorStop(1, '#ff0'); sg.fillStyle = gr; sg.fillRect(0, 0, W, H);
      for (let y = 0; y < H; y += 14) { sg.fillStyle = (y / 14) % 2 ? 'rgba(0,0,0,.35)' : 'rgba(255,255,255,.3)'; sg.fillRect(0, y, W, 7); }
      for (let x = 0; x < W; x += 22) { sg.fillStyle = (x / 22) % 2 ? 'rgba(0,0,0,.55)' : 'rgba(255,255,255,.5)'; sg.fillRect(x, 0, 11, H); }
      const dst = document.createElement('canvas'); dst.width = W; dst.height = H; R._paintRing(dst.getContext('2d'), src, W, H, w, h, r, geo, S);
      const A = dst.getContext('2d').getImageData(0, 0, W, H).data, B = sg.getImageData(0, 0, W, H).data;
      let n = 0, sum = 0, sumBase = 0, big = 0, inner = 0, innerN = 0, errs = [];
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const f = L.field(w, h, r, (x + .5) / S, (y + .5) / S), i = (y * W + x) * 4;
        if (f.n > geo.T + 1.2) { inner += A[i + 3]; innerN++; continue; }
        if (f.n < 0.8 || f.n > geo.T - 0.8) continue;
        const e = L.profile(f.n, geo.T, 1.4) * geo.B, qx = (x + .5) / S - f.nx * -e * -1, qy = (y + .5) / S - f.ny * e;   // sample at p - normal*e (inward)
        const sx = Math.min(W - 1.001, Math.max(0, qx * S - .5)), sy = Math.min(H - 1.001, Math.max(0, qy * S - .5)), x0 = sx | 0, y0 = sy | 0, fx = sx - x0, fy = sy - y0;
        let d = 0, db = 0;
        for (let c = 0; c < 3; c++) {
          const v = (B[(y0 * W + x0) * 4 + c] * (1 - fx) + B[(y0 * W + x0 + 1) * 4 + c] * fx) * (1 - fy) + (B[((y0 + 1) * W + x0) * 4 + c] * (1 - fx) + B[((y0 + 1) * W + x0 + 1) * 4 + c] * fx) * fy;
          d += Math.abs(A[i + c] - v); db += Math.abs(B[i + c] - v);
        }
        d /= 3; db /= 3; sum += d; sumBase += db; n++; errs.push(d); if (d > 60) big++;
      }
      errs.sort((a, b) => a - b);
      out.push({ shape: w + 'x' + h + 'r' + r, T: +geo.T.toFixed(1), B: +geo.B.toFixed(1), bands: geo.bands.length, n, mean: +(sum / n).toFixed(1), p95: +errs[Math.floor(errs.length * .95)].toFixed(1), baseline: +(sumBase / n).toFixed(1), bigFrac: +(big / n).toFixed(3), innerAlpha: innerN ? +(inner / innerN).toFixed(2) : 0 });
    }
    return out;
  });
  for (const o of m) {
    check(T + 'RF1 ' + o.shape + ': ring painter matches the exact studio displacement (mean error < 25/255 and clearly better than no bend)', o.mean < 25 && o.mean < o.baseline * 0.55, JSON.stringify(o));
    check(T + 'RF1b ' + o.shape + ': the middle of the glass is left transparent (alpha 0)', o.innerAlpha === 0, JSON.stringify(o));
  }
  console.log('INFO maths', JSON.stringify(m));
  /* ---------- (2) wiring ---------- */
  const st = await p.evaluate(() => ({ s: BMNLGSRefract.status(), a: document.documentElement.getAttribute('data-bmn-lgs-refract'), n: document.querySelectorAll('canvas.bmn-lgs-rf').length }));
  check(T + 'RF2: refraction is running on the feed with canvases for the glass over the video', st.s.on && st.s.hosts >= 3 && st.n === st.s.hosts && st.a === 'on', JSON.stringify(st));
  const wire = await p.evaluate(() => {
    const cs = [...document.querySelectorAll('canvas.bmn-lgs-rf')], bad = [];
    cs.forEach(c => { let v = c.previousElementSibling; while (v && v.tagName === 'CANVAS') v = v.previousElementSibling; const h = c.__it && c.__it.node; if (!h || !h.classList.contains('lg-glass')) bad.push('no-host'); if (!v || v.tagName !== 'VIDEO') bad.push('not-after-video'); const st = getComputedStyle(c); if (st.pointerEvents !== 'none') bad.push('pe'); if (c.getAttribute('aria-hidden') !== 'true') bad.push('aria');
    });
    return { n: cs.length, bad: [...new Set(bad)] };
  });
  { const rail = await p.evaluate(() => [...document.querySelectorAll('canvas.bmn-lgs-rf')].filter(c => { const n = c.__it && c.__it.node; return n && n.closest('.lgtt-act-btn,.lgtt-side .lgtt-btn'); }).length);
    check(T + 'RF2b: the like / comment / save / share / sound icons are plain icons and never get a bent-picture ring', rail === 0, String(rail)); }
  check(T + 'RF3: every canvas sits right after the <video> (under the shade layers), belongs to a glass piece, ignores touches and is hidden from screen readers (live canvases are tainted by the cross-origin video: pixels are checked from screenshots instead)', wire.n >= 3 && wire.bad.length === 0, JSON.stringify(wire));
  const cost = await p.evaluate(async () => { await new Promise(r => setTimeout(r, 1500)); return BMNLGSRefract.status(); });
  console.log('INFO frame cost last', cost.lastMs.toFixed(1) + 'ms for', cost.drawn, 'pieces (Chromium software canvas, NOT an iPhone)');
  check(T + 'RF4: a frame of all pieces costs < 20 ms here (self-protection switches it off above 14 ms average)', cost.lastMs < 20, String(cost.lastMs));
  /* ---------- (3) pixels: on vs off ---------- */
  const rects = await p.evaluate(() => [...document.querySelectorAll('canvas.bmn-lgs-rf')].map(c => { const r = c.__it.node.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; }));
  await p.evaluate(() => { const v = document.querySelector('#lgtt .lgtt-media video'); v && v.pause(); }); await sleep(500);
  await p.evaluate(() => BMNLGSRefract.rescan()); await sleep(800);
  const on = await p.screenshot({ path: '/tmp/shots/rfp_on.png' });
  await p.evaluate(() => { BMNLGSRefract.off(); }); await sleep(600);
  const n0 = await p.evaluate(() => document.querySelectorAll('canvas.bmn-lgs-rf').length);
  check(T + 'RF5: switching it off removes every canvas', n0 === 0, String(n0));
  const off = await p.screenshot({ path: '/tmp/shots/rfp_off.png' });
  const diff = await p.evaluate(async ([a, b, rects]) => {
    const load = s => new Promise(r => { const i = new Image(); i.onload = () => r(i); i.src = 'data:image/png;base64,' + s; });
    const [ia, ib] = await Promise.all([load(a), load(b)]); const c = document.createElement('canvas'); c.width = ia.width; c.height = ia.height; const g = c.getContext('2d');
    g.drawImage(ia, 0, 0); const A = g.getImageData(0, 0, c.width, c.height).data; g.drawImage(ib, 0, 0); const B = g.getImageData(0, 0, c.width, c.height).data; const k = ia.width / innerWidth;
    const inRect = (x, y, m) => rects.some(r => x >= r.x - m && x <= r.x + r.w + m && y >= r.y - m && y <= r.y + r.h + m);
    let strong = 0, rim = 0, rimN = 0, away = 0, awayN = 0, mid = 0, midN = 0;
    const inMid = (x, y) => rects.some(r => r.w > 70 && r.h > 30 && x >= r.x + 20 && x <= r.x + r.w - 20 && y >= r.y + 16 && y <= r.y + r.h - 16);
    for (let y = 0; y < c.height; y += 2) for (let x = 0; x < c.width; x += 2) { const i = (y * c.width + x) * 4, d = (Math.abs(A[i] - B[i]) + Math.abs(A[i + 1] - B[i + 1]) + Math.abs(A[i + 2] - B[i + 2])) / 3; const X = x / k, Y = y / k;
      if (inMid(X, Y)) { mid += d; midN++; } else if (inRect(X, Y, 0)) { rim += d; rimN++; if (d > 20) strong++; } else if (!inRect(X, Y, 8)) { away += d; awayN++; } }
    return { strong, rim: +(rim / rimN).toFixed(2), mid: +(mid / Math.max(1, midN)).toFixed(2), away: +(away / awayN).toFixed(2) };
  }, [on.toString('base64'), off.toString('base64'), rects]);
  console.log('INFO pixel diff on vs off', JSON.stringify(diff));
  /* rim threshold 0.2 -> 0.12: the small rail icons (high rim share) are deliberately no longer refraction hosts, so the average over the remaining, larger glass pieces is lower; strong>=40 is unchanged */
  check(T + 'RF6: pixels change at the glass rims (refraction visible), not in the middle of the glass and not away from it', diff.strong >= 40 && diff.rim > 0.12 && diff.away < 0.6 && diff.mid < 0.8, JSON.stringify(diff));
  /* ---------- stop rules ---------- */
  await p.evaluate(() => { BMNLGSRefract.on(); }); await sleep(1500);
  const again = await p.evaluate(() => document.querySelectorAll('canvas.bmn-lgs-rf').length);
  check(T + 'RF7: switching it on again brings the canvases back', again >= 3, String(again));
  await p.evaluate(() => document.documentElement.classList.add('bmn-fx-2')); await sleep(1500);
  const gov = await p.evaluate(() => ({ n: document.querySelectorAll('canvas.bmn-lgs-rf').length, a: document.documentElement.getAttribute('data-bmn-lgs-refract') }));
  check(T + 'RF8: performance governor level 2 removes them at once', gov.n === 0 && /governor/.test(gov.a), JSON.stringify(gov));
  await p.evaluate(() => document.documentElement.classList.remove('bmn-fx-2')); await sleep(1500);
  await p.evaluate(() => { const b = document.querySelector('#lgttDock [data-dock="inbox"]'); b && b.click(); }); await sleep(1800);
  const inbox = await p.evaluate(() => ({ n: document.querySelectorAll('canvas.bmn-lgs-rf').length, a: document.documentElement.getAttribute('data-bmn-lgs-refract') }));
  check(T + 'RF9: on Inbox (no video behind the glass) there are no canvases', inbox.n === 0, JSON.stringify(inbox));
  const errs = (u.errs || []).filter(e => !/403|Failed to load resource|net::ERR|jsdelivr|unpkg/i.test(String(e)));
  check(T + 'RF10: no page errors', errs.length === 0, errs.slice(0, 3).join(' | '));
  await u.ctx.close(); summary(); process.exit(0);
})();
