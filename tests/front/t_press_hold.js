// Messages stay perfectly still under a finger (no shrink / wobble while scrolling or holding), the long-press menu still opens, and glass
// controls press smoothly (no wobble on release). Chromium EMULATION (touch via CDP), not a real iPhone.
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
    await sleep(1500); const rs0 = await rowScale();
    await touch(cdp, 'touchStart', rowPos.x, rowPos.y); await sleep(380);
    const rs = await rowScale();
    check(T + 'row: holding a conversation row does NOT shrink it', Math.abs(rs - rs0) < .002, rs0 + ' -> ' + rs);
    await touch(cdp, 'touchEnd'); await sleep(700);
    check(T + 'row: releasing early leaves it at normal size and opens nothing', Math.abs((await rowScale()) - 1) < .002 && !(await p.evaluate(() => !!document.querySelector('#bmnMsg .bm-sheetbox'))));
    await p.evaluate(() => document.querySelector('#bmnMsg .bm-row[data-peer]').click()); await sleep(1800);

    // ---- message bubble
    const pos = await mid(p, 'Let me know');
    check(T + 'bubble: found a message to hold', !!pos);
    check(T + 'bubble: at rest it is full size', Math.abs((await scaleOf(p, pos.id)) - 1) < .002);
    await touch(cdp, 'touchStart', pos.x, pos.y); await sleep(250);
    const mid1 = await scaleOf(p, pos.id);
    check(T + 'bubble: a finger landing on a message does NOT shrink it', Math.abs(mid1 - 1) < .002, String(mid1));
    check(T + 'bubble: no menu yet at 250 ms', !(await menuOpen(p)));
    await sleep(330);
    check(T + 'bubble: the menu opens after the hold', await menuOpen(p));
    await touch(cdp, 'touchEnd'); await sleep(900);
    check(T + 'bubble: the original bubble is still full size after the menu', Math.abs((await scaleOf(p, pos.id)) - 1) < .002);
    await p.evaluate(() => document.querySelector('#bmnMsg .bm-ctx-scrim').click()); await sleep(200); await p.mouse.click(5, 5).catch(() => { }); await sleep(600);
    check(T + 'bubble: tapping outside closes the menu', !(await menuOpen(p)));

    // finger lifts early -> spring back, nothing opens
    const pos2 = await mid(p, 'Let me know');
    await touch(cdp, 'touchStart', pos2.x, pos2.y); await sleep(200); await touch(cdp, 'touchEnd'); await sleep(700);
    check(T + 'bubble: an early release changes nothing, no menu', Math.abs((await scaleOf(p, pos2.id)) - 1) < .002 && !(await menuOpen(p)));

    // finger starts scrolling -> hold is cancelled
    await touch(cdp, 'touchStart', pos2.x, pos2.y); await sleep(150);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: pos2.x, y: pos2.y - 40, id: 1 }] }); await sleep(120);
    await touch(cdp, 'touchEnd'); await sleep(700);
    check(T + 'bubble: scrolling over a message never moves it, no menu', Math.abs((await scaleOf(p, pos2.id)) - 1) < .002 && !(await menuOpen(p)));

    // motion API
    check(T + 'nothing animated on the messages during all of that', await p.evaluate(() => !BMNMotion.stats.holds));

    // glass controls: smooth press, one settle, no wobble; a finger that scrolls over one does nothing
    await p.evaluate(() => { const d = document.querySelector('#bmnMsg .bm-ctx-scrim'); if (d) d.click(); });
    const btn = await p.evaluate(() => {
      const ok = e => { if (e.disabled || e.classList.contains('lg-glass') || e.classList.contains('bmn-surface') || e.closest('.bm-row,.bm-msg') || e.id === 'bmClose' || e.getAnimations().length) return false; const r = e.getBoundingClientRect(); if (!(r.width > 20 && r.width < 200 && r.height > 20 && r.height < 100 && r.top >= 0 && r.bottom <= innerHeight && e.offsetParent)) return false; const h = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!h && e.contains(h); };
      const e = [...document.querySelectorAll('button')].find(ok); if (!e) return null; e.setAttribute('data-ptest', '1'); const r = e.getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; });
    if (!btn) console.log('  SKIP [' + dev + '] press-on-control checks: every visible control on this screen is driven by the glass library own press (not ours); covered on the other profile');
    else check(T + 'press: found a glass control to press', true);
    if (btn) {
      const sc = () => p.evaluate(() => parseFloat(getComputedStyle(document.querySelector('[data-ptest]')).scale) || 1);
      console.log('  (control under test: ' + await p.evaluate(() => document.querySelector('[data-ptest]').tagName + '.' + document.querySelector('[data-ptest]').className) + ')');
      const base0 = await sc();
      await touch(cdp, 'touchStart', btn.x, btn.y); await sleep(260); const down = (await sc()) / base0;
      const pm = await p.evaluate(() => BMNMotion.mode());
      check(T + 'press: (' + pm + ' tier) grows a little while pressed on the full tier, never more than ~6%', pm === 'full' ? (down > 1.01 && down <= 1.065) : (down >= .999 && down <= 1.065), String(down));
      await touch(cdp, 'touchEnd'); const trace = []; for (let i = 0; i < 14; i++) { trace.push(await sc()); await sleep(40); }
      check(T + 'press: release settles smoothly, never dips below normal size (no wobble)', Math.min(...trace) >= base0 - .0015 && trace.every((v, i) => i === 0 || v <= trace[i - 1] + .002) && Math.abs(trace[trace.length - 1] - base0) < .003, trace.map(v => v.toFixed(3)).join(' '));
      await touch(cdp, 'touchStart', btn.x, btn.y); await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: btn.x, y: btn.y - 30, id: 1 }] }); await sleep(200);
      const sw = (await sc()) / base0; await touch(cdp, 'touchEnd'); await sleep(300);
      check(T + 'press: a finger sliding over it (scrolling) does not trigger the press look', Math.abs(sw - 1) < .003, String(sw));
    }

    // pressing the back button closed the thread: open it again
    if (!(await p.evaluate(() => { const m = document.querySelector('#bmnMsg .bm-msg'); if (!m) return false; const r = m.getBoundingClientRect(); const h = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!h && !!h.closest('.bm-msg'); }))) { await p.evaluate(() => document.querySelector('#bmnMsg .bm-row[data-peer]').click()); await sleep(1800); }
    // reduced motion: nothing sinks, the long press still works
    await p.emulateMedia({ reducedMotion: 'reduce' }); await sleep(200);
    await p.evaluate(() => { const m = [...document.querySelectorAll('#bmnMsg .bm-msg')].find(e => /Let me know/.test(e.textContent)); if (m) m.scrollIntoView({ block: 'center' }); }); await sleep(400);
    const pos3 = await mid(p, 'Let me know');
    await touch(cdp, 'touchStart', pos3.x, pos3.y); await sleep(250);
    check(T + 'reduced motion: the bubble does not move while held', Math.abs((await scaleOf(p, pos3.id)) - 1) < .002);
    await sleep(350);
    check(T + 'reduced motion: the long press still opens the menu', await menuOpen(p) || (console.log('  dbg', JSON.stringify(await p.evaluate(pp => ({ msgs: document.querySelectorAll('#bmnMsg .bm-msg').length, hit: String((document.elementFromPoint(pp.x, pp.y) || {}).className), scrim: !!document.querySelector('.bm-ctx-scrim'), ctx: [...document.querySelectorAll('.bm-ctx')].map(e => e.hidden + ':' + e.className).join('|') }), pos3))), false));
    await touch(cdp, 'touchEnd'); await sleep(500);
    await p.emulateMedia({ reducedMotion: 'no-preference' });
    check(T + 'no page errors', u.errs.length === errs0, u.errs.slice(errs0).join(' | '));
    await u.ctx.close();
  }
  const r = summary(); console.log('PASS ' + r.pass + ' FAIL ' + r.fail); process.exit(r.fail ? 1 : 0);
})().catch(e => { console.error('CRASH', e); process.exit(2); });
