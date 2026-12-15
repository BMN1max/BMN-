// Press-and-hold feel (Apple-style): the pressed bubble / conversation row sinks while the long-press timer runs, pops when the menu
// opens, springs back when the finger leaves first, and stays still under reduced motion. Chromium EMULATION (touch via CDP), not a real iPhone.
const { newUser, check, sleep, summary } = require('../lib.js');
const { seedMessages, U } = require('./msg_seed.js');
const touch = (cdp, type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] });
const mid = (p, txt) => p.evaluate(t => { const own = e => { const c = e.cloneNode(true); c.querySelectorAll('.bm-quote').forEach(q => q.remove()); return c.textContent; }; const el = [...document.querySelectorAll('#bmnMsg .bm-msg[data-id]')].find(e => own(e).includes(t)); if (!el) return null; const b = (el.querySelector('.bm-bub') || el).getBoundingClientRect(); return { id: el.dataset.id, x: Math.round(b.left + b.width / 2), y: Math.round(b.bottom - 9) }; }, txt);
const scaleOf = (p, id) => p.evaluate(i => parseFloat(getComputedStyle(document.querySelector('#bmnMsg .bm-msg[data-id="' + i + '"] .bm-bub')).scale) || 1, id);
const menuOpen = p => p.evaluate(() => !!document.querySelector('#bmnMsg .bm-ctx-menu'));
(async () => {
  for (const dev of ['iphone', 'android']) {
    const T = '[' + dev + '] ', device = dev === 'iphone' ? undefined : dev;
    await seedMessages({ long: 0 });
    const u = await newUser(U.A, { settle: 3500, device }); const p = u.p, errs0 = u.errs.length;
    const cdp = await u.ctx.newCDPSession(p);
    await p.evaluate(() => document.querySelector('#lgttDock [data-dock="inbox"]').click()); await sleep(1800);

    // ---- conversation row: sinks while held, springs back on release, no menu before the timer
    const rowPos = await p.evaluate(() => { const r = document.querySelector('#bmnMsg .bm-row[data-peer]').getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; });
    const rowScale = () => p.evaluate(() => parseFloat(getComputedStyle(document.querySelector('#bmnMsg .bm-row[data-peer]')).scale) || 1);
    await touch(cdp, 'touchStart', rowPos.x, rowPos.y); await sleep(380);
    const rs = await rowScale();
    check(T + 'row: holding sinks the conversation row (scale < 1)', rs < .995 && rs > .9, String(rs));
    await touch(cdp, 'touchEnd'); await sleep(700);
    check(T + 'row: releasing early springs back to normal size and opens nothing', Math.abs((await rowScale()) - 1) < .002 && !(await p.evaluate(() => !!document.querySelector('#bmnMsg .bm-sheetbox'))));
    await p.evaluate(() => document.querySelector('#bmnMsg .bm-row[data-peer]').click()); await sleep(1800);

    // ---- message bubble
    const pos = await mid(p, 'Let me know');
    check(T + 'bubble: found a message to hold', !!pos);
    check(T + 'bubble: at rest it is full size', Math.abs((await scaleOf(p, pos.id)) - 1) < .002);
    await touch(cdp, 'touchStart', pos.x, pos.y); await sleep(250);
    const mid1 = await scaleOf(p, pos.id);
    check(T + 'bubble: it starts sinking straight away while the finger is down', mid1 < .995 && mid1 > .9, String(mid1));
    check(T + 'bubble: no menu yet at 250 ms', !(await menuOpen(p)));
    await sleep(330);
    check(T + 'bubble: the menu opens after the hold', await menuOpen(p));
    await touch(cdp, 'touchEnd'); await sleep(900);
    check(T + 'bubble: the original bubble ends at full size after the pop', Math.abs((await scaleOf(p, pos.id)) - 1) < .002);
    await p.evaluate(() => document.querySelector('#bmnMsg .bm-ctx-scrim').click()); await sleep(200); await p.mouse.click(5, 5).catch(() => { }); await sleep(600);
    check(T + 'bubble: tapping outside closes the menu', !(await menuOpen(p)));

    // finger lifts early -> spring back, nothing opens
    const pos2 = await mid(p, 'Let me know');
    await touch(cdp, 'touchStart', pos2.x, pos2.y); await sleep(200); await touch(cdp, 'touchEnd'); await sleep(700);
    check(T + 'bubble: an early release springs back, no menu', Math.abs((await scaleOf(p, pos2.id)) - 1) < .002 && !(await menuOpen(p)));

    // finger starts scrolling -> hold is cancelled
    await touch(cdp, 'touchStart', pos2.x, pos2.y); await sleep(150);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: pos2.x, y: pos2.y - 40, id: 1 }] }); await sleep(120);
    await touch(cdp, 'touchEnd'); await sleep(700);
    check(T + 'bubble: scrolling away cancels the hold (full size, no menu)', Math.abs((await scaleOf(p, pos2.id)) - 1) < .002 && !(await menuOpen(p)));

    // motion API
    check(T + 'BMNMotion.hold exists and was used', await p.evaluate(() => typeof BMNMotion.hold === 'function' && BMNMotion.stats.holds >= 3));

    // reduced motion: nothing sinks, the long press still works
    await p.emulateMedia({ reducedMotion: 'reduce' }); await sleep(200);
    const pos3 = await mid(p, 'Let me know');
    await touch(cdp, 'touchStart', pos3.x, pos3.y); await sleep(250);
    check(T + 'reduced motion: the bubble does not move while held', Math.abs((await scaleOf(p, pos3.id)) - 1) < .002);
    await sleep(350);
    check(T + 'reduced motion: the long press still opens the menu', await menuOpen(p));
    await touch(cdp, 'touchEnd'); await sleep(500);
    await p.emulateMedia({ reducedMotion: 'no-preference' });
    check(T + 'no page errors', u.errs.length === errs0, u.errs.slice(errs0).join(' | '));
    await u.ctx.close();
  }
  const r = summary(); console.log('PASS ' + r.pass + ' FAIL ' + r.fail); process.exit(r.fail ? 1 : 0);
})().catch(e => { console.error('CRASH', e); process.exit(2); });
