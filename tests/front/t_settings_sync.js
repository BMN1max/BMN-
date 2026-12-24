/* Privacy choices are saved to the account (public.user_settings) and restored on a fresh load; nothing says "This device only". Chromium emulation + fixture backend. */
const { newUser, check, sleep, summary } = require('../lib.js');
const { seed, U } = require('./seed.js');
const DEV = process.env.DEVICE || 'iphone', T = DEV + ' ';
(async () => {
  await seed(); const errs = [];
  const u = await newUser(U.A, { settle: 3200, theme: 'dark', scheme: 'dark', device: DEV === 'iphone' ? undefined : DEV }), p = u.p; p.on('pageerror', e => errs.push(String(e.stack||e).slice(0, 400)));
  const openPrivacy = async () => { await p.evaluate(() => window.LGTT.openSettings()); await sleep(1500); await p.evaluate(() => { const r = [...document.querySelectorAll('#lgttSettings *')].find(x => x.children.length < 4 && /^Privacy/i.test(x.textContent.trim())); (r.closest('button,[role=button],.lgtt-set-row,a') || r).click(); }); await sleep(1200); };
  await openPrivacy();
  const txt = await p.evaluate(() => document.getElementById('lgttSetBody').textContent);
  check(T + 'S1: no row says "This device only" any more', !/This device only/.test(txt) && !/Not available yet/.test(txt.replace(/Two-step[\s\S]*/, '')), txt.slice(0, 160));
  await p.evaluate(() => document.querySelector('#lgttSetBody [data-set="private"]').click()); await sleep(900);
  await p.evaluate(() => document.querySelector('#lgttSetBody [data-opt="whoComment"] [data-v="friends"]').click()); await sleep(900);
  await p.evaluate(() => document.querySelector('#lgttSetBody [data-opt="whoMessage"] [data-v="none"]').click()); await sleep(1500);
  const row = await p.evaluate(async () => { const r = await window.bmnSupabase.from('user_settings').select('*').eq('user_id', window.bmnSession.user.id).maybeSingle(); return r.data || r.error; });
  check(T + 'S2: private account is saved on the server', row && row.private_account === true, JSON.stringify(row).slice(0, 200));
  check(T + 'S3: who can comment = followers (friends) on the server', row && row.allow_comments === 'followers');
  check(T + 'S4: who can message = nobody on the server (the value the database enforces)', row && row.who_can_message === 'nobody');
  // a different device: wipe the local copy, reload, the screen must come back from the server
  await p.evaluate(() => { Object.keys(localStorage).filter(k => /lgtt|settings/i.test(k) && !/theme/.test(k)).forEach(k => localStorage.removeItem(k)); });
  await p.reload(); await sleep(5200);
  await openPrivacy();
  const ui = await p.evaluate(() => ({ priv: document.querySelector('#lgttSetBody [data-set="private"]').getAttribute('aria-checked'), com: (document.querySelector('#lgttSetBody [data-opt="whoComment"] .on') || {}).dataset && document.querySelector('#lgttSetBody [data-opt="whoComment"] .on').dataset.v, msg: document.querySelector('#lgttSetBody [data-opt="whoMessage"] .on').dataset.v }));
  check(T + 'S5: a fresh device shows the saved choices', ui.priv === 'true' && ui.com === 'friends' && ui.msg === 'none', JSON.stringify(ui));
  // Shop & links rows exist in Account
  await p.evaluate(() => { const b = document.querySelector('#lgttSettings [data-back],#lgttSettings .lgtt-back,#lgttSettings .lgtt-over-h button'); b && b.click(); }); await sleep(900);
  const acc = await p.evaluate(() => { const r = [...document.querySelectorAll('#lgttSettings *')].find(x => x.children.length < 4 && /^Account/i.test(x.textContent.trim())); if (!r) return 'no-account-row'; (r.closest('button,[role=button],.lgtt-set-row,a') || r).click(); return 'ok'; }); await sleep(1100);
  const shop = await p.evaluate(() => ({ sw: !!document.querySelector('#lgttSetBody [data-set="shopOnProfile"]'), links: !!document.querySelector('#lgttSetBody [data-link="proflinks"]'), my: !!document.querySelector('#lgttSetBody [data-link="myshop"]') }));
  check(T + 'S6: Account has "Show Shop on my profile", "Open my Shop" and "Profile links"', acc === 'ok' && shop.sw && shop.links && shop.my, acc + JSON.stringify(shop));
  check(T + 'S7: no page errors', errs.length === 0, errs.join(' | '));
  await u.ctx.close(); summary(); process.exit(0);
})();
