/* Liquid Glass Studio port (bmn-glass/bmn-lgs.js): maths + wiring. TEST ONLY. Chromium emulation; real Safari / Android phones are not covered.
 * The maths was also compared with the studio's REAL fragment shader run in headless Chromium (see report: mean error < 2/255 over the glass body). */
const { newUser, check, sleep, summary, U } = require('../lib.js'); const { seed } = require('./seed.js');
const DEV = process.env.DEVICE || 'iphone', T = DEV + ' ';
(async () => {
  await seed();
  const u = await newUser(U.A, { settle: 3500, device: DEV }); const p = u.p; await sleep(1500);
  const m = await p.evaluate(() => {
    const L = window.BMNLGS; if (!L) return { none: true };
    const o = L.opt({ nl: 1.5 });
    const dm = L.dispMap(120, 64, 32), c = document.createElement('canvas'), img = new Image();
    return { p0: L.profile(0, 20, 1.4), p10: L.profile(10, 20, 1.4), pT: L.profile(20, 20, 1.4), pFar: L.profile(35, 20, 1.4),
      geo0: L.geo(0.5, 30, 0.2), geo7: L.geo(7, 30, 0.2), geo12: L.geo(12, 30, 0.2),
      top: L.rimAlpha(0.25, Math.PI / 2), side: L.rimAlpha(0.25, 0), deep: L.rimAlpha(9, Math.PI / 2), hair: L.rimAlpha(2.5, Math.PI / 2), hairDefault: L.opt().rimScale,
      sc: dm && dm.scale, ch: dm && dm.channels, bezel: dm && dm.bezel,
      cap: L.rimCanvas(120, 64, 32, 2) && L.rimCanvas(120, 64, 32, 2).width,
      mode: document.documentElement.getAttribute('data-bmn-lgs-mode'), tier: window.__bmnGlassTier,
      n: document.querySelectorAll('.lg-glass').length, withRim: document.querySelectorAll('.lg-glass[data-bmn-lgs]').length,
      lite: document.querySelectorAll('[data-bmn-lgs=lite]').length, liteKids: document.querySelectorAll('[data-bmn-lgs=lite]>.bmn-lgs-rim').length };
  });
  check(T + 'A0: the studio port is loaded', !m.none);
  check(T + 'A1: edge profile: strongest at the rim (~0.98 = tan 44.4 deg), falls to 0 at the thickness', Math.abs(m.p0 - 0.98) < 0.02 && m.p10 > 0 && m.p10 < m.p0 && m.pT === 0 && m.pFar === 0, JSON.stringify([m.p0, m.p10, m.pT]));
  check(T + 'A2: fresnel/glare band: full at the edge, gone by ~7px', m.geo0 === 1 && m.geo7 === 0 && m.geo12 === 0, JSON.stringify([m.geo0, m.geo7, m.geo12]));
  check(T + 'A3: HAIRLINE highlight: visible only in the outer ~1px, stronger on top/bottom, nothing from 2.5px in (very tiny like iPhone)', m.top > 0.12 && m.top < 0.6 && m.side < m.top && m.hair < 0.02 && m.deep === 0 && m.hairDefault >= 3, JSON.stringify([m.top, m.side, m.hair, m.deep]));
  check(T + 'A4: colour split 1.14 / 1 / 0.86 as in the studio', m.ch && Math.abs(m.ch.r / m.ch.g - 1.14) < 0.01 && Math.abs(m.ch.b / m.ch.g - 0.86) < 0.01, JSON.stringify(m.ch));
  check(T + 'A5: rim canvas has the requested size at 2x', m.cap === 240, String(m.cap));
  if (m.tier === 'lite') {
    check(T + 'B1: Android (flat tier): NO Liquid Glass rim overlay anywhere', m.lite === 0 && m.withRim === 0, JSON.stringify([m.lite, m.withRim]));
    check(T + 'B2: Android (flat tier): no bend mode', !m.mode, String(m.mode));
  } else {
    check(T + 'B1: engine glass pieces carry the studio rim', m.n > 10 && m.withRim >= m.n * 0.5, JSON.stringify([m.n, m.withRim]));
    const css = await p.evaluate(() => { const e = document.querySelector('.lg-glass[data-bmn-lgs]'); if (!e) return null; const c = getComputedStyle(e, '::before'); return { bg: c.backgroundImage.slice(0, 30), op: c.opacity, rim: getComputedStyle(e).getPropertyValue('--lg-rim').slice(0, 20) }; });
    check(T + 'B2: the rim image is the studio one (data:image/png) at full strength', css && /url\("?data:image\/png/.test(css.bg) && +css.op === 1, JSON.stringify(css));
    const dbl = await p.evaluate(() => [...document.querySelectorAll('.bmn-ctl-ov[data-bmn-lgs]')].filter(e => getComputedStyle(e, '::after').boxShadow !== 'none').length);
    check(T + 'B3: the old CSS bevel is off where the studio rim is on (no two rims)', dbl === 0, String(dbl));
  }
  // off switch
  await p.evaluate(() => BMNLGSApply.off()); await sleep(300);
  check(T + 'C1: ?lgs=off switch removes it again', await p.evaluate(() => document.querySelectorAll('[data-bmn-lgs]').length === 0));
  await u.ctx.close(); summary(); process.exit(0);
})();
