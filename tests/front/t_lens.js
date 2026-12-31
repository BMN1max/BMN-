/* Board dock: tap slides the lens, press-and-hold swells it and it follows the finger, release selects, quick swipe does nothing special.
   Playwright Chromium EMULATION (touch through CDP). Feel, haptics and look on a real iPhone are UNVERIFIED. TEST ONLY.  DEVICE=iphone|android|desktop */
const { newUser, check, sleep, summary } = require('../lib.js');
const { seed, U } = require('./seed.js');
const DEV = process.env.DEVICE || 'iphone', T = DEV + ' ';
const touch = (cdp, type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] });
(async () => {
  await seed(); const errs = [];
  const u = await newUser(U.A, { settle: 3000, theme: 'dark', scheme: 'dark', device: DEV }), p = u.p; p.on('pageerror', e => errs.push(String(e).slice(0, 160)));
  const cdp = await u.ctx.newCDPSession(p);
  await p.evaluate(() => window.BMNBoard.open()); await sleep(2500);
  const geo = () => p.evaluate(() => { const nav = document.querySelector('#bdNav'), lens = nav.querySelector('.bd-lens'), lr = lens.getBoundingClientRect(), nr = nav.getBoundingClientRect(); const bs = [...nav.querySelectorAll('[data-nav]')].map(b => { const r = b.getBoundingClientRect(); return { n: b.dataset.nav, x: r.x + r.width / 2, y: r.y + r.height / 2, on: b.classList.contains('on'), k: getComputedStyle(b.querySelector('svg')).scale }; }); return { held: nav.classList.contains('is-held'), lens: [lr.x, lr.y, lr.width, lr.height], nav: [nr.x, nr.y, nr.width, nr.height], bs, on: (bs.find(b => b.on) || {}).n }; });
  const g0 = await geo(); const [A, B, C] = g0.bs; const act = g0.bs.find(b => b.on);
  check(T + 'B0: the Board dock is there with its lens', g0.bs.length === 5 && g0.lens[2] > 40, JSON.stringify(g0.lens));
  const other = g0.bs.find(b => !b.on && b.n === 'discover') || g0.bs[1];
  const dbl = await p.evaluate(() => [...document.querySelectorAll('#bdNav button.on, #bdTabs button.on')].map(b => { const cs = getComputedStyle(b); return { bg: cs.backgroundColor, bs: cs.boxShadow }; }));
  check(T + 'D0: ONE pill only - the selected button paints no pill of its own under the sliding lens', dbl.length > 0 && dbl.every(d => /rgba\(0, 0, 0, 0\)|transparent/.test(d.bg) && d.bs === 'none'), JSON.stringify(dbl));

  await touch(cdp, 'touchStart', other.x, other.y); await sleep(60); const mid = await geo(); await touch(cdp, 'touchEnd'); await sleep(1100);
  const g1 = await geo();
  check(T + 'T1: a quick tap does not swell the lens', !mid.held && !g1.held);
  check(T + 'T2: the tap went to that section and the lens slid under it', g1.on === other.n && Math.abs((g1.lens[0] + g1.lens[2] / 2) - other.x) < 8, JSON.stringify([g1.on, g1.lens, other.x]));

  const home = g1.bs.find(b => b.n === 'home'), disc = g1.bs.find(b => b.n === 'discover'), alerts = g1.bs.find(b => b.n === 'notifs');
  await touch(cdp, 'touchStart', disc.x, disc.y); await sleep(450); const held = await geo();
  check(T + 'H1: pressing and holding swells the lens beyond its resting size', held.held && held.lens[3] > g1.lens[3] * 1.1 && held.lens[2] > g1.lens[2] * 1.08, JSON.stringify([g1.lens, held.lens]));
  for (let i = 1; i <= 10; i++) { await touch(cdp, 'touchMove', disc.x + (alerts.x - disc.x) * i / 10, disc.y); await sleep(25); }
  await sleep(250); const fol = await geo();
  check(T + 'H2: sliding the finger moves the lens under it', Math.abs((fol.lens[0] + fol.lens[2] / 2) - alerts.x) < 14, JSON.stringify([fol.lens, alerts.x]));
  const mag = fol.bs.find(b => b.n === 'notifs').k, off = fol.bs.find(b => b.n === 'home').k;
  check(T + 'H3: the icon under the lens is magnified more than the others', parseFloat(mag) > 1.2 && (off === 'none' || parseFloat(off) < 1.05), JSON.stringify([mag, off]));
  await touch(cdp, 'touchEnd'); await sleep(1100); const rel = await geo();
  check(T + 'H4: releasing on Alerts opens it once, the lens shrinks back under it', rel.on === 'notifs' && !rel.held && Math.abs(rel.lens[3] - g1.lens[3]) < 4, JSON.stringify([rel.on, rel.held, rel.lens]));
  check(T + 'H5: the magnifying is cleared after release', rel.bs.every(b => b.k === 'none' || Math.abs(parseFloat(b.k) - 1) < 0.01 || b.on), JSON.stringify(rel.bs.map(b => b.k)));

  await touch(cdp, 'touchStart', alerts.x, alerts.y); await sleep(30);
  for (let i = 1; i <= 6; i++) { await touch(cdp, 'touchMove', alerts.x - i * 14, alerts.y); await sleep(15); }
  const sw = await geo(); await touch(cdp, 'touchEnd'); await sleep(900);
  check(T + 'Q1: a quick swipe over the dock does not swell the lens', !sw.held && !(await geo()).held);
  await p.screenshot({ path: '/home/claude/work/shots/board_dock_idle.png' }).catch(() => {});
  await touch(cdp, 'touchStart', home.x, home.y); await sleep(450);
  for (let i = 1; i <= 6; i++) { await touch(cdp, 'touchMove', home.x + 40 * i / 6, home.y); await sleep(25); }
  await sleep(300); await p.screenshot({ path: '/home/claude/work/shots/board_dock_held.png' }).catch(() => {});
  await touch(cdp, 'touchEnd'); await sleep(800);
  check(T + 'E1: no script errors', errs.length === 0, JSON.stringify(errs));
  await u.ctx.close(); summary(); process.exit(0);
})();
