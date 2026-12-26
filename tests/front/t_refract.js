/* Glass refraction (bmn-refract.js): Chromium EMULATION pixel test. TEST ONLY. DEVICE=iphone|android|desktop
 * iphone profile = WebKit user agent: refraction must switch itself off (iOS cannot run an SVG filter inside backdrop-filter) and the existing glass stays.
 * android / desktop profiles = Chromium: stripes are put behind the dock; the dock is photographed with the displacement filter on and with an
 * otherwise identical plain blur; the rim must differ strongly (bent stripes), the middle must not. This does NOT prove anything on a real phone. */
const { newUser, check, sleep, summary, U } = require('../lib.js');
const { seed } = require('./seed.js');
const DEV = process.env.DEVICE || 'iphone', T = DEV + ' ';
(async () => {
  await seed();
  const u = await newUser(U.A, { settle: 3500, theme: 'dark', scheme: 'dark', device: DEV }); const p = u.p;
  await p.mouse.click(2, 2).catch(() => { });
  check(T + 'R1: BMNRefract is loaded', await p.evaluate(() => !!window.BMNRefract));
  const st0 = await p.evaluate(() => BMNRefract.status());

  if (DEV === 'iphone') {
    check(T + 'R2: on a WebKit (iPhone) engine it reports "unsupported" and stays off', st0.capable === false && st0.running === false && (await p.evaluate(() => document.documentElement.getAttribute('data-bmn-refract'))) === 'unsupported', JSON.stringify(st0));
    await p.evaluate(() => BMNRefract.on()); await sleep(500);
    check(T + 'R2b: even forced on, nothing is applied (no filter, no class)', await p.evaluate(() => !document.documentElement.classList.contains('bmn-refract-on') && !document.querySelector('[data-bmn-rf]') && !(getComputedStyle(document.querySelector('#lgtt .lgtt-dock')).backdropFilter || '').includes('url(')));
    await p.evaluate(() => BMNRefract.auto());
  } else if (DEV === 'android') {
    check(T + 'R2: Android never gets Liquid Glass: refraction reports unsupported and stays off', st0.capable === false && st0.running === false, JSON.stringify(st0));
    await p.evaluate(() => BMNRefract.on()); await sleep(600);
    check(T + 'R2b: even forced on, nothing is applied (no filter, no class)', await p.evaluate(() => !document.documentElement.classList.contains('bmn-refract-on') && !document.querySelector('[data-bmn-rf]')), 'applied');
  } else {
    check(T + 'R2: this engine is Chromium and supports an SVG filter in backdrop-filter', st0.capable === true, JSON.stringify(st0));
    await p.evaluate(() => { document.documentElement.classList.remove('bmn-fx-1', 'bmn-fx-2'); BMNRefract.on(); }); await sleep(1200);
    const st1 = await p.evaluate(() => BMNRefract.status());
    check(T + 'R3: forcing it on starts it and finds glass surfaces', st1.running === true && st1.surfaces >= 1, JSON.stringify(st1));
    const owned = await p.evaluate(() => document.documentElement.classList.contains('bmn-glass-on'));
    if (owned) {
      check(T + 'R4: the glass engine owns the dock here, so no second backdrop layer is added to it', await p.evaluate(() => !document.querySelector('#lgttDock').hasAttribute('data-bmn-rf') && !/url\(/.test(getComputedStyle(document.querySelector('#lgttDock')).backdropFilter || '')));
      await p.evaluate(() => BMNRefract.off()); await sleep(300); await p.evaluate(() => BMNRefract.auto());
      const bad0 = (u.errs || []).filter(e => !/403|Failed to load resource|net::ERR|jsdelivr|unpkg/i.test(String(e)));
      check(T + 'R8: no page errors', bad0.length === 0, bad0.slice(0, 3).join(' | '));
      const r0 = summary(); console.log(JSON.stringify(r0)); process.exit(r0.fail ? 1 : 0);
    }
    const dockInfo = await p.evaluate(() => { const d = document.querySelector('#lgtt .lgtt-dock'); const cs = getComputedStyle(d); return { has: d.hasAttribute('data-bmn-rf'), bf: cs.backdropFilter || cs.webkitBackdropFilter, f: !!document.getElementById((d.style.getPropertyValue('--bmn-rf').match(/#(\w+)/) || [])[1]), r: d.getBoundingClientRect().toJSON() }; });
    check(T + 'R4: the dock carries a displacement filter in its backdrop-filter', dockInfo.has && /url\(/.test(dockInfo.bf || '') && dockInfo.f, JSON.stringify(dockInfo).slice(0, 220));

    // R5: pixel proof. Vertical stripes behind the dock; compare filter ON with the same blur and no displacement.
    await p.evaluate(() => {
      const d = document.querySelector('#lgtt .lgtt-dock'), r = d.getBoundingClientRect();
      const s = document.createElement('div'); s.id = 'rfstripe';
      s.style.cssText = 'position:fixed;left:' + (r.left - 30) + 'px;top:' + (r.top - 30) + 'px;width:' + (r.width + 60) + 'px;height:' + (r.height + 60) + 'px;z-index:' + Math.max(0, (parseInt(getComputedStyle(d).zIndex) || 2) - 1) + ';pointer-events:none;background:repeating-linear-gradient(90deg,#fff 0 6px,#111 6px 12px)';
      d.parentElement.insertBefore(s, d);
    });
    await sleep(500);
    const clip = await p.evaluate(() => { const r = document.querySelector('#lgtt .lgtt-dock').getBoundingClientRect(); return { x: Math.max(0, r.left), y: Math.max(0, r.top), width: r.width, height: r.height }; });
    const shotOn = (await p.screenshot({ clip })).toString('base64');
    await p.evaluate(() => { const d = document.querySelector('#lgtt .lgtt-dock'); d.setAttribute('data-ctl', '1'); d.style.setProperty('-webkit-backdrop-filter', 'blur(1.2px) saturate(1.55) brightness(1.05)', 'important'); d.style.setProperty('backdrop-filter', 'blur(1.2px) saturate(1.55) brightness(1.05)', 'important'); });
    await sleep(500);
    const shotCtl = (await p.screenshot({ clip })).toString('base64');
    const res = await p.evaluate(async ([a, b]) => {
      const load = async s => { const bl = await (await fetch('data:image/png;base64,' + s)).blob(); const bm = await createImageBitmap(bl); const c = document.createElement('canvas'); c.width = bm.width; c.height = bm.height; const g = c.getContext('2d'); g.drawImage(bm, 0, 0); return g.getImageData(0, 0, c.width, c.height); };
      const A = await load(a), B = await load(b), w = A.width, h = A.height; const band = (x0, x1) => { let s = 0, n = 0; for (let y = Math.round(h * .25); y < Math.round(h * .75); y++) for (let x = x0; x < x1; x++) { const i = (y * w + x) * 4; s += Math.abs(A.data[i] - B.data[i]) + Math.abs(A.data[i + 1] - B.data[i + 1]) + Math.abs(A.data[i + 2] - B.data[i + 2]); n += 3; } return s / n; };
      const edge = Math.min(24, Math.round(w * .08)); const left = band(2, edge + 2), right = band(w - edge - 2, w - 2), mid = band(Math.round(w * .35), Math.round(w * .65));
      const ct = D => { let c = 0, n = 0; const y = Math.round(h / 2); for (let x = Math.round(w * .4) + 1; x < Math.round(w * .6); x++) { const i = (y * w + x) * 4, j = i - 4; c += Math.abs(D[i] - D[j]); n++; } return c / n; };
      return { w, h, left: +left.toFixed(1), right: +right.toFixed(1), mid: +mid.toFixed(1), stripeContrast: +ct(A.data).toFixed(1), plainBlurContrast: +ct(B.data).toFixed(1) };
    }, [shotOn, shotCtl]);
    check(T + 'R5: the rim differs a lot from a plain blur (bent stripes)', Math.max(res.left, res.right) > 6, JSON.stringify(res));
    check(T + 'R5b: the middle of the pill is left alone (rim lens, not a smear)', res.mid < Math.max(res.left, res.right) * 0.6, JSON.stringify(res));
    check(T + 'R5c: the stripes stay sharp through the glass (refraction, not blur)', res.stripeContrast >= res.plainBlurContrast * 0.8, JSON.stringify(res));

    // R6: switching off removes everything again
    await p.evaluate(() => { const d = document.querySelector('#lgtt .lgtt-dock'); d.style.removeProperty('backdrop-filter'); d.style.removeProperty('-webkit-backdrop-filter'); document.getElementById('rfstripe').remove(); BMNRefract.off(); }); await sleep(600);
    check(T + 'R6: off removes the class, the markers and the filters', await p.evaluate(() => !document.documentElement.classList.contains('bmn-refract-on') && !document.querySelector('[data-bmn-rf]') && document.querySelectorAll('svg defs filter[id^="bmnRf"]').length === 0 && BMNRefract.active() === false));
    // R7: the performance governor releases it
    await p.evaluate(() => { BMNRefract.on(); }); await sleep(700);
    await p.evaluate(() => document.documentElement.classList.add('bmn-fx-1')); await sleep(500);
    check(T + 'R7: the performance governor (fx level 1) switches it off at once', await p.evaluate(() => BMNRefract.active() === false));
    await p.evaluate(() => document.documentElement.classList.remove('bmn-fx-1')); await sleep(500);
    check(T + 'R7b: and it comes back when the governor is calm again', await p.evaluate(() => BMNRefract.active() === true));
    await p.evaluate(() => BMNRefract.auto());
  }
  const bad = (u.errs || []).filter(e => !/403|Failed to load resource|net::ERR|jsdelivr|unpkg/i.test(String(e)));
  check(T + 'R8: no page errors', bad.length === 0, bad.slice(0, 3).join(' | '));
  const r = summary(); console.log(JSON.stringify(r)); process.exit(r.fail ? 1 : 0);
})().catch(e => { console.error('CRASH', e); process.exit(2); });
