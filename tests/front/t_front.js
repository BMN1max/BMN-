// Phase 1 front-page checks (Playwright + Chromium). Run: see tests/front/README.md. TEST ONLY.
const { newUser, check, sleep, summary, close } = require('../lib.js');
const { seed, U, P } = require('./seed.js');
const fs = require('fs');
const OUT = process.env.OUT || __dirname + '/shots';
fs.mkdirSync(OUT, { recursive: true });
const TAG = process.env.TAG || 'after';

(async () => {
  await seed();
  const u = await newUser(U.A, { settle: 3500 });
  const p = u.p;
  await p.waitForFunction(() => document.querySelectorAll('#lgttTrack .lgtt-slide video').length > 0, null, { timeout: 15000 }).catch(() => {});
  await sleep(1500);
  await p.screenshot({ path: OUT + '/' + TAG + '-feed.png' });

  const info = await p.evaluate(() => {
    const slides = [...document.querySelectorAll('#lgttTrack .lgtt-slide')];
    const ids = slides.map(s => String(s.dataset.id || ''));
    return { n: slides.length, unique: new Set(ids.map(i => i.split('~')[0]).filter(Boolean)).size, clones: ids.filter(i => i.includes('~')).length };
  });
  check('feed shows each real post once at start', info.unique === 5, JSON.stringify(info));

  // progress bar moves while the active video plays
  const prog = await p.evaluate(async () => {
    const s = document.querySelector('#lgttTrack .lgtt-slide.is-active'); const v = s && s.querySelector('video');
    if (v) { v.muted = true; try { await v.play(); } catch (e) {} }
    const f = s && s.querySelector('.lgtt-prog-fill'); const a = f ? f.style.transform : null;
    await new Promise(r => setTimeout(r, 1800));
    return { a, b: f ? f.style.transform : null, t: v ? v.currentTime : null, paused: v ? v.paused : null, time: (s.querySelector('.lgtt-prog-time') || {}).textContent };
  });
  check('progress bar advances during playback', prog.b && prog.b !== prog.a && prog.b !== 'scaleX(0)' && prog.b !== '', JSON.stringify(prog));
  check('duration label is real (6 s clip), never an invented 0:15', /0:0[56]$|\/ 0:0[56]/.test(prog.time || '') || !/0:15/.test(prog.time || ''), prog.time);

  // zero likes shown as 0, not "—" (post 4 has no likes in the fixture)
  const counts = await p.evaluate(() => { const s = [...document.querySelectorAll('#lgttTrack .lgtt-slide')].find(x => x.dataset.id && x.dataset.id.startsWith('p0000000-0000-4000-8000-000000000004')); return s ? s.querySelector('[data-n="like"]').textContent : null; });
  check('post with zero likes shows 0', counts === '0', counts);

  // A tap in Discover must not start feed videos
  await p.evaluate(() => document.querySelector('#lgttDock [data-dock="discover"]').click());
  await sleep(600);
  await p.mouse.click(200, 300); await sleep(120);
  const disc = await p.evaluate(() => [...document.querySelectorAll('video.lgtt-vid')].filter(v => !v.paused).map(v => ({ muted: v.muted })));
  check('tap in Discover starts no feed video', disc.length === 0, JSON.stringify(disc));
  await p.screenshot({ path: OUT + '/' + TAG + '-discover.png', fullPage: false });

  // back to feed, mute, tap: active video must stay muted and only one video may play
  await p.evaluate(() => document.querySelector('#lgttDock [data-dock="feed"]').click());
  await sleep(700);
  await p.evaluate(() => { const m = document.getElementById('lgttMute'); const pressed = m.getAttribute('aria-pressed'); if (pressed !== 'true') m.click(); });
  await sleep(300);
  const muteState = await p.evaluate(() => document.getElementById('lgttMute').getAttribute('aria-pressed'));
  await p.mouse.click(30, 420); await sleep(160);
  const after = await p.evaluate(() => { const vids = [...document.querySelectorAll('video.lgtt-vid')]; const act = document.querySelector('.lgtt-slide.is-active video'); return { playing: vids.filter(v => !v.paused).length, unmutedPlaying: vids.filter(v => !v.paused && !v.muted).length, activeMuted: act ? act.muted : null, withSrc: vids.filter(v => v.getAttribute('src')).length }; });
  check('after a tap at most one feed video plays', after.playing <= 1, JSON.stringify(after));
  check('mute is respected after a tap (no unmuted video)', after.unmutedPlaying === 0, 'mute aria-pressed=' + muteState + ' ' + JSON.stringify(after));
  check('only a small window of videos holds a source', after.withSrc <= 4, after.withSrc);

  // scroll to the end of the feed: no endless repeats of the same posts
  for (let i = 0; i < 7; i++) { await p.evaluate(() => window.LGTT && document.querySelector('#lgttFeed') && document.querySelector('#lgttFeed').dispatchEvent(new WheelEvent('wheel', { deltaY: 120, bubbles: true, cancelable: true }))); await sleep(450); }
  const end = await p.evaluate(() => { const slides = [...document.querySelectorAll('#lgttTrack .lgtt-slide')]; const a = document.querySelector('#lgttTrack .lgtt-slide.is-active'); return { n: slides.length, clones: slides.filter(s => String(s.dataset.id || '').includes('~')).length, activeId: a && a.dataset.id, endCard: !!document.querySelector('#lgttTrack .lgtt-slide.is-end.is-active') }; });
  check('no cloned repeat slides after scrolling past the end', end.clones === 0, JSON.stringify(end));
  check('an end-of-feed card is shown after the last post', end.endCard, JSON.stringify(end));
  await p.screenshot({ path: OUT + '/' + TAG + '-feed-end.png' });

  // visual rules of the new layer (computed styles, not screenshots)
  await p.evaluate(() => document.querySelector('[data-act="feed-restart"]') && document.querySelector('[data-act="feed-restart"]').click()); await sleep(900);
  const vis = await p.evaluate(() => { const s = document.querySelector('#lgttStage .lgtt-slide.is-active'); const b = s.querySelector('.lgtt-act-btn'), cs = getComputedStyle(b), t = getComputedStyle(s.querySelector('.lgtt-prog-time')), tag = s.querySelector('.lgtt-cap .tag'); return { front: document.documentElement.classList.contains('bmn-front'), bg: cs.backgroundColor, bf: cs.backdropFilter, timeOpacity: t.opacity, tagBg: tag ? getComputedStyle(tag).backgroundColor : null, restartedTo: s.dataset.id, chip: (() => { const c = document.getElementById('bmnInstallChip'); return c ? getComputedStyle(c).display : 'absent'; })() }; });
  check('new front layer active', vis.front, JSON.stringify(vis));
  check('action icons sit on the video (no glass plate)', /rgba\(0, 0, 0, 0\)/.test(vis.bg) && vis.bf === 'none', vis.bg + ' ' + vis.bf);
  check('time label hidden unless scrubbing', vis.timeOpacity === '0', vis.timeOpacity);
  check('hashtags are inline text, not pills', !vis.tagBg || /rgba\(0, 0, 0, 0\)/.test(vis.tagBg), vis.tagBg);
  check('"Watch from the start" returns to the first post', String(vis.restartedTo).startsWith('p0000000-0000-4000-8000-000000000001'), vis.restartedTo);
  check('install chip is not drawn over the feed', vis.chip === 'none' || vis.chip === 'absent', vis.chip);
  await p.screenshot({ path: OUT + '/' + TAG + '-feed2.png' });

  check('no page errors', u.errs.length === 0, u.errs.slice(0, 3).join(' || '));
  console.log(JSON.stringify(summary()));
  await close();
})().catch(async e => { console.error(e); await close(); process.exit(1); });
