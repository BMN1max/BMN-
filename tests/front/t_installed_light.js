/* The installed (standalone) app opens in light mode when no theme was chosen; a browser tab still follows the system; a chosen theme always wins. Chromium emulation. */
const { newUser, check, sleep, summary } = require('../lib.js');
const { seed, U } = require('./seed.js');
const T = (process.env.DEVICE || 'iphone') + ' ';
(async () => {
  await seed();
  const run = async (init, scheme) => { const u = await newUser(U.A, { settle: 2500, scheme, init }); const r = await u.p.evaluate(() => ({ light: document.body.classList.contains('light'), mode: localStorage.getItem('bmn-theme-mode') })); await u.ctx.close(); return r; };
  const standalone = "Object.defineProperty(navigator,'standalone',{value:true,configurable:true});try{localStorage.removeItem('bmn-theme-mode')}catch(e){}";
  const a = await run(standalone + "", 'dark');
  check(T + 'L1: installed app + system dark + nothing chosen -> opens light', a.light === true && a.mode === 'light', JSON.stringify(a));
  const b = await run("try{localStorage.removeItem('bmn-theme-mode')}catch(e){}", 'dark');
  check(T + 'L2: normal browser tab + system dark -> still follows the system (dark)', b.light === false, JSON.stringify(b));
  const c = await run(standalone.replace("try{localStorage.removeItem('bmn-theme-mode')}catch(e){}", "try{localStorage.setItem('bmn-theme-mode','dark')}catch(e){}"), 'light');
  check(T + 'L3: installed app where the member chose dark -> stays dark', c.light === false && c.mode === 'dark', JSON.stringify(c));
  summary(); process.exit(0);
})();
