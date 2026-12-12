/* Back button and Escape for the full-screen layers on top of Community: Create sheet, Messages (list and open chat), Board, AI Companion.
   Real pointer taps + history.back(). Run: node t11_nav_back.js */
const L = require('./lib.js'); const { check } = L;
const st = (p) => p.evaluate(() => { const vis = (s) => { const e = document.querySelector(s); if (!e) return false; const r = e.getBoundingClientRect(), cs = getComputedStyle(e); return r.width > 0 && r.height > 0 && cs.display !== 'none' && cs.visibility !== 'hidden'; };
  const stg = document.getElementById('lgttStage'); return { lgtt: !!document.querySelector('#lgtt.open, #lgtt[data-open="1"], #lgttStage') && vis('#lgttStage'), view: stg && stg.dataset.view, inbox: vis('#bmnMsg'), board: vis('#bmnBoard'), create: vis('#bmnCV20') || vis('#bmnStudio') || vis('#bmnCam'), companion: vis('#bmnCompanion'), msgView: (document.getElementById('bmnMsg') || { dataset: {} }).dataset.view }; });
const dockTap = async (p, d) => { const pt = await p.evaluate((d) => { const b = document.querySelector('#lgttDock [data-dock="' + d + '"]'); const r = b.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }, d); await p.mouse.click(pt.x, pt.y); await p.waitForTimeout(1100); };
const back = async (p) => { await p.evaluate(() => history.back()); await p.waitForTimeout(1200); };
(async () => {
  const fresh = async () => { const u = await L.newUser(L.U.A, { settle: 3000 }); await u.p.route(/\/api\/companion/, r => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ enabled: false, configured: false, limits: {} }) })); return u; };
  { const u = await fresh(), p = u.p; await dockTap(p, 'create'); let s = await st(p);
    check('create: opens', s.create); await back(p); s = await st(p);
    check('create: browser Back closes the sheet and stays in Community', !s.create && s.lgtt, JSON.stringify(s));
    await dockTap(p, 'create'); await p.keyboard.press('Escape'); await p.waitForTimeout(500); s = await st(p);
    check('create: Escape closes the sheet and stays in Community', !s.create && s.lgtt, JSON.stringify(s)); await u.ctx.close(); }
  { const u = await fresh(), p = u.p; await p.click('[aria-label="Open BMN Board"]'); await p.waitForTimeout(1100); let s = await st(p);
    check('board: opens', s.board); await back(p); s = await st(p);
    check('board: browser Back closes it and stays in Community', !s.board && s.lgtt, JSON.stringify(s)); await u.ctx.close(); }
  { const u = await fresh(), p = u.p; await dockTap(p, 'inbox'); let s = await st(p);
    check('inbox: opens', s.inbox); await back(p); s = await st(p);
    check('inbox: browser Back closes it and stays in Community', !s.inbox && s.lgtt, JSON.stringify(s)); await u.ctx.close(); }
  { const u = await fresh(), p = u.p; await dockTap(p, 'inbox'); await p.click('.bc-entry'); await p.waitForSelector('#bmnCompanion.open'); await p.waitForTimeout(500);
    await p.click('#bmnCompanion .bc-circle[aria-label="Companion settings"]'); await p.waitForTimeout(200);
    await back(p); let s = await st(p);
    check('companion: Back from Settings returns to the chat view (Companion and Messages stay open)', s.companion && s.inbox && (await p.evaluate(() => document.getElementById('bmnCompanion').dataset.view)) === 'chat', JSON.stringify(s));
    await back(p); s = await st(p);
    check('companion: next Back closes the Companion and shows Messages again', !s.companion && s.inbox && s.lgtt, JSON.stringify(s));
    await back(p); s = await st(p);
    check('companion: next Back closes Messages, still in Community', !s.inbox && s.lgtt, JSON.stringify(s));
    check('companion: no page errors', u.errs.length === 0, u.errs.slice(0, 2).join(' || ')); await u.ctx.close(); }
  console.log(JSON.stringify(L.summary())); await L.close();
})().catch(e => { console.error('SUITE ERROR', e); process.exit(1); });
