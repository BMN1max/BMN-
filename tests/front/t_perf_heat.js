/* Heat / lag guards: fewer loaded videos, long-session cool-down (session only), Settings toggle drives the governor, idle wake-ups stay low.
 * Chromium emulation only (it cannot measure GPU heat: that needs a real phone). TEST ONLY. DEVICE=iphone|android|desktop */
const { newUser, check, sleep, summary, U } = require('../lib.js');
const { seed } = require('./seed.js');
const DEV = process.env.DEVICE || 'iphone', T = DEV + ' ';
const INIT = `(function(){var n=0,os=window.setTimeout,oi=window.setInterval;window.__wake=function(){var v=n;n=0;return v};window.setTimeout=function(f,d){if(d!==undefined&&d<=200)n++;return os.apply(this,arguments)};})();`;
(async () => {
  await seed();
  const u = await newUser(U.A, { settle: 3500, theme: 'dark', scheme: 'dark', device: DEV, init: INIT }); const p = u.p;
  const loaded = await p.evaluate(() => [...document.querySelectorAll('#lgttTrack video')].filter(v => v.getAttribute('src')).length);
  check(T + 'H1: at most 3 feed videos hold a source at once (previous, current, next)', loaded <= 3, 'loaded=' + loaded);
  await p.evaluate(() => window.__wake()); await sleep(5000); const w = await p.evaluate(() => window.__wake());
  check(T + 'H2: idle wake-ups from short timers stay low (<= 25 in 5 s)', w <= 25, 'wakeups=' + w);
  const before = await p.evaluate(() => ({ lv: BMN_PERF.level(), m: BMN_PERF.mode(), cooled: BMN_PERF.cooled() }));
  await p.evaluate(() => BMN_PERF._fastForward(600)); await sleep(200);
  const after = await p.evaluate(() => ({ lv: BMN_PERF.level(), cls: document.documentElement.classList.contains('bmn-fx-1'), saved: localStorage.getItem('bmn-perf-level'), cooled: BMN_PERF.cooled(), skip: BMN_PERF.skipHeavy() }));
  check(T + 'H3: after 10 minutes visible time the decorative effects switch off for this session', after.lv >= 1 && after.cls && after.skip && after.cooled, JSON.stringify({ before, after }));
  check(T + 'H4: that cool-down is not remembered for the next launch', after.saved === null || !/long-session/.test(after.saved || ''), String(after.saved));
  // Settings: "Cool & light mode" drives the governor (it used to change blur only)
  await p.evaluate(() => LGTT.openSettings()); await sleep(900);
  await p.evaluate(() => { const t = document.querySelector('#lgttSetTabs [data-stab="appearance"]'); t && t.click(); }); await sleep(500);
  const row = async () => p.evaluate(() => { const b = document.querySelector('#lgttSetBody [data-set="dataSaver"]'); if (!b) return null; b.click(); return true; });
  check(T + 'H5: the setting is listed as "Cool & light mode"', await p.evaluate(() => { const b = document.getElementById('lgttSetBody'); return /Cool & light mode/.test(b.textContent) && /Fewer effects/.test(b.textContent); }));
  const okOn = await row(); await sleep(500); const on = await p.evaluate(() => ({ m: BMN_PERF.mode(), lv: BMN_PERF.level(), fx2: document.documentElement.classList.contains('bmn-fx-2') }));
  check(T + 'H6: switching it on puts the governor in saver mode (lighter blur, no decorative effects)', okOn && on.m === 'saver' && on.lv === 2 && on.fx2, JSON.stringify(on));
  const okOff = await row(); await sleep(500); const off = await p.evaluate(() => ({ m: BMN_PERF.mode() }));
  check(T + 'H7: switching it off returns to automatic mode', okOff && off.m === 'auto', JSON.stringify(off));
  check(T + 'H8: no page errors', u.errs.length === 0, JSON.stringify(u.errs.slice(0, 3)));
  console.log(JSON.stringify(summary())); process.exit(0);
})().catch(e => { console.error('CRASH', e); process.exit(1); });
