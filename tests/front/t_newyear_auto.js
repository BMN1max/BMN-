/* The celebration appears BY ITSELF once on 31 Dec - 2 Jan after the app is up, and not a second time. Skips (passes trivially) outside those dates. TEST ONLY. */
const { newUser, check, sleep, summary } = require('../lib.js'); const { seedMessages, U } = require('./msg_seed.js');
const DEV = process.env.DEVICE || 'iphone', T = DEV + ' ';
(async () => {
  await seedMessages({ long: 3 });
  const now = new Date(), inWin = (now.getMonth() === 11 && now.getDate() === 31) || (now.getMonth() === 0 && now.getDate() <= 2);
  const u = await newUser(U.A, { settle: 9000, theme: 'dark', scheme: 'dark', newyear: true, device: DEV === 'iphone' ? undefined : DEV }), p = u.p;
  const on = () => p.evaluate(() => { const v = document.getElementById('bmnNY'); return !!v && getComputedStyle(v).display !== 'none'; });
  const a = await on();
  check(T + 'A1: ' + (inWin ? 'it opens by itself on New Year\'s Eve/Day' : 'outside 31 Dec-2 Jan it does not open'), a === inWin, String(a));
  if (inWin) {
    await p.evaluate(() => BMNNewYear.close()); await p.reload({ waitUntil: 'load' }); await sleep(9000);
    check(T + 'A2: after closing it, it does not come back on the next visit', !(await on()));
  }
  await u.ctx.close(); summary(); process.exit(0);
})();
