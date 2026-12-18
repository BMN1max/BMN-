// A finger resting on a conversation row (to scroll the list) must not shrink it. Playwright Chromium EMULATION (touch via CDP).
// NOT a real iPhone/Android: the real check is to touch and drag the Messages list on a phone. TEST ONLY.
const { newUser, check, sleep, summary, close } = require('../lib.js');
const { seedMessages, U } = require('./msg_seed.js');
const touch = (cdp, type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] });
(async () => {
  for (const dev of ['iphone', 'android']) {
    const T = '[' + dev + '] ';
    await seedMessages({ long: 0 });
    const u = await newUser(U.A, { settle: 3500, device: dev === 'iphone' ? undefined : dev }); const p = u.p;
    const cdp = await u.ctx.newCDPSession(p);
    await p.evaluate(() => document.querySelector('#lgttDock [data-dock="inbox"]').click()); await sleep(1800);
    const geo = () => p.evaluate(() => { const r = document.querySelector('#bmnMsg .bm-row[data-peer]'); const b = r.getBoundingClientRect(); const cs = getComputedStyle(r); return { w: +b.width.toFixed(2), h: +b.height.toFixed(2), x: +(b.x + b.width / 2).toFixed(1), y: +(b.y + b.height / 2).toFixed(1), tf: cs.transform, sc: cs.scale, pressed: r.matches(':active') }; });
    const before = await geo();
    // Chromium's touch emulation does not set :active, so the pressed state is forced through DevTools (what iOS does on touch).
    await cdp.send('DOM.enable'); await cdp.send('CSS.enable');
    const { root } = await cdp.send('DOM.getDocument');
    const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: '#bmnMsg .bm-row[data-peer]' });
    await cdp.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: ['active'] }); await sleep(450);
    const during = await geo();
    // drag a little, like the start of a scroll
    await touch(cdp, 'touchStart', before.x, before.y); await touch(cdp, 'touchMove', before.x, before.y - 14); await sleep(150);
    const moving = await geo();
    await touch(cdp, 'touchEnd'); await cdp.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: [] }); await sleep(300);
    const after = await geo(); after.x = before.x;
    check(T + 'row keeps its size while a finger rests on it', Math.abs(during.w - before.w) < 0.5 && Math.abs(during.h - before.h) < 0.5, JSON.stringify({ before, during }));
    check(T + 'row keeps its size while the finger starts a scroll', Math.abs(moving.w - before.w) < 0.5 && Math.abs(moving.h - before.h) < 0.5, JSON.stringify({ before, moving }));
    check(T + 'row has no transform or scale while pressed', (during.tf === 'none' || during.tf === 'matrix(1, 0, 0, 1, 0, 0)') && (during.sc === 'none' || during.sc === '1'), JSON.stringify(during));
    check(T + 'row is back to normal after release', Math.abs(after.w - before.w) < 0.5 && Math.abs(after.h - before.h) < 0.5, JSON.stringify(after));
    await u.ctx.close();
  }
  const r = summary(); console.log('PASS ' + r.pass + '  FAIL ' + r.fail); await close(); process.exit(r.fail ? 1 : 0);
})();
