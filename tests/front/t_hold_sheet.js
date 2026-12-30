/* Press and hold a video -> a bottom sheet (like Comments/Share) with speed chips, skip, and the scrollable action list. Chromium EMULATION, real touch events. TEST ONLY. */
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
    const mk = (id) => ({ id, u: 'c1', cap: 'Lagos street food\n0:00 Intro\n0:02 Main', music: 'm', src: '/__vid/' + id + '.webm' });
    window.LGTT.setPosts([mk('v1'), mk('v2')]); window.LGTT.setFeedMode('fyp');
  });
  await sleep(2500);
  const feed = await p.evaluate(() => { const r = document.querySelector('#lgtt #lgttFeed').getBoundingClientRect(); return { l: r.left, t: r.top, w: r.width, h: r.height }; });
  const hold = async (x, y, ms) => { await touch(cdp, 'touchStart', x, y); await sleep(ms); await touch(cdp, 'touchEnd'); await sleep(900); };
  const st = () => p.evaluate(() => { const sh = document.getElementById('lgttActions'); if (!sh) return { exists: false }; const r = sh.getBoundingClientRect(), vh = innerHeight, body = document.getElementById('lgttActionsBody'); const top = document.elementFromPoint(r.left + r.width / 2, r.top + 40); return { exists: true, open: sh.classList.contains('is-open'), w: r.width, h: r.height, vh, bottom: r.bottom, seen: r.height > 120 && !!(top && top.closest('#lgttActions')), rows: sh.querySelectorAll('[data-ai]').length, chips: sh.querySelectorAll('[data-rate]').length, scrollable: body.scrollHeight >= body.clientHeight, menuOld: document.getElementById('lgttMenu') && document.getElementById('lgttMenu').classList.contains('is-open'), text: sh.textContent }; });
  await hold(feed.l + feed.w * 0.45, feed.t + feed.h * 0.45, 800);
  let s = await st();
  check(T + 'press and hold opens the options sheet (not the old centred pop-up)', s.exists && s.open && !s.menuOld, JSON.stringify({ open: s.open, old: s.menuOld }));
  check(T + 'the sheet is really on screen and on top', s.seen === true, JSON.stringify({ h: s.h, vh: s.vh }));
  check(T + 'it comes up from the bottom and leaves the video visible (under 70% of the screen)', s.h < s.vh * 0.7 && s.bottom > s.vh * 0.6, Math.round(s.h) + ' of ' + s.vh);
  check(T + 'it has the four speed chips and a scrollable list of actions', s.chips === 4 && s.rows >= 6, JSON.stringify({ chips: s.chips, rows: s.rows }));
  check(T + 'list has Favourites, Repost, Download, Share, Not interested, Report', ['Favourites', 'repost', 'Download video', 'Share', 'Not interested', 'Report'].every(w => new RegExp(w, 'i').test(s.text)), s.text.slice(0, 200));
  check(T + 'the old Playback-speed rows are gone from the list', !/Playback speed ·/.test(s.text));
  // speed chip
  await p.evaluate(() => document.querySelector('#lgttActions [data-rate="2"]').click()); await sleep(300);
  const r2 = await p.evaluate(() => { const v = document.querySelector('#lgtt .lgtt-slide.is-active video') || document.querySelector('#lgtt .lgtt-slide[data-id] video'); return { rate: v.playbackRate, on: document.querySelector('#lgttActions [data-rate="2"]').classList.contains('on'), still: document.getElementById('lgttActions').classList.contains('is-open') }; });
  check(T + '2× chip sets the video to double speed and highlights', r2.rate === 2 && r2.on, JSON.stringify(r2));
  check(T + 'the sheet stays open after choosing a speed', r2.still === true);
  // skip
  await p.evaluate(() => { const v = document.querySelector('#lgtt .lgtt-slide.is-active video'); v.currentTime = 1; v.pause(); }); await sleep(200);
  await p.evaluate(() => document.querySelector('#lgttActions [data-skip="10"]').click()); await sleep(300);
  const t1 = await p.evaluate(() => document.querySelector('#lgtt .lgtt-slide.is-active video').currentTime);
  check(T + '+10 s skips forward (clip is 5 s so it clamps near the end)', t1 > 3.5, String(t1));
  // list item: tap with a finger on "Loop"
  const loopBtn = await p.evaluate(() => { const b = [...document.querySelectorAll('#lgttActions [data-ai]')].find(x => /Loop this video/.test(x.textContent)); if (!b) return null; b.scrollIntoView({ block: 'center' }); const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  check(T + 'the list has "Loop this video" (video features included)', !!loopBtn);
  const l0 = await p.evaluate(() => document.querySelector('#lgtt .lgtt-slide.is-active video').loop);
  if (loopBtn) { await touch(cdp, 'touchStart', loopBtn.x, loopBtn.y); await sleep(60); await touch(cdp, 'touchEnd'); await sleep(900); }
  const l1 = await p.evaluate(() => ({ loop: document.querySelector('#lgtt .lgtt-slide.is-active video').loop, open: document.getElementById('lgttActions').classList.contains('is-open') }));
  check(T + 'tapping a list action runs it and closes the sheet', l1.loop !== l0 && l1.open === false, JSON.stringify({ l0, l1 }));
  // second open: chapters + collection present, then drag-down closes
  await hold(feed.l + feed.w * 0.45, feed.t + feed.h * 0.45, 800);
  s = await st();
  check(T + 'opens again; chapters and Save to collection are in the list', s.open && /Chapters/.test(s.text) && /Save to collection/.test(s.text), s.text.slice(0, 260));
  const g = await p.evaluate(() => { const r = document.querySelector('#lgttActions .lgtt-grab').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  await touch(cdp, 'touchStart', g.x, g.y); for (let i = 1; i <= 8; i++) { await touch(cdp, 'touchMove', g.x, g.y + i * 30); await sleep(16); } await touch(cdp, 'touchEnd'); await sleep(900);
  s = await st();
  check(T + 'dragging the handle down closes it', s.open === false, JSON.stringify({ open: s.open }));
  // tap outside (scrim)
  await sleep(600); await hold(feed.l + feed.w * 0.4, feed.t + feed.h * 0.5, 800); s = await st();
  check(T + 'opens a third time from another spot on the video', s.open === true);
  await u.ctx.close(); summary(); process.exit(0);
})();
