/* Scattered For You order, watch history, continue watching, loop control, saved sounds, settings entries. Chromium EMULATION (iPhone UA), TEST ONLY. */
const { newUser, check, sleep, summary } = require('../lib.js');
const { seedMessages, U } = require('./msg_seed.js');
(async () => {
  await seedMessages({ long: 0 });
  const u = await newUser(U.A, { settle: 3500, theme: 'dark', scheme: 'dark' }); const p = u.p;
  /* ---- scatter ---- */
  const sc = await p.evaluate(async () => {
    const order = () => [...document.querySelectorAll('#lgtt .lgtt-slide')].map(s => s._post && String(s._post.id).split('~')[0]).filter(Boolean);
    const out = { n: 0, same: true, a: [], b: [] };
    window.__bmnFeedSeed = 'seed-one'; window.LGTT.setFeedMode('fyp'); await new Promise(r => setTimeout(r, 700)); out.a = order();
    window.__bmnFeedSeed = 'seed-two'; window.LGTT.setFeedMode('fyp'); await new Promise(r => setTimeout(r, 700)); out.b = order();
    window.__bmnFeedSeed = 'seed-one'; window.LGTT.setFeedMode('fyp'); await new Promise(r => setTimeout(r, 700)); out.c = order();
    return out;
  });
  check('For You has several real videos to mix', sc.a.length >= 3, String(sc.a.length));
  check('a different visit (new seed) gives a different order', JSON.stringify(sc.a) !== JSON.stringify(sc.b) || sc.a.length < 4, JSON.stringify(sc.a) + ' vs ' + JSON.stringify(sc.b));
  check('the same visit keeps the same order (no jumping)', JSON.stringify(sc.a) === JSON.stringify(sc.c), JSON.stringify(sc.a) + ' vs ' + JSON.stringify(sc.c));
  /* ---- history / resume ---- */
  const r = await p.evaluate(async () => {
    const out = {}; const X = window.BMNVX; localStorage.removeItem('bmn.vx.v1.' + ((window.bmnSession && window.bmnSession.user && window.bmnSession.user.id) || 'guest')); X._db().hist = []; X._db().pos = {};
    const mk = (dur) => { const v = document.createElement('video'); let t = 0; Object.defineProperty(v, 'currentTime', { get: () => t, set: x => { t = x; } }); Object.defineProperty(v, 'duration', { value: dur }); Object.defineProperty(v, 'readyState', { value: 4 }); return v; };
    const post = (id, cap) => ({ id, cap, src: 'x.mp4' }), usr = { name: 'Ada', handle: 'ada' };
    const act = (v, id) => document.dispatchEvent(new CustomEvent('bmn:feed-active', { detail: { post: post(id, 'Cap ' + id), vid: v, user: usr } }));
    const leave = v => document.dispatchEvent(new CustomEvent('bmn:feed-leave', { detail: { vid: v } }));
    const v1 = mk(120); act(v1, 'p1'); v1.currentTime = 1; v1.dispatchEvent(new Event('timeupdate')); out.early = X._db().hist.length;
    v1.currentTime = 70; v1.dispatchEvent(new Event('timeupdate')); out.afterPlay = X._db().hist.map(h => h.id); leave(v1); out.pos = X._db().pos.p1 && X._db().pos.p1.t;
    const v2 = mk(120); act(v2, 'p1'); out.resumed = v2.currentTime;
    const s1 = mk(30); act(s1, 'p2'); s1.currentTime = 20; s1.dispatchEvent(new Event('timeupdate')); leave(s1); out.shortPos = X._db().pos.p2 || null; out.hist2 = X._db().hist.map(h => h.id);
    out.watched = X.watched('p1') && X.watched('p2~3') && !X.watched('zz');
    window.LGTT.setSetting('pauseHistory', true); const v3 = mk(10); act(v3, 'p3'); v3.currentTime = 5; v3.dispatchEvent(new Event('timeupdate')); out.paused = X._db().hist.map(h => h.id).includes('p3'); window.LGTT.setSetting('pauseHistory', false);
    const fake = document.createElement('div'); const lv = document.createElement('video'); fake.appendChild(lv); lv.loop = true; const items = X.menuItems(fake, post('p1', 'c')); out.menu = items.map(i => i.label); items[0].fn(); out.loopAfter = lv.loop;
    return out;
  });
  check('a video is not in history after 1 second', r.early === 0, String(r.early));
  check('after 2+ seconds it is in watch history', JSON.stringify(r.afterPlay) === '["p1"]', JSON.stringify(r.afterPlay));
  check('a long video remembers where it stopped', r.pos === 70, String(r.pos));
  check('opening it again continues from there', r.resumed === 70, String(r.resumed));
  check('short videos never resume', r.shortPos === null, JSON.stringify(r.shortPos));
  check('history lists both, newest first', JSON.stringify(r.hist2) === '["p2","p1"]', JSON.stringify(r.hist2));
  check('watched() knows batch ids too', r.watched === true);
  check('Pause watch history stops new entries', r.paused === false);
  check('quick menu has Loop and Save sound', /Loop this video/.test(r.menu[0]) && /sound/i.test(r.menu[r.menu.length - 1]) && r.menu.every(l => /^(Loop this video|Chapters|Add to playlist or series|Save to collection|Save sound|Remove saved sound)/.test(l))  /* the playlist item appears only once the tables exist (the fixture has them) */, JSON.stringify(r.menu));
  check('Loop item turns looping off', r.loopAfter === false, String(r.loopAfter));
  /* ---- sheets ---- */
  const sh = await p.evaluate(async () => {
    const X = window.BMNVX, out = {}; X.openHistory(); await new Promise(r => setTimeout(r, 400));
    out.histRows = document.querySelectorAll('.vx-sheet .vx-row').length; out.contSec = /Continue watching/.test(document.querySelector('.vx-sheet').textContent);
    const z = getComputedStyle(document.querySelector('.vx-scrim')).zIndex; out.z = +z;
    { const sh = document.querySelector('.vx-sheet'), r = sh.getBoundingClientRect(), top = document.elementFromPoint(r.left + r.width / 2, r.top + Math.min(60, r.height / 2)); out.seen = r.width > 200 && r.height > 100 && !!(top && top.closest('.vx-scrim')); out.disp = getComputedStyle(document.querySelector('.vx-scrim')).display; }
    document.querySelector('[data-vx="clear"]').click(); await new Promise(r => setTimeout(r, 200)); out.cleared = /Videos you watch will show up here/.test(document.querySelector('.vx-sheet').textContent) && X._db().hist.length === 0;
    X._close(); await new Promise(r => setTimeout(r, 400));
    X.openSound({ id: 's9', cap: 'Song', src: 'x.mp4' }, { name: 'Bo', handle: 'bo' }); await new Promise(r => setTimeout(r, 300));
    document.querySelector('[data-vx="save"]').click(); await new Promise(r => setTimeout(r, 100)); out.saved = X._db().sounds.map(s => s.id);
    X._close(); await new Promise(r => setTimeout(r, 400)); X.openSounds(); await new Promise(r => setTimeout(r, 300)); out.soundRows = document.querySelectorAll('.vx-sheet .vx-row').length;
    document.querySelector('[data-vx="rm"]').click(); await new Promise(r => setTimeout(r, 200)); out.left = X._db().sounds.length; X._close();
    return out;
  });
  check('history sheet shows the watched videos', sh.histRows >= 3, String(sh.histRows));
  check('history sheet is REALLY on screen and on top (not hidden by the community-app rule)', sh.seen === true, String(sh.disp));
  check('history sheet is above the app', sh.z >= 2147483000, String(sh.z));
  check('Clear watch history empties it', sh.cleared === true);
  check('Save sound keeps the sound', JSON.stringify(sh.saved) === '["s9"]', JSON.stringify(sh.saved));
  check('Saved sounds lists it and it can be removed', sh.soundRows >= 1 && sh.left === 0, JSON.stringify(sh));
  /* ---- settings ---- */
  const st = await p.evaluate(async () => { window.LGTT.openSettings(); await new Promise(r => setTimeout(r, 900)); const t = document.querySelector('.bs-tile[data-area="content"]'); if (!t) return { tile: false }; t.click(); await new Promise(r => setTimeout(r, 700)); const tx = document.querySelector('#lgttSettings').textContent; return { tile: true, hist: /Watch history/.test(tx), pause: /Pause watch history/.test(tx), snd: /Saved sounds/.test(tx) }; });
  check('Settings → Content has Watch history, Pause watch history and Saved sounds', st.tile && st.hist && st.pause && st.snd, JSON.stringify(st));
  /* ---- the Settings rows themselves open the sheets (this was broken: the sheet was created but hidden) ---- */
  const touch = (cdp, type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] });
  const cdp = await u.ctx.newCDPSession(p);
  await p.evaluate(async () => { window.LGTT.openSettings(); await new Promise(r => setTimeout(r, 800)); document.querySelector('#lgttSetBody .bs-tile[data-area="content"]').click(); await new Promise(r => setTimeout(r, 500)); });
  for (const id of ['vx-history', 'vx-sounds']) {
    const c = await p.evaluate(id => { const e = document.querySelector('#lgttSetBody [data-link="' + id + '"]'); e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, id);
    await touch(cdp, 'touchStart', c.x, c.y); await sleep(60); await touch(cdp, 'touchEnd'); await sleep(900);
    const vis = await p.evaluate(() => { const sh = document.querySelector('.vx-sheet'); if (!sh) return false; const r = sh.getBoundingClientRect(), top = document.elementFromPoint(r.left + r.width / 2, r.top + Math.min(60, r.height / 2)); return r.width > 200 && r.height > 100 && !!(top && top.closest('.vx-scrim')); });
    check('Settings row "' + id + '" opens a visible sheet when tapped with a finger', vis === true);
    await p.evaluate(() => window.BMNVX._close()); await sleep(400);
  }
  await u.ctx.close(); summary(); process.exit(0);
})();
