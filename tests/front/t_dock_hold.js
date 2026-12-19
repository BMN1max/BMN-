// Bottom dock: the glass lens only grows, moves and vibrates after PRESS-AND-HOLD, then drag. A quick swipe or a scroll that
// starts on the dock does nothing special; a tap on ANOTHER tab swells the lens only while it travels there (no haptic). Playwright Chromium EMULATION (touch via CDP, iPhone profile). NOT a real iPhone:
// the felt haptic and the look of the lens still need a real phone. Haptics are counted by watching the call that triggers them.
const { newUser, check, sleep, summary, close, U } = require('../lib.js');
const INIT = `window.__hap=0;(function(){var c=HTMLLabelElement.prototype.click;HTMLLabelElement.prototype.click=function(){try{if(this.querySelector('input[switch]'))window.__hap++}catch(e){}return c.apply(this,arguments)};
 if(navigator.vibrate){var v=navigator.vibrate.bind(navigator);navigator.vibrate=function(){window.__hap++;return v.apply(null,arguments)}}})();`;
const touch = (cdp, type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] });
(async () => {
  const u = await newUser(U.A, { settle: 3500, init: INIT }); const p = u.p;
  const cdp = await u.ctx.newCDPSession(p);
  await p.mouse.click(195, 300).catch(() => {}); await sleep(800); await p.evaluate(() => { window.__hap = 0; });   // the page's own tap on the video is not the dock
  const tabs = () => p.evaluate(() => [...document.querySelectorAll('#lgttDock .lg-track__item')].map(b => { const r = b.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }));
  const probe = () => p.evaluate(() => { const t = document.querySelector('#lgttDock .lg-track'); const l = document.querySelector('#lgttDock .lg-track__lens'); const d = document.getElementById('lgttDock'); const r = d.getBoundingClientRect(); const on = [...document.querySelectorAll('#lgttDock .lg-track__item')].findIndex(b => b.getAttribute('aria-selected') === 'true'); return { lifted: t.hasAttribute('data-lifted'), lift: parseFloat(t.style.getPropertyValue('--lg-lift') || '0'), hap: window.__hap, on, dockY: +r.y.toFixed(1), dockX: +r.x.toFixed(1), tr: d.style.transform || '', sc: t.style.scale || '', tl: t.style.translate || '' }; });
  const reset = async () => { await p.evaluate(() => { window.__hap = 0; }); };
  const T = await tabs(); const base = await probe();
  check('dock starts idle (not lifted, no haptics)', !base.lifted && base.lift === 0 && base.hap === 0, JSON.stringify(base));

  // 1. quick swipe across the dock
  await reset();
  await touch(cdp, 'touchStart', T[0].x, T[0].y); let seen = { lifted: false, hap: 0, moveY: 0 };
  for (let i = 1; i <= 8; i++) { await touch(cdp, 'touchMove', T[0].x + i * 22, T[0].y); await sleep(18); const s = await probe(); seen.lifted = seen.lifted || s.lifted; seen.hap = Math.max(seen.hap, s.hap); seen.moveY = Math.max(seen.moveY, Math.abs(s.dockY - base.dockY)); }
  await touch(cdp, 'touchEnd'); await sleep(500);
  let after = await probe();
  check('quick swipe on the dock does not lift or grow the lens', !seen.lifted, JSON.stringify(seen));
  check('quick swipe on the dock gives no haptic', seen.hap === 0 && after.hap === 0, JSON.stringify({ seen, after }));
  check('quick swipe does not move or switch the dock tab', after.on === base.on && seen.moveY < 0.6, JSON.stringify({ after, seen }));

  // 2. vertical scroll that starts on the dock
  await reset();
  await touch(cdp, 'touchStart', T[1].x, T[1].y); seen = { lifted: false, hap: 0 };
  for (let i = 1; i <= 6; i++) { await touch(cdp, 'touchMove', T[1].x, T[1].y - i * 25); await sleep(18); const s = await probe(); seen.lifted = seen.lifted || s.lifted; seen.hap = Math.max(seen.hap, s.hap); }
  await touch(cdp, 'touchEnd'); await sleep(400);
  check('vertical scroll starting on the dock: no lift, no haptic', !seen.lifted && seen.hap === 0, JSON.stringify(seen));

  // 3. resting a finger (hold, no movement)
  await reset();
  await touch(cdp, 'touchStart', T[0].x, T[0].y); await sleep(700); let s3 = await probe(); await touch(cdp, 'touchEnd'); await sleep(300);
  check('holding without moving does not grow the lens or vibrate', !s3.lifted && s3.hap === 0, JSON.stringify(s3));

  // 4. press and hold, then drag
  await reset();
  await touch(cdp, 'touchStart', T[0].x, T[0].y); await sleep(450);
  let mid0 = await probe();
  for (let i = 1; i <= 8; i++) { await touch(cdp, 'touchMove', T[0].x + i * 24, T[0].y); await sleep(30); }
  await sleep(250); const mid = await probe();
  check('hold, then drag: the lens lifts and grows', mid.lifted && mid.lift > 0.5, JSON.stringify(mid));
  check('hold, then drag: haptic fires (and only now)', mid0.hap === 0 && mid.hap >= 1, JSON.stringify({ mid0, mid }));
  await touch(cdp, 'touchEnd'); await sleep(900); const end = await probe();
  check('after release the lens settles back (not lifted)', !end.lifted && end.lift < 0.05, JSON.stringify(end));
  check('the dock body itself never moved during the hold-drag', Math.abs(end.dockY - base.dockY) < 0.6 && Math.abs(mid.dockY - base.dockY) < 0.6, JSON.stringify({ base: base.dockY, mid: mid.dockY, end: end.dockY }));

  // 5. a normal tap still works and is silent (let the screen opened by the drag finish loading first: its own messages may vibrate)
  await sleep(2500); await reset(); const before = await probe();
  await touch(cdp, 'touchStart', T[1].x, T[1].y); await sleep(70); const tapMid = await probe(); await touch(cdp, 'touchEnd'); let bloom = false; for (let i = 0; i < 12; i++) { await sleep(40); const s = await probe(); bloom = bloom || s.lifted; } await sleep(700);
  const tap = await probe();
  check('tap on a dock tab switches to it', tap.on === 1 && before.on !== 1, JSON.stringify({ before, tap }));
  check('tap gives no haptic and the lens does not grow while the finger is only resting', !tapMid.lifted && tap.hap === 0, JSON.stringify({ tapMid, tap }));
  check('after the tap the lens swells while it travels to the new tab (iOS 26 reference), then shrinks back', bloom && !tap.lifted && tap.lift === 0, JSON.stringify({ bloom, tap }));
  check('page had no script errors', u.errs.length === 0, JSON.stringify(u.errs.slice(0, 3)));
  const r = summary(); console.log('PASS ' + r.pass + '  FAIL ' + r.fail); await close(); process.exit(r.fail ? 1 : 0);
})();
