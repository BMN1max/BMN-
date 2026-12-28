/* Tap slides, HOLD expands: the Board section tabs (bmn-lens.js) and the feed's top Following / For You switch (engine). Chromium EMULATION with CDP touch, NOT a real iPhone. TEST ONLY. */
const { newUser, check, sleep, summary } = require('../lib.js');
const { seedMessages, U } = require('./msg_seed.js');
const T = 'iphone ';
const touch = (cdp, type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] });
(async () => {
  await seedMessages({ long: 0 });
  const u = await newUser(U.A, { settle: 3500, theme: 'dark', scheme: 'dark' }); const p = u.p; const cdp = await u.ctx.newCDPSession(p);
  /* ---- feed top switch (engine) ---- */
  const ctr = sel => p.evaluate(s => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, sel);
  const lifted = () => p.evaluate(() => { const t = document.querySelector('#lgttTabs'); if (!t) return null; const hit = t.matches('[data-lifted]') || !!t.querySelector('[data-lifted]') || !!t.closest('[data-lifted]') || !!document.querySelector('.lg-track[data-lifted]'); return hit; });
  console.log('INFO tabs html', await p.evaluate(() => document.querySelector('#lgttTabs').outerHTML.slice(0, 260)));
  let f = await ctr('#lgttTabs [data-tab="following"]');
  await touch(cdp, 'touchStart', f.x, f.y); await sleep(70); const quick = await lifted(); await touch(cdp, 'touchEnd'); await sleep(900);
  const afterTap = await p.evaluate(() => document.querySelector('#lgttTabs [data-tab="following"]').getAttribute('aria-selected'));
  check(T + 'feed switch: a quick tap does NOT lift/expand the glass', quick === false, String(quick));
  check(T + 'feed switch: a tap moves the pill to Following', afterTap === 'true', afterTap);
  { const names = await p.evaluate(() => [...document.querySelectorAll('#lgttTabs [data-tab]')].map(b => b.dataset.tab).join(','));
    check(T + 'top dock has the real destinations Following and For You (no placeholder tabs)', names === 'following,fyp', names); }
  f = await ctr('#lgttTabs [data-tab="fyp"]');
  await touch(cdp, 'touchStart', f.x, f.y); await sleep(420); for (let k = 1; k <= 5; k++) { await touch(cdp, 'touchMove', f.x - k * 6, f.y); await sleep(40); } const held = await lifted(); await touch(cdp, 'touchEnd'); await sleep(700);
  check(T + 'feed switch: press, hold and drag DOES lift/expand the glass', held === true, String(held));
  /* ---- bottom floating dock ---- */
  { const dockState = () => p.evaluate(() => { const d = document.querySelector('#lgttDock'); const on = d.querySelector('.lgtt-dk.on'); return { lifted: (() => { const tr = d.matches('.lg-track') ? d : d.querySelector('.lg-track'); return !!(tr && tr.hasAttribute('data-lifted')); })()   /* the first track is the real one; the second is the engine's inner mirror copy */, on: on ? on.dataset.dock : null, view: document.querySelector('#lgttStage').dataset.view }; });
    let h = await ctr('#lgttDock [data-dock="feed"]'); let t = await ctr('#lgttDock [data-dock="inbox"]');
    await touch(cdp, 'touchStart', h.x, h.y); await sleep(60); const q = await dockState(); await touch(cdp, 'touchEnd'); await sleep(500);
    check(T + 'bottom dock: a quick tap on Home does not expand the glass', q.lifted === false, JSON.stringify(q));
    h = await ctr('#lgttDock [data-dock="feed"]'); t = await ctr('#lgttDock [data-dock="inbox"]');
    await touch(cdp, 'touchStart', h.x, h.y); await sleep(480); const steps = 10; for (let k = 1; k <= steps; k++) { await touch(cdp, 'touchMove', h.x + (t.x - h.x) * k / steps, h.y); await sleep(40); }
    const hd = await dockState(); await touch(cdp, 'touchEnd'); await sleep(900); const rel = await dockState();
    check(T + 'bottom dock: press and hold, then drag, expands the glass and moves with the finger', hd.lifted === true, JSON.stringify(hd));
        check(T + 'bottom dock: releasing on Inbox opens Inbox', rel.on === 'inbox', JSON.stringify(rel));
    await p.evaluate(() => document.querySelector('#lgttDock [data-dock="feed"]').click()); let back = null; for (let k = 0; k < 12; k++) { await sleep(300); back = await dockState(); if (!back.lifted) break; }
    check(T + 'bottom dock: back on Home the glass has settled flat again', back.on === 'feed' && !back.lifted, JSON.stringify(back));
    await p.evaluate(() => document.querySelector('#lgttDock [data-dock="feed"]').click()); await sleep(900); }
  /* ---- Board tabs (lens) ---- */
  await p.evaluate(() => window.BMNBoard.open()); await sleep(2500);
  const st = () => p.evaluate(() => { const t = document.querySelector('#bmnBoard .bd-tabs'); return { held: t.classList.contains('is-held'), drag: t.classList.contains('is-drag'), i: t.style.getPropertyValue('--i'), dx: t.style.getPropertyValue('--dx'), on: (t.querySelector('button.on') || {}).textContent, lens: !!t.querySelector('.bd-lens'), lw: t.querySelector('.bd-lens') ? Math.round(t.querySelector('.bd-lens').getBoundingClientRect().width) : 0 }; });
  let s0 = await st(); check(T + 'Board tabs have a lens, centred on For You', s0.lens && s0.lw > 40 && s0.on === 'For You', JSON.stringify(s0));
  let q = await ctr('#bmnBoard .bd-tabs [data-mode="following"]');
  await touch(cdp, 'touchStart', q.x, q.y); await sleep(60); const s1 = await st(); await touch(cdp, 'touchEnd'); await sleep(900); const s2 = await st();
  check(T + 'Board tabs: a quick tap does not expand', !s1.held, JSON.stringify(s1));
  check(T + 'Board tabs: a tap slides the lens to Following', s2.on === 'Following' && s2.i === '1', JSON.stringify(s2));
  q = await ctr('#bmnBoard .bd-tabs [data-mode="following"]'); const l = await ctr('#bmnBoard .bd-tabs [data-mode="latest"]');
  await touch(cdp, 'touchStart', q.x, q.y); await sleep(380); const s3 = await st();
  for (let k = 1; k <= 6; k++) { await touch(cdp, 'touchMove', q.x + (l.x - q.x) * k / 6, q.y); await sleep(40); }
  const s4 = await st(); await touch(cdp, 'touchEnd'); await sleep(900); const s5 = await st();
  check(T + 'Board tabs: press and hold expands the lens', s3.held, JSON.stringify(s3));
  check(T + 'Board tabs: dragging while held moves the lens with the finger', s4.drag && s4.dx !== '' && s4.dx !== '0px', JSON.stringify(s4));
  check(T + 'Board tabs: releasing on Latest goes to Latest', s5.on === 'Latest' && !s5.held, JSON.stringify(s5));
  await p.screenshot({ path: '/tmp/shots/dock_motion_board.png' });
  await u.ctx.close(); summary(); process.exit(0);
})();
