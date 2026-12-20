/* Search pill morph: Spotlight's search field grows out of the search button (spring, clip-path + blur-in); not for #tag opens or reduced motion. Chromium emulation only; real-device feel is UNVERIFIED. */
const { newUser, check, sleep, summary } = require('../lib.js');
const { seed, U } = require('./seed.js');
const DEV = process.env.DEVICE || 'iphone', T = DEV + ' ';
const anims = p => p.evaluate(() => { const f = document.querySelector('.bsp-search'); if (!f) return null; const a = f.getAnimations(); return { n: a.length, clip: a.filter(x => x.effect && x.effect.getKeyframes().some(k => k.clipPath)).length, kids: [...f.children].map(c => c.getAnimations().length) }; });
(async () => {
  await seed(); const errs = [];
  let u = await newUser(U.A, { settle: 2500, theme: 'dark', scheme: 'dark', device: DEV }), p = u.p; p.on('pageerror', e => errs.push(String(e).slice(0, 160)));
  await p.evaluate(() => { const b = document.querySelector('#lgtt [data-act="goto-discover"]'); window.__sr = b && b.getBoundingClientRect().toJSON(); b && b.click(); });
  const kfEarly = await (async () => { for (let i = 0; i < 8; i++) { const r = await p.evaluate(() => { const f = document.querySelector('.bsp-search'); const a = f && f.getAnimations().find(x => x.effect.getKeyframes().some(k => k.clipPath)); if (!a) return null; const k = a.effect.getKeyframes(); return { first: k[0].clipPath, last: k[k.length - 1].clipPath, n: k.length, dur: a.effect.getTiming().duration, run: a.playState }; }); if (r) return r; } return null; })();
  await sleep(20); const a1 = await anims(p);
  check(T + 'opening Spotlight from the search button runs one spring clip-path morph on the field and blurs its icon and text in', a1 && a1.clip === 1 && a1.kids.every(n => n >= 1), JSON.stringify(a1));
  const kf = kfEarly;
  check(T + 'it starts as a small pill and ends fully open, within about 0.6 s', kf && /inset\(/.test(kf.first) && /^inset\(0px round 12px\)$/.test(kf.last) && kf.dur < 700, JSON.stringify(kf));
  await sleep(1100); const a2 = await anims(p);
  check(T + 'after it settles nothing keeps running and the field is in its normal place', a2 && a2.n === 0 && await p.evaluate(() => { const f = document.querySelector('.bsp-search'), r = f.getBoundingClientRect(); return r.width > 250 && getComputedStyle(f).clipPath === 'none'; }), JSON.stringify(a2));
  await p.evaluate(() => document.querySelector('[data-spot="back"]').click()); await sleep(500);
  await p.emulateMedia({ reducedMotion: 'reduce' });
  await p.evaluate(() => document.querySelector('#lgtt [data-act="goto-discover"]').click()); await sleep(100);
  const a3 = await anims(p); check(T + 'reduced motion: no morph at all', a3 && a3.n === 0, JSON.stringify(a3));
  await u.ctx.close();
  check(T + 'no script errors', errs.length === 0, errs.join(' | ')); summary(); process.exit(0);
})();
