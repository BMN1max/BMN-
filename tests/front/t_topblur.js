/* Top progressive blur: shows on every page on the iPhone glass tier, hidden on the video feed, never on the flat Android tier. Chromium EMULATION: how Safari renders the blur on a real iPhone is UNVERIFIED. TEST ONLY. */
const { newUser, check, sleep, summary } = require('../lib.js'); const { seedMessages, U } = require('./msg_seed.js');
const DEV = process.env.DEVICE || 'iphone', T = DEV + ' ';
(async () => {
  await seedMessages({ long: 5 });
  const u = await newUser(U.A, { settle: 3800, theme: 'dark', scheme: 'dark', device: DEV === 'iphone' ? undefined : DEV }), p = u.p;
  const errs = []; p.on('pageerror', e => errs.push(String(e).slice(0, 160)));
  const tb = async () => { await sleep(1000); return p.evaluate(() => { const e = document.getElementById('bmnTopBlur'); if (!e) return { on: false, made: false }; const c = getComputedStyle(e), b = e.getBoundingClientRect(); return { made: true, cls: e.className, w: BMNTopBlur.wanted(), disp: c.display, on: c.display !== 'none', h: Math.round(b.height), bf: getComputedStyle(e.querySelector('i')).backdropFilter || getComputedStyle(e.querySelector('i')).webkitBackdropFilter, pe: c.pointerEvents }; }); };
  const back = async () => { await p.evaluate(() => history.back()); await sleep(900); };
  const sh = async n => { try { await p.screenshot({ path: '/tmp/tb_' + DEV + '_' + n + '.png' }); } catch (_) {} };
  if (DEV !== 'iphone') {
    await p.evaluate(() => LGTT.setView('profile')); const a = await tb();
    check(T + 'T0: the flat Android tier never gets the blur strip', !a.on, JSON.stringify(a));
    check(T + 'T0b: no page errors', errs.length === 0, errs.join('|')); await u.ctx.close(); summary(); process.exit(0);
  }
  const f = await tb(); check(T + 'T1: not on the video feed', !f.on, JSON.stringify(f));
  await p.evaluate(() => LGTT.setView('profile')); const pr = await tb(); await sh('profile');
  check(T + 'T2: Profile shows the blur strip, touch-through, real backdrop blur', pr.on && pr.pe === 'none' && /blur/.test(pr.bf || ''), JSON.stringify(pr));
  await p.evaluate(() => LGTT.setView('discover')); check(T + 'T3: Friends shows it', (await tb()).on);
  await p.evaluate(() => LGTT.setView('feed')); check(T + 'T4: back on the feed it hides again', !(await tb()).on);
  await p.evaluate(() => document.querySelector('#lgttDock [data-dock="inbox"]').click()); await sleep(1300);
  check(T + 'T5: Messages list shows it', (await tb()).on); await sh('inbox');
  await p.evaluate(() => document.querySelector('#bmnMsg .bm-row[data-peer]').click()); await sleep(1300);
  check(T + 'T6: an open chat shows it', (await tb()).on); await sh('chat');
  await back(); await back();
  await p.evaluate(() => LGTT.openSettings()); await sleep(900);
  check(T + 'T7: Settings shows it', (await tb()).on); await back();
  await p.evaluate(() => window.BMNBoard.open()); await sleep(1500);
  check(T + 'T8: Board shows it', (await tb()).on); await sh('board');
  await p.evaluate(() => { BMNBoard.close && BMNBoard.close(); });
  await sleep(900); await p.evaluate(() => window.BMNReads && BMNReads.open()); await sleep(1300);
  check(T + 'T9: Reads shows it', (await tb()).on);
  await p.evaluate(() => BMNReads.close && BMNReads.close()); await sleep(900);
  check(T + 'T10: closing everything hides it on the feed', !(await tb()).on);
  check(T + 'T11: no page errors', errs.length === 0, errs.join('|'));
  await u.ctx.close(); summary(); process.exit(0);
})();
