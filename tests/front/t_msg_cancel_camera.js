/* Messages: Create message -> Cancel must close the sheet only. It must never open the camera / Create Studio, and the inbox must come back as it was.
 * The explicit camera control (dock Create) must still open it. Real touch taps (Playwright + Chromium emulation, fixture backend). TEST ONLY.  DEVICE=iphone|android|desktop */
const { newUser, check, sleep, openInbox, summary } = require('../lib.js');
const { seed, U } = require('./seed.js');
const DEV = process.env.DEVICE || 'iphone';
const T = DEV + ' ';
const spy = p => p.evaluate(() => {
  window.__camCalls = []; ['bmnOpenCamera', 'bmnLiveCamera', 'bmnShowCreateComposer'].forEach(k => { const f = window[k]; if (typeof f === 'function' && !f.__spy) { const g = function () { window.__camCalls.push(k); return f.apply(this, arguments); }; g.__spy = 1; window[k] = g; } });
  if (window.bmnCV20 && typeof window.bmnCV20.open === 'function' && !window.bmnCV20.open.__spy) { const o = window.bmnCV20.open; window.bmnCV20.open = function () { window.__camCalls.push('bmnCV20.open'); return o.apply(this, arguments); }; window.bmnCV20.open.__spy = 1; }
});
const camState = p => p.evaluate(() => ({
  calls: (window.__camCalls || []).slice(),
  camOpen: !!document.querySelector('.lgtt-stage.bmn-cam-open'),
  video: [...document.querySelectorAll('video')].some(v => v.srcObject),
  studio: !!document.querySelector('#bmnStudio.open, .bmn-studio.open, #bmnCV20.open, .bmnCV20.open')
}));
const touchAt = async (p, sel) => { const r = await p.evaluate(s => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; }, sel); if (!r) throw new Error('no element ' + sel); try { await p.touchscreen.tap(r.x, r.y); } catch (e) { await p.mouse.click(r.x, r.y); } };   /* desktop profile has no touch screen: use the mouse */

(async () => {
  await seed();
  const u = await newUser(U.A, { settle: 3500, theme: 'dark', scheme: 'dark', device: DEV }); const p = u.p;
  await openInbox(u); await sleep(900); await spy(p);
  const inboxBefore = await p.evaluate(() => ({ open: document.querySelector('#bmnMsg').classList.contains('open'), rows: document.querySelectorAll('#bmnMsg .bm-sw').length }));
  for (let round = 1; round <= 3; round++) {
    await touchAt(p, '#bmNew'); await p.waitForSelector('#bmnMsg .bm-sheetbox', { timeout: 4000 }); await sleep(500);
    await touchAt(p, '#bmnMsg .bm-sheetbox [data-cancel]'); await sleep(900);
    const st = await camState(p);
    const sheetGone = await p.evaluate(() => { const sh = document.getElementById('bmSheet'); return !sh || sh.hidden; });
    check(T + 'F' + round + 'a: Create message -> Cancel closes the sheet', sheetGone);
    check(T + 'F' + round + 'b: Cancel does not open the camera or the Create Studio', !st.camOpen && !st.video && !st.studio && st.calls.length === 0, JSON.stringify(st));
    const back = await p.evaluate(() => ({ open: document.querySelector('#bmnMsg').classList.contains('open'), rows: document.querySelectorAll('#bmnMsg .bm-sw').length }));
    check(T + 'F' + round + 'c: the inbox is still open with the same conversations (previous screen restored)', back.open === inboxBefore.open && back.rows === inboxBefore.rows, JSON.stringify([inboxBefore, back]));
  }
  /* same through the scrim (tap outside) and through Escape-less quick double taps */
  await touchAt(p, '#bmNew'); await p.waitForSelector('#bmnMsg .bm-sheetbox', { timeout: 4000 }); await sleep(500);
  const cb = await p.evaluate(() => { const e = document.querySelector('#bmnMsg .bm-sheetbox [data-cancel]').getBoundingClientRect(); return { x: e.left + e.width / 2, y: e.top + e.height / 2 }; });
  for (let i = 0; i < 2; i++) { try { await p.touchscreen.tap(cb.x, cb.y); } catch (e) { await p.mouse.click(cb.x, cb.y); } } await sleep(900);
  let st = await camState(p);
  check(T + 'F4: two quick taps on Cancel still never open the camera', !st.camOpen && !st.video && !st.studio && st.calls.length === 0, JSON.stringify(st));
  /* a mouse click path (desktop browsers) */
  await p.evaluate(() => document.querySelector('#bmNew').click()); await sleep(600);
  await p.evaluate(() => document.querySelector('#bmnMsg .bm-sheetbox [data-cancel]').click()); await sleep(700);
  st = await camState(p);
  check(T + 'F5: a plain click on Cancel never opens the camera either', !st.camOpen && !st.studio && st.calls.length === 0, JSON.stringify(st));
  /* the explicit camera control must still work */
  await p.evaluate(() => document.querySelector('#bmnMsg [data-act="close"], #bmnMsg .bm-back, #bmnMsg [aria-label="Close"]') && document.querySelector('#bmnMsg [data-act="close"], #bmnMsg .bm-back, #bmnMsg [aria-label="Close"]').click()); await sleep(700);
  await spy(p);
  await p.evaluate(() => document.querySelector('#lgttDock [data-dock="create"]').click()); await sleep(1500);
  st = await camState(p);
  check(T + 'F6: the real Create / camera control still opens the camera or studio', st.calls.length > 0 || st.camOpen || st.studio, JSON.stringify(st));
  await u.ctx.close();
  const r = summary(); console.log('RESULT', JSON.stringify(r)); process.exit(r.fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
