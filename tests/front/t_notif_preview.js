/* Message notifications: wording + always-visible preview in the in-app banner, and the member's "Show message previews" switch.
 * Chromium EMULATION with fixture data. Real lock-screen push (wording and preview) is covered by the server tests
 * (notifications/server/test/push.test.js) and can only be seen on a real phone. */
const { newUser, check, sleep, summary } = require('../lib.js');
const { seedMessages, U } = require('./msg_seed.js');
const DEV = process.env.DEVICE || 'iphone', T = DEV + ' ';
const row = id => ({ id, type: 'message', actor_id: U.B, user_id: U.A, post_id: null, read: false, created_at: new Date().toISOString(), data: {}, message: null });
const bn = p => p.evaluate(() => { const b = document.querySelector('.bmnn-banner'); return b ? { t: b.querySelector('.bmnn-b-txt').textContent, pv: (b.querySelector('.bmnn-b-pv') || {}).textContent || '' } : null; });
(async () => {
  await seedMessages({ long: 0 }); const errs = [];
  const u = await newUser(U.A, { settle: 3000, theme: 'dark', scheme: 'dark', device: DEV === 'iphone' ? undefined : DEV }), p = u.p; p.on('pageerror', e => errs.push(String(e).slice(0, 200)));
  await p.evaluate(r => BMNNotify._banner(r), row('m1')); await sleep(1200);
  let b = await bn(p);
  check(T + 'N1: banner says "<name> sent you a message" (not "private message", not "sends")', !!b && /sent you a message/.test(b.t) && !/private|sends/.test(b.t), JSON.stringify(b));
  check(T + 'N2: and always shows the preview of what they wrote', !!b && b.pv === 'Let me know', JSON.stringify(b));
  await p.evaluate(() => { const x = document.querySelector('.bmnn-banner'); x && x.remove(); BMNNotify._state.banner = null; });
  check(T + 'N3: a like banner has no preview line', await p.evaluate(r => { BMNNotify._banner(Object.assign({}, r, { type: 'like', id: 'l1' })); return !document.querySelector('.bmnn-b-pv'); }, row('x')));
  await sleep(300); await p.evaluate(() => { const x = document.querySelector('.bmnn-banner'); x && x.remove(); BMNNotify._state.banner = null; BMNNotify._state.prefs = { previews: false }; });
  await p.evaluate(r => BMNNotify._banner(r), row('m2')); await sleep(1000); b = await bn(p);
  check(T + 'N4: with "Show message previews" off the banner names the sender but not the words', !!b && /sent you a message/.test(b.t) && b.pv === '', JSON.stringify(b));
  await p.evaluate(() => { BMNNotify._state.prefs = null; });
  await p.evaluate(() => window.LGTT.openSettings()); await sleep(800);
  await p.evaluate(() => { const r = [...document.querySelectorAll('#lgttSettings *')].find(x => x.children.length < 4 && /^(Notifications|Alerts)/i.test(x.textContent.trim())); (r.closest('button,[role=button],.lgtt-set-row,a') || r).click(); }); await sleep(1200);
  const has = await p.evaluate(() => /Show message previews/.test(document.getElementById('lgttSettings').innerText));
  check(T + 'N5: Settings > Alerts has the "Show message previews" switch', has);
  check(T + 'N6: no page errors', errs.length === 0, errs.join(' | '));
  await u.ctx.close(); summary(); process.exit(0);
})();
