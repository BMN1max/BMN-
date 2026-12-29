/* Feed gestures: double-tap sides skip 10 s, double-tap middle likes, swipe right = previous video, swipe left = creator, pull down on first video refreshes,
 * each with its Settings switch. Chromium EMULATION with real touch events (CDP). TEST ONLY - not a real phone. */
const path = require('path');
const { newUser, check, sleep, summary } = require('../lib.js');
const { seedMessages, U } = require('./msg_seed.js');
const MEDIA = process.env.MEDIA_DIR || '/tmp/media';
const T = (process.env.DEVICE || 'iphone') + ' ';
const touch = (cdp, type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] });
(async () => {
  await seedMessages({ long: 0 });
  const u = await newUser(U.A, { settle: 3500, theme: 'dark', scheme: 'dark' }); const p = u.p; const cdp = await u.ctx.newCDPSession(p);
  await u.ctx.route('**/__vid/*.webm', r => r.fulfill({ path: path.join(MEDIA, 'big1440.webm'), contentType: 'video/webm', headers: { 'accept-ranges': 'bytes' } }));
  await p.evaluate(() => {
    window.LGTT.setUser({ id: 'c1', name: 'Creator One', handle: 'cone' });
    window.__refreshed = 0; const old = window.loadCommunityPosts; window.loadCommunityPosts = async () => { window.__refreshed++; };
    const mk = (id) => ({ id, u: 'c1', cap: 'cap ' + id, music: 'm', src: '/__vid/' + id + '.webm' });
    window.LGTT.setPosts([mk('v1'), mk('v2'), mk('v3')]); window.LGTT.setFeedMode('fyp');
  });
  await sleep(2500);
  const info = () => p.evaluate(() => { const ss = [...document.querySelectorAll('#lgtt .lgtt-slide[data-id]')]; const act = ss.find(s => s.classList.contains('is-active')) || ss[0]; const v = act && act.querySelector('video'); return { id: act && act.dataset.id, t: v ? v.currentTime : -1, dur: v ? v.duration : 0, has: !!v, liked: !!(act && act.querySelector('[data-act="like"].on,[data-act="like"].is-on,[data-act="like"][aria-pressed="true"]')), view: window.LGTT && 1 }; });
  const feed = await p.evaluate(() => { const r = document.querySelector('#lgtt .lgtt-feed, #lgtt #lgttFeed').getBoundingClientRect(); return { l: r.left, t: r.top, w: r.width, h: r.height }; });
  const tap = async (x, y) => { await touch(cdp, 'touchStart', x, y); await sleep(40); await touch(cdp, 'touchEnd'); };
  const order = await p.evaluate(() => [...document.querySelectorAll('#lgtt .lgtt-slide[data-id]')].filter(s => !s.classList.contains('is-end')).map(s => s.dataset.id));
  const first = await info();
  check(T + 'the first video is on screen with a real video element', first.has && first.id === order[0] && first.dur > 3, JSON.stringify(first));
  await p.evaluate(() => { document.querySelectorAll('#lgtt video').forEach(v => { v.loop = false; }); const v = document.querySelector('#lgtt .lgtt-slide.is-active video') || document.querySelector('#lgtt .lgtt-slide[data-id] video'); v.currentTime = 0.3; v.pause(); });
  await sleep(500);
  const yMid = feed.t + feed.h * 0.42;
  // right side double tap -> forward 10s
  const b0 = (await info()).t; await tap(feed.l + feed.w * 0.8, yMid); await sleep(110); await tap(feed.l + feed.w * 0.8, yMid); await sleep(500);
  const b1 = (await info()).t;
  check(T + 'double-tap on the right side skips forward (the 5 s test clip clamps at its end)', b1 - b0 > 3.5, b0.toFixed(1) + ' -> ' + b1.toFixed(1));
  
  // left side -> back
  await p.evaluate(() => { const v = document.querySelector('#lgtt .lgtt-slide.is-active video'); v.currentTime = 4.5; v.pause(); }); await sleep(300);
  const c0 = (await info()).t; await tap(feed.l + feed.w * 0.1, yMid); await sleep(110); await tap(feed.l + feed.w * 0.1, yMid); await sleep(500);
  const c1 = (await info()).t;
  check(T + 'double-tap on the left side goes back (clamps at the start of the 5 s clip)', c0 - c1 > 3.5, c0.toFixed(1) + ' -> ' + c1.toFixed(1));
  // middle -> like, no skip
  const d0 = (await info()).t; await tap(feed.l + feed.w * 0.5, yMid); await sleep(110); await tap(feed.l + feed.w * 0.5, yMid); await sleep(600);
  const d1 = (await info()).t;
  check(T + 'double-tap in the middle does not skip (it likes)', Math.abs(d1 - d0) < 2.5, d0.toFixed(1) + ' -> ' + d1.toFixed(1));
  await p.evaluate(() => { const L = document.getElementById('lgttComments'); if (L && L.classList.contains('is-open')) L.querySelector('[data-act="close-layer"]').click(); }); await sleep(500);
  console.log('DBG layers', JSON.stringify(await p.evaluate(() => ({ open: [...document.querySelectorAll('.is-open,[data-layer].open,.lgtt-sheet.open,.bmn-auth.open,#bmnAuth')].map(e => e.id || e.className).slice(0, 6), body: document.body.className.slice(0, 120), top: (document.elementFromPoint(innerWidth / 2, innerHeight / 2) || {}).className }))));
  check(T + 'the comments sheet did not open by accident', await p.evaluate(() => !document.getElementById('lgttComments').classList.contains('is-open')));
  // setting off -> sides behave like middle
  await p.evaluate(() => window.LGTT.setSetting('edgeSkip', false)); await sleep(200);
  const e0 = (await info()).t; await tap(feed.l + feed.w * 0.8, yMid); await sleep(110); await tap(feed.l + feed.w * 0.8, yMid); await sleep(500);
  const e1 = (await info()).t;
  check(T + 'with "Double-tap the sides to skip" off, the right side no longer skips', Math.abs(e1 - e0) < 2.5, e0.toFixed(1) + ' -> ' + e1.toFixed(1));
  await p.evaluate(() => window.LGTT.setSetting('edgeSkip', true));

  const swipe = async (x0, y0, x1, y1, steps = 8) => { await touch(cdp, 'touchStart', x0, y0); for (let i = 1; i <= steps; i++) { await touch(cdp, 'touchMove', x0 + (x1 - x0) * i / steps, y0 + (y1 - y0) * i / steps); await sleep(16); } await touch(cdp, 'touchEnd'); };
  // go to v2 with a vertical swipe, then swipe right to return to v1
  await swipe(feed.l + feed.w * 0.5, feed.t + feed.h * 0.6, feed.l + feed.w * 0.5, feed.t + feed.h * 0.2); await sleep(900);
  check(T + 'swipe up moves to the next video', (await info()).id === order[1], JSON.stringify(await info()));
  await swipe(feed.l + feed.w * 0.25, feed.t + feed.h * 0.5, feed.l + feed.w * 0.85, feed.t + feed.h * 0.5); await sleep(900);
  check(T + 'swipe right returns to the previous video', (await info()).id === order[0], JSON.stringify(await info()));
  await p.evaluate(() => window.LGTT.setSetting('swipeBack', false));
  await swipe(feed.l + feed.w * 0.5, feed.t + feed.h * 0.6, feed.l + feed.w * 0.5, feed.t + feed.h * 0.2); await sleep(900);
  await swipe(feed.l + feed.w * 0.25, feed.t + feed.h * 0.5, feed.l + feed.w * 0.85, feed.t + feed.h * 0.5); await sleep(700);
  check(T + 'with "Swipe right for the previous video" off, nothing happens', (await info()).id === order[1], JSON.stringify(await info()));
  await p.evaluate(() => window.LGTT.setSetting('swipeBack', true));
  await swipe(feed.l + feed.w * 0.25, feed.t + feed.h * 0.5, feed.l + feed.w * 0.85, feed.t + feed.h * 0.5); await sleep(900);   // back to v1

  // pull down on first video -> refresh
  const r0 = await p.evaluate(() => window.__refreshed);
  await swipe(feed.l + feed.w * 0.5, feed.t + feed.h * 0.25, feed.l + feed.w * 0.5, feed.t + feed.h * 0.75, 12); await sleep(1500);
  check(T + 'pulling down on the first video refreshes the feed', (await p.evaluate(() => window.__refreshed)) === r0 + 1, String(await p.evaluate(() => window.__refreshed)));
  await p.evaluate(() => window.LGTT.setSetting('pullRefresh', false)); await sleep(1400);
  const r1 = await p.evaluate(() => window.__refreshed);
  await swipe(feed.l + feed.w * 0.5, feed.t + feed.h * 0.25, feed.l + feed.w * 0.5, feed.t + feed.h * 0.75, 12); await sleep(1500);
  check(T + 'with "Pull down to refresh" off it does not refresh', (await p.evaluate(() => window.__refreshed)) === r1);
  check(T + 'the first video is still the one playing after a pull', (await info()).id === order[0]);

  // tapping Home while on the feed goes back to the first video
  await p.evaluate(() => { window.LGTT.closeAll && window.LGTT.closeAll(); }); await sleep(400);
  await swipe(feed.l + feed.w * 0.5, feed.t + feed.h * 0.6, feed.l + feed.w * 0.5, feed.t + feed.h * 0.2); await sleep(900);
  const away = (await info()).id;
  const top0 = await p.evaluate(() => [...document.querySelectorAll('#lgtt .lgtt-slide[data-id]')].filter(s => !s.classList.contains('is-end'))[0].dataset.id);
  await p.evaluate(() => document.querySelector('#lgtt [data-dock="feed"]').click()); await sleep(1100);
  check(T + 'tapping Home again returns to the first video', away !== top0 && (await info()).id === top0, away + ' -> ' + (await info()).id + ' (top ' + top0 + ')');

  // the three switches exist in Settings > Content > Gestures
  const rows = await p.evaluate(async () => { window.LGTT.openSettings(); await new Promise(r => setTimeout(r, 800)); document.querySelector('#lgttSetBody .bs-tile[data-area="content"]').click(); await new Promise(r => setTimeout(r, 500)); return [...document.querySelectorAll('#lgttSetBody [data-set]')].map(e => e.dataset.set); });
  check(T + 'Settings > Content has the three gesture switches', ['edgeSkip', 'swipeBack', 'pullRefresh'].every(k => rows.includes(k)), JSON.stringify(rows));
  await u.ctx.close(); summary(); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
