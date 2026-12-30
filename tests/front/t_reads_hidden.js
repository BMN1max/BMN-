/* Reads stays completely hidden while its database tables do not exist. Chromium EMULATION. TEST ONLY. */
const { newUser, check, sleep, summary } = require('../lib.js');
const { seedMessages, U } = require('./msg_seed.js');
const T = (process.env.DEVICE || 'iphone') + ' ';
(async () => {
  await seedMessages({ long: 0 });
  const u = await newUser(U.A, { settle: 3500, theme: 'dark', scheme: 'dark', device: process.env.DEVICE === 'android' ? 'android' : undefined }), p = u.p;
  await p.evaluate(() => { const c = window.bmnSupabase, f = c.from.bind(c); c.from = t => /^reads_/.test(t) ? { select: () => ({ limit: () => Promise.resolve({ error: { code: '42P01', message: 'relation "public.reads_books" does not exist' } }) }) } : f(t); BMNReads._reset(); });
  const known = await p.evaluate(() => BMNReads.probe());
  check(T + 'RH1: with no tables, Reads reports "not available"', known === false);
  const opened = await p.evaluate(async () => { const r = await BMNReads.open(); return { r, on: !!(document.getElementById('rdView') && document.getElementById('rdView').classList.contains('on')) }; });
  check(T + 'RH2: and opening it does nothing visible', opened.r === false && opened.on === false, JSON.stringify(opened));
  await p.evaluate(() => document.querySelector('[data-act="open-settings"]').click()); await sleep(700);
  await p.evaluate(() => document.querySelector('#lgttSetBody [data-area="content"]').click()); await sleep(600);
  check(T + 'RH3: Settings shows no Reads row', await p.evaluate(() => !document.querySelector('#lgttSetBody [data-link="rd-open"]')));
  await u.ctx.close(); summary(); process.exit(0);
})();
