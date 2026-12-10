// Messaging redesign checks (Playwright Chromium EMULATION; touch is synthesised through CDP Input.dispatchTouchEvent). NOT a real iPhone/Android. TEST ONLY.
const { newUser, check, sleep, summary, close } = require('../lib.js');
const { seedMessages, U } = require('./msg_seed.js');

const touch = (cdp, type, x, y, ts) => cdp.send('Input.dispatchTouchEvent', Object.assign({ type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] }, ts ? { timestamp: ts } : {}));
async function drag(cdp, from, pts, gap = 16) { await touch(cdp, 'touchStart', from.x, from.y); for (const [x, y] of pts) { await touch(cdp, 'touchMove', x, y); await sleep(gap); } }
const end = cdp => touch(cdp, 'touchEnd');
const view = p => p.evaluate(() => document.getElementById('bmnMsg').dataset.view);
const chatX = p => p.evaluate(() => { const m = new DOMMatrix(getComputedStyle(document.querySelector('#bmnMsg .bm-chat')).transform); return Math.round(m.m41); });

(async () => {
  const combos = [['iphone', 'dark', {}], ['iphone', 'light', {}], ['android', 'dark', {}], ['desktop', 'light', {}], ['iphone-reduced', 'dark', { ctx: { reducedMotion: 'reduce' } }]];
  for (const [dev, theme, extra] of combos) {
    const T = '[' + dev + '/' + theme + '] ', device = dev.startsWith('iphone') ? undefined : dev;
    await seedMessages({ long: 40 });   // fresh fixture each time (opening Bob's chat marks his messages read)
    const u = await newUser(U.A, Object.assign({ settle: 3500, theme, scheme: theme, device }, extra)); const p = u.p;
    const cdp = dev === 'desktop' ? null : await u.ctx.newCDPSession(p);
    await p.evaluate(() => { window.__noReload = 'still-here'; });
    // ---- Inbox ----
    await p.evaluate(() => document.querySelector('#lgttDock [data-dock="inbox"]').click()); await sleep(1800);
    const ib = await p.evaluate(() => { const rows = [...document.querySelectorAll('#bmnMsg .bm-row[data-peer]')]; return { n: rows.length, names: rows.map(r => r.querySelector('.bm-top strong').textContent), prev: rows.map(r => r.querySelector('.bm-bot small').textContent), times: rows.map(r => (r.querySelector('.bm-top time, .bm-top span') || {}).textContent), badge: (document.querySelector('#bmnMsg .bm-row.unread .bm-badge, #bmnMsg .bm-row.unread .bm-ub') || {}).textContent, sub: document.getElementById('bmSub').textContent, presence: document.querySelectorAll('#bmnMsg .bm-row .bm-online, #bmnMsg .bm-row .bm-dot.on').length, loading: !!document.querySelector('#bmnMsg .bm-skels'), h1: document.querySelector('#bmnMsg .bm-title h1').textContent }; });
    check(T + 'Inbox lists the real conversations with names and previews', ib.n === 3 && ib.names.join() === 'Bob Test,Cara Test,Dan Founder' && /Let me know/.test(ib.prev[0]) && /^You: Got them/.test(ib.prev[1]) && /Photo/.test(ib.prev[2]), JSON.stringify(ib));
    check(T + 'Inbox shows real timestamps and the unread count (2 unread from Bob)', ib.times.every(t => t && t.length > 1) && /2 unread/.test(ib.sub) && ib.h1 === 'Messages', JSON.stringify([ib.times, ib.sub]));
    check(T + 'no online indicator is invented (no presence data)', ib.presence === 0 && !ib.loading);
    await p.evaluate(() => { const i = document.getElementById('bmSearch'); i.value = 'cara'; i.dispatchEvent(new Event('input', { bubbles: true })); }); await sleep(700);
    const sr = await p.evaluate(() => [...document.querySelectorAll('#bmnMsg .bm-row[data-peer] .bm-top strong')].map(e => e.textContent));
    check(T + 'conversation search narrows the list', sr.length >= 1 && sr[0] === 'Cara Test' && !sr.includes('Bob Test'), JSON.stringify(sr));
    await p.evaluate(() => { const i = document.getElementById('bmSearch'); i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true })); }); await sleep(500);
    // ---- open a conversation ----
    await p.evaluate(() => document.querySelector('#bmnMsg .bm-row[data-peer]').click()); await sleep(1800);
    const ch = await p.evaluate(() => { const h = document.querySelector('#bmnMsg .bm-chead'), m = document.getElementById('bmMsgs') || document.querySelector('#bmnMsg .bm-msgs'); const hb = h.getBoundingClientRect(), mb = m.getBoundingClientRect(); return { view: document.getElementById('bmnMsg').dataset.view, msgs: document.querySelectorAll('#bmnMsg .bm-msg').length, name: document.getElementById('bmName').textContent, headBg: getComputedStyle(h).backgroundColor, headBottom: Math.round(hb.bottom), msgsTop: Math.round(mb.top), keep: window.__noReload, mine: !!document.querySelector('#bmnMsg .bm-msg.mine'), theirs: !!document.querySelector('#bmnMsg .bm-msg:not(.mine)'), ts: document.querySelectorAll('#bmnMsg .bm-msg .bm-meta2').length > 0 }; });
    check(T + 'opening a conversation stays inside the app (no page reload)', ch.view === 'chat' && ch.keep === 'still-here' && ch.msgs >= 40 && ch.name === 'Bob Test', JSON.stringify(ch));
    check(T + 'chat header floats as glass over the message list (messages scroll beneath it, no solid backplate)', ch.headBottom > ch.msgsTop && /rgba\(0, 0, 0, 0\)|transparent/.test(ch.headBg), JSON.stringify([ch.headBg, ch.headBottom, ch.msgsTop]));
    check(T + 'sent and received bubbles are distinct and carry timestamps', ch.mine && ch.theirs && ch.ts);
    const comp = await p.evaluate(() => { const c = document.querySelector('#bmnMsg .bm-composer').getBoundingClientRect(), i = document.getElementById('bmInput').getBoundingClientRect(); return { inView: c.bottom <= innerHeight + 1 && c.top > 0, h: Math.round(c.height), inputH: Math.round(i.height) }; });
    check(T + 'composer is compact and fully on screen', comp.inView && comp.h <= 150 && comp.inputH >= 40, JSON.stringify(comp));
    // ---- back arrow ----
    await p.evaluate(() => document.getElementById('bmBack').click()); await sleep(700);
    check(T + 'back arrow returns to the Inbox without reloading', (await view(p)) === 'list' && (await p.evaluate(() => window.__noReload)) === 'still-here');
    // ---- scroll memory ----
    await p.evaluate(() => document.querySelector('#bmnMsg .bm-row[data-peer]').click()); await sleep(1500);
    const top0 = await p.evaluate(() => { const m = document.querySelector('#bmnMsg .bm-msgs'); m.scrollTop = Math.round(m.scrollHeight * 0.3); return new Promise(r => setTimeout(() => r(Math.round(m.scrollTop)), 400)); });
    await p.evaluate(() => document.getElementById('bmBack').click()); await sleep(700);
    await p.evaluate(() => document.querySelector('#bmnMsg .bm-row[data-peer]').click()); await sleep(1800);
    const top1 = await p.evaluate(() => Math.round(document.querySelector('#bmnMsg .bm-msgs').scrollTop));
    check(T + 'reopening the same conversation restores where you were reading', Math.abs(top1 - top0) <= 6 && top0 > 100, JSON.stringify([top0, top1]));
    // ---- browser / system back ----
    const hl0 = await p.evaluate(() => history.length);
    await p.evaluate(() => history.back()); await sleep(900);
    const hb1 = await p.evaluate(() => ({ view: document.getElementById('bmnMsg').dataset.view, open: document.getElementById('bmnMsg').classList.contains('open'), keep: window.__noReload }));
    check(T + 'system/browser back from a chat returns to the Inbox (one step)', hb1.view === 'list' && hb1.open && hb1.keep === 'still-here', JSON.stringify(hb1));
    await p.evaluate(() => history.back()); await sleep(900);
    const hb2 = await p.evaluate(() => ({ open: document.getElementById('bmnMsg').classList.contains('open'), keep: window.__noReload, loc: location.pathname }));
    check(T + 'back again closes the Inbox and stays inside BMN (no exit, no reload)', !hb2.open && hb2.keep === 'still-here', JSON.stringify(hb2));
    await p.evaluate(() => history.back()); await sleep(900);
    check(T + 'a further back does not close the application', (await p.evaluate(() => window.__noReload)) === 'still-here' && !p.isClosed());
    if (!cdp) { // desktop: layout only
      await p.evaluate(() => document.querySelector('#lgttDock [data-dock="inbox"]').click()); await sleep(1500);
      const ov = await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
      check(T + 'no horizontal overflow on desktop', ov); continue;
    }
    // ---- swipe right to go back ----
    const openChat = async () => { await p.evaluate(() => { if (!document.getElementById('bmnMsg').classList.contains('open')) document.querySelector('#lgttDock [data-dock="inbox"]').click(); }); await sleep(1500); if ((await view(p)) !== 'chat') { await p.evaluate(() => document.querySelector('#bmnMsg .bm-row[data-peer]').click()); await sleep(1500); } };
    await openChat();
    const geo = await p.evaluate(() => { const r = document.getElementById('bmnMsg').getBoundingClientRect(); return { w: r.width, h: r.height, l: r.left }; });
    const y0 = Math.round(geo.h * 0.45);
    // follows the finger
    await drag(cdp, { x: 14, y: y0 }, [[44, y0], [84, y0 + 2], [134, y0 + 3], [184, y0 + 3]]);
    const mid = await chatX(p); const dragging = await p.evaluate(() => document.getElementById('bmnMsg').classList.contains('dragging'));
    check(T + 'the conversation follows the finger during a swipe', dragging && Math.abs(mid - 170) <= 12, JSON.stringify([mid, dragging]));
    await end(cdp); await sleep(900);
    check(T + 'swipe right past the threshold returns to the Inbox (no reload, history intact)', (await view(p)) === 'list' && (await p.evaluate(() => window.__noReload)) === 'still-here' && (await chatX(p)) >= geo.w - 2);
    await openChat();
    // quick flick (short distance, high velocity)
    { const t0 = Date.now() / 1000;   // explicit event timestamps: the flick speed no longer depends on how busy the test machine is
      await touch(cdp, 'touchStart', 14, y0, t0); for (const [i, x] of [39, 74, 114].entries()) await touch(cdp, 'touchMove', x, y0, t0 + 0.006 * (i + 1)); await touch(cdp, 'touchEnd', 0, 0, t0 + 0.03); await sleep(900); }
    check(T + 'a quick flick right goes back', (await view(p)) === 'list');
    await openChat();
    // short slow drag cancels
    await drag(cdp, { x: 14, y: y0 }, [[29, y0], [44, y0], [59, y0]], 120); await end(cdp); await sleep(800);
    check(T + 'a short slow drag springs back and stays in the chat', (await view(p)) === 'chat' && (await chatX(p)) === 0);
    // direction change cancels
    await drag(cdp, { x: 14, y: y0 }, [[64, y0], [124, y0], [174, y0], [114, y0], [54, y0], [24, y0]]); await end(cdp); await sleep(800);
    check(T + 'changing direction cancels the gesture cleanly', (await view(p)) === 'chat' && (await chatX(p)) === 0);
    // vertical scrolling is not a back gesture
    const st0 = await p.evaluate(() => document.querySelector('#bmnMsg .bm-msgs').scrollTop);
    await drag(cdp, { x: 200, y: y0 + 120 }, [[205, y0 + 60], [210, y0], [214, y0 - 80], [216, y0 - 140]]); await end(cdp); await sleep(600);
    const st1 = await p.evaluate(() => document.querySelector('#bmnMsg .bm-msgs').scrollTop);
    check(T + 'scrolling the messages (even with sideways drift) does not trigger back', (await view(p)) === 'chat' && st1 !== st0 && (await chatX(p)) === 0, JSON.stringify([st0, st1]));
    // leftward drag ignored
    await drag(cdp, { x: 300, y: y0 }, [[250, y0], [200, y0], [150, y0]]); await end(cdp); await sleep(500);
    check(T + 'a leftward drag does nothing', (await view(p)) === 'chat' && (await chatX(p)) === 0);
    // starting in the text box does not go back
    const ib2 = await p.evaluate(() => { const r = document.getElementById('bmInput').getBoundingClientRect(); return { x: r.left + 30, y: r.top + r.height / 2 }; });
    await drag(cdp, ib2, [[ib2.x + 60, ib2.y], [ib2.x + 140, ib2.y], [ib2.x + 220, ib2.y]]); await end(cdp); await sleep(700);
    check(T + 'a drag that starts in the message box does not leave the chat', (await view(p)) === 'chat');
    // swipe from the header area works
    await drag(cdp, { x: Math.round(geo.w * 0.5), y: 40 }, [[Math.round(geo.w * 0.5) + 40, 41], [Math.round(geo.w * 0.5) + 120, 42], [Math.round(geo.w * 0.5) + 210, 42]]); await end(cdp); await sleep(900);
    check(T + 'swipe right from the header area also goes back', (await view(p)) === 'list');
    if (dev === 'iphone-reduced') {
      await openChat();
      await drag(cdp, { x: 14, y: y0 }, [[74, y0], [154, y0], [214, y0]]);
      const td = await p.evaluate(() => getComputedStyle(document.querySelector('#bmnMsg .bm-chat')).transitionDuration);
      await end(cdp); await sleep(400);
      check(T + 'reduced motion: the swipe still works with no slide animation', (await view(p)) === 'list' && /^0s(, 0s)*$/.test(td), td);
    }
    // the dock is readable on the light screen
    if (theme === 'light') {
      const dk = await p.evaluate(() => [...document.querySelectorAll('#lgttDock .lg-nav__label')].map(e => getComputedStyle(e).color));
      check(T + 'the dock labels the user actually sees are dark on the light Inbox (not white on white)', dk.length >= 4 && dk.some(c => /rgba?\(17, 20, 28/.test(c)) && !dk.some(c => /rgba\(255, 255, 255/.test(c)), JSON.stringify(dk));
    }
    check(T + 'no page errors', u.errs.length === 0, JSON.stringify(u.errs.slice(0, 2)));
  }
  await close();
  summary();
})();
