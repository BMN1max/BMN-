/* Guide tips on profiles: "Your profile" appears only on your own profile; "Someone else's profile" only on another person's. Playwright Chromium, fixture backend. TEST ONLY. */
const { newUser, check, sleep, summary } = require('../lib.js');
const { seed, U } = require('./seed.js');
const DEV = process.env.DEVICE || 'iphone', T = DEV + ' ';
const IDS = ['board','settings','studio','camera','thread','share','comments','friends','inbox','spotlight','set-account','set-privacy','set-filters','set-notif','set-appearance','set-content','set-data','set-app'];
const INIT = 'try{var t={};' + JSON.stringify(IDS) + '.forEach(function(i){t[i]=1});localStorage.setItem("bmn-tour-v1",JSON.stringify({welcome:1,tips:t}))}catch(e){}';
const tip = p => p.evaluate(() => { const r = document.getElementById('bmnTour'); return r ? r.textContent.replace(/\s+/g, ' ') : ''; });
(async () => {
  await seed();
  let u = await newUser(U.A, { settle: 2500, theme: 'dark', scheme: 'dark', device: DEV, init: INIT }), p = u.p; const errs = []; p.on('pageerror', e => errs.push(String(e).slice(0, 160)));
  await p.evaluate(b => window.LGTT.openProfile(b), U.B); await sleep(4500);
  let t = await tip(p);
  check(T + "another person's profile shows the 'Someone else's profile' tip", /Someone else/.test(t) && /Follow/.test(t), t.slice(0, 120));
  check(T + "...and NOT the 'Your profile' tip", !/Edit your photo, cover and bio/.test(t));
  await u.ctx.close();
  u = await newUser(U.A, { settle: 2500, theme: 'dark', scheme: 'dark', device: DEV, init: INIT }); p = u.p; p.on('pageerror', e => errs.push(String(e).slice(0, 160)));
  await p.evaluate(() => window.LGTT.openProfile('bmn')); await sleep(4500); t = await tip(p);
  check(T + "your own profile shows the 'Your profile' tip", /Your profile/.test(t) && !/Someone else/.test(t), t.slice(0, 120));
  await u.ctx.close();
  check(T + 'no script errors', errs.length === 0, errs.join(' | ')); summary(); process.exit(0);
})();
