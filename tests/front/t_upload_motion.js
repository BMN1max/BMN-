/* Uploader repair + iOS 26 style open/close motion + Quick Glass + hidden-surface performance — Chromium EMULATION only.
 * iPhone 14 / Pixel 7 / desktop device profiles are Playwright emulation (Chromium engine), NOT real Safari or a real Android phone.
 * The camera is a canvas.captureStream() stand-in. Upload/R2 and post insert are stubbed at the page edge (nothing is faked as "published").
 * What this cannot show: the genuine iOS Safari file-picker sheet, real Liquid Glass refraction, real frame pacing on a phone. See the doc. */
const path = require('path');
const { newUser, check, sleep, summary, U } = require('../lib.js');
const MEDIA = process.env.MEDIA_DIR || '/tmp/media';
const F = n => path.join(MEDIA, n);
const DEVICE = process.env.DEVICE || 'iphone';
const T = DEVICE + ' ';

const vis = (p, sel) => p.evaluate(s => { const e = document.querySelector(s); if (!e) return false; const r = e.getBoundingClientRect(), c = getComputedStyle(e); return r.width > 0 && r.height > 0 && c.display !== 'none' && c.visibility !== 'hidden' && !e.hidden; }, sel);
const st = p => p.evaluate(() => { const S = window.bmnStudio.state(), R = document.getElementById('bmnStudio'); return { n: S.clips.length, kinds: S.clips.map(c => S.assets[c.a].kind), step: R && R.dataset.step, open: !!(R && R.classList.contains('open')) }; });
const reelsOpen = p => p.evaluate(() => document.documentElement.classList.contains('lgtt-open'));
const studioOpen = p => p.evaluate(() => { const R = document.getElementById('bmnStudio'); return !!(R && R.classList.contains('open')); });
const camPresent = p => p.evaluate(() => { const c = document.getElementById('bmnCam'); return !!(c && !c.dataset.closing); });
const settled = async (p, ms) => { const t0 = Date.now(); while (Date.now() - t0 < (ms || 3000)) { if (await p.evaluate(() => !window.BMNMotion || window.BMNMotion.running() === 0)) return true; await sleep(100); } return false; };
const clean = p => p.evaluate(() => {
  const bad = [];
  if (document.querySelector('.bmn-mo-rim')) bad.push('rim left over');
  document.querySelectorAll('.lgtt-sheet,.lgtt-modal-card,.lgtt-menu,#bmnStudio,#bmnCam').forEach(n => {
    const s = n.style; if (s.animation && s.animation !== 'none') bad.push(n.className + ' animation:' + s.animation);
    if (s.transformOrigin) bad.push((n.id || n.className) + ' transform-origin:' + s.transformOrigin);
  });
  return bad;
});
/* Real pointer tap at the button's centre. On the iPhone tier the glass nav sits over the dock, so this proves the tap path a finger takes. */
const dockCreate = async p => { const r = await p.evaluate(() => { const b = document.querySelector('#lgttDock [data-dock="create"]').getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; }); await p.mouse.click(r.x, r.y); await sleep(1200); };
const toEditor = async p => { await p.evaluate(() => document.querySelector('#bmnStudio [data-act="toedit"]').click()); await sleep(1800); };
const openCreate = async p => { await p.evaluate(() => window.LGTT.openCreate()); await sleep(900); };
/* closes the top layer the way a finger does: a tap on the scrim, only while a layer is actually open */
const topLayer = p => p.evaluate(() => !!document.querySelector('.lgtt-sheet.is-open'));
const pressClose = async p => { if (await topLayer(p)) await p.evaluate(() => document.getElementById('lgttScrim').click()); };
const closeCreate = async p => { await pressClose(p); await sleep(700); };
const clickUpload = async p => { const [fc] = await Promise.all([p.waitForEvent('filechooser', { timeout: 4000 }).catch(() => null), p.click('[data-create="upload"]')]); await sleep(800); return fc; };
async function closeStudio(p) {
  for (let i = 0; i < 4; i++) {
    if (!(await studioOpen(p))) return;
    await p.evaluate(() => { const R = document.getElementById('bmnStudio'); const b = R.querySelector('.st-select [data-act="close"]') || R.querySelector('[data-act="dr-back"],[data-act="toselect"],[data-act="toedit2"]'); if (b) b.click(); });
    await sleep(500);
    await p.evaluate(() => { const d = document.querySelector('#bmnStudio [data-dlg].open [data-d="yes"]'); if (d) d.click(); });
    await sleep(700);
  }
}

(async () => {
  const u = await newUser(U.A, { settle: 3000, theme: 'dark', scheme: 'dark', device: DEVICE }); const p = u.p;
  await p.evaluate(() => {
    window.__stops = 0; window.__gumN = 0;
    navigator.mediaDevices.getUserMedia = async () => {
      window.__gumN++;
      const cv = document.createElement('canvas'); cv.width = 640; cv.height = 480; const x = cv.getContext('2d'); let n = 0;
      const iv = setInterval(() => { n++; x.fillStyle = 'hsl(' + (n * 5 % 360) + ',70%,50%)'; x.fillRect(0, 0, 640, 480); }, 33);
      const s = cv.captureStream(30); s.getTracks().forEach(t => { const o = t.stop.bind(t); t.stop = () => { window.__stops++; clearInterval(iv); o(); }; }); return s;
    };
    window.bmnInsertPost = async () => ({ data: [{ id: 1 }], error: null });
    window.uploadCommunityFile = async (f, folder, cb) => { cb && cb(100); return 'storage:test/' + folder + '/' + f.name; };
    window.loadCommunityPosts = async () => { };
  });
  const errs0 = u.errs.length;

  // ---- A. the Upload button opens the uploader (the reported bug)
  check(T + 'A0: motion module + uploader API loaded', await p.evaluate(() => !!(window.BMNMotion && window.bmnStudio && window.bmnStudio.openUploader)));
  await openCreate(p);
  check(T + 'A1: Create sheet shows "Upload an edit"', await vis(p, '[data-create="upload"]'));
  const fc = await clickUpload(p);
  check(T + 'A2: tapping Upload opens the media picker immediately (file chooser fired from the tap)', !!fc);
  check(T + 'A3: Upload does NOT open the camera', !(await camPresent(p)));
  check(T + 'A4: BMN uploader (Studio) is open on the media step', await studioOpen(p) && (await st(p)).step === 'select', JSON.stringify(await st(p)));
  check(T + 'A5: chooser accepts photos and videos, multiple', await p.evaluate(() => { const i = document.querySelector('#bmnStudio [data-in="lib"]'); return !!i && /image/.test(i.accept) && /video/.test(i.accept) && i.multiple; }));

  // ---- B. cancel keeps the uploader alive; selection continues into the editor
  check(T + 'B1: cancelling the picker leaves a working uploader (no frozen overlay)', await studioOpen(p) && !(await p.evaluate(() => document.getElementById('bmnStudio').classList.contains('busy'))));
  const [fcB] = await Promise.all([p.waitForEvent('filechooser', { timeout: 4000 }).catch(() => null), p.evaluate(() => document.querySelector('#bmnStudio [data-pick="img"]').click())]);
  check(T + 'B2: Photo tile re-opens the picker after a cancel', !!fcB);
  if (fcB) { await fcB.setFiles([F('photo1.png')]); await sleep(2500); }
  let s = await st(p);
  check(T + 'B3a: photo selected -> one image clip in the uploader', s.n === 1 && s.kinds[0] === 'image', JSON.stringify(s));
  await toEditor(p); s = await st(p);
  check(T + 'B3: Next continues into the BMN editor with that image', s.n === 1 && s.kinds[0] === 'image' && s.step === 'edit', JSON.stringify(s));
  await closeStudio(p);
  check(T + 'B4: discarding closes the uploader', !(await studioOpen(p)));
  await openCreate(p);
  const fcV = await clickUpload(p);
  check(T + 'B5: second Upload tap also opens the picker', !!fcV);
  if (fcV) { await fcV.setFiles([F('clip1.webm')]); await sleep(3500); }
  s = await st(p);
  check(T + 'B6a: video selected -> one video clip in the uploader', s.n === 1 && s.kinds[0] === 'video', JSON.stringify(s));
  await toEditor(p); s = await st(p);
  check(T + 'B6: Next continues into the BMN editor with that video', s.n === 1 && s.kinds[0] === 'video' && s.step === 'edit', JSON.stringify(s));
  await closeStudio(p); await sleep(300);

  // ---- C. close / back
  await openCreate(p); await clickUpload(p);
  await p.evaluate(() => document.querySelector('#bmnStudio .st-select [data-act="close"]').click()); await sleep(900);
  check(T + 'C1: Close button closes the uploader', !(await studioOpen(p)));
  check(T + 'C1b: closing the uploader returns to Reels (the overlay behind it is not closed)', await reelsOpen(p));
  check(T + 'C2: after Close the page is interactive (no dead overlay)', await p.evaluate(() => { const e = document.elementFromPoint(innerWidth / 2, innerHeight - 40); return !!e && !e.closest('#bmnStudio'); }));
  await p.evaluate(() => window.bmnStudio.openUploader()); await sleep(900);
  await p.evaluate(() => history.back()); await sleep(1000);
  check(T + 'C3: system Back closes the uploader', !(await studioOpen(p)));
  check(T + 'C3b: system Back from the uploader leaves Reels open', await reelsOpen(p));
  await closeStudio(p); await closeCreate(p);

  // ---- D. Upload and Create stay independent
  await dockCreate(p);
  check(T + 'D1: dock Create opens the camera first', await camPresent(p) && !(await studioOpen(p)));
  await p.evaluate(() => document.querySelector('#bmnCam [data-x]').click()); await sleep(900);
  check(T + 'D2: closing the camera leaves no camera and no Studio', !(await camPresent(p)) && !(await studioOpen(p)) && !(await vis(p, '#bmnCam')));
  await openCreate(p);
  const fcD = await clickUpload(p);
  check(T + 'D3: Upload after Create still opens the picker, not the camera', !!fcD && !(await camPresent(p)) && await studioOpen(p));
  await closeStudio(p); await closeCreate(p);
  await dockCreate(p);
  check(T + 'D4: Create after Upload still opens the camera', await camPresent(p));
  await p.evaluate(() => document.querySelector('#bmnCam [data-x]').click()); await sleep(900);
  await openCreate(p);
  let nFc = 0; const cnt = () => nFc++; p.on('filechooser', cnt);
  await p.evaluate(() => { const b = document.querySelector('[data-create="upload"]'); b.click(); b.click(); });
  await sleep(1500); p.off('filechooser', cnt);
  check(T + 'D5: double tap on Upload opens a single chooser', nFc === 1, 'choosers=' + nFc);
  check(T + 'D6: double tap leaves exactly one Studio root and no camera', await p.evaluate(() => document.querySelectorAll('#bmnStudio').length === 1 && !document.getElementById('bmnCam')));
  await closeStudio(p); await closeCreate(p);

  // ---- E. open / close animations complete and clean up
  await settled(p, 2000);
  const before = await p.evaluate(() => ({ e: BMNMotion.stats.entered, x: BMNMotion.stats.exited }));
  await p.evaluate(() => window.LGTT.openCreate()); await sleep(80);
  check(T + 'E1: sheet animation is running shortly after open', await p.evaluate(() => BMNMotion.running() > 0));
  check(T + 'E2: open animation completes', await settled(p, 3000));
  const last = await p.evaluate(() => BMNMotion.stats.last);
  check(T + 'E3: sheet open used a sampled spring (' + (last && last.mode) + ', ' + (last && last.frames) + ' frames)', !!last && last.dir === 'in' && (DEVICE === 'android' ? last.mode === 'lite' : last.mode === 'full'), JSON.stringify(last));
  check(T + 'E4: nothing left behind after open', (await clean(p)).length === 0, JSON.stringify(await clean(p)));
  await pressClose(p); await sleep(100);
  check(T + 'E5: close is an animation, not a snap', await p.evaluate(() => BMNMotion.running() > 0));
  check(T + 'E6: close animation completes', await settled(p, 3000));
  await sleep(200);
  check(T + 'E7: closed sheet is fully hidden, inline styles cleaned', await p.evaluate(() => !document.querySelector('.lgtt-sheet.is-open')) && (await clean(p)).length === 0, JSON.stringify(await clean(p)));
  const after = await p.evaluate(() => ({ e: BMNMotion.stats.entered, x: BMNMotion.stats.exited }));
  check(T + 'E8: counters advanced (entered +' + (after.e - before.e) + ', exited +' + (after.x - before.x) + ')', after.e > before.e && after.x > before.x);
  await dockCreate(p); await sleep(100);
  const camLast = await p.evaluate(() => BMNMotion.stats.last);
  check(T + 'E9: camera expands from the dock Create control (origin tracked)', !!camLast && camLast.dir === 'in' && camLast.kind === 'over' && camLast.origin === true, JSON.stringify(camLast));
  await settled(p, 3000);
  await p.evaluate(() => document.querySelector('#bmnCam [data-x]').click()); await sleep(100);
  check(T + 'E10: camera pull-back is animated (still mounted shortly after Close)', await p.evaluate(() => !!document.getElementById('bmnCam') && BMNMotion.running() > 0));
  await settled(p, 3000); await sleep(300);
  check(T + 'E11: camera removed from the DOM after the exit animation', !(await p.evaluate(() => !!document.getElementById('bmnCam'))));
  check(T + 'E12: no leftovers after camera', (await clean(p)).length === 0, JSON.stringify(await clean(p)));

  // ---- F. camera stream release
  const stops0 = await p.evaluate(() => window.__stops), gum0 = await p.evaluate(() => window.__gumN);
  await dockCreate(p); await sleep(700);
  const gotStream = await p.evaluate(() => { const v = document.querySelector('#bmnCam video.bmn-cam-v'); return !!(v && v.srcObject); });
  await p.evaluate(() => document.querySelector('#bmnCam [data-x]').click());
  const stopsImmediate = await p.evaluate(() => window.__stops);
  check(T + 'F1: camera opened a live stream', gotStream && (await p.evaluate(() => window.__gumN)) > gum0);
  check(T + 'F2: tracks are stopped the moment Close is tapped (before the exit animation ends)', stopsImmediate > stops0, stops0 + ' -> ' + stopsImmediate);
  await settled(p, 3000); await sleep(300);
  check(T + 'F3: preview element gone with its stream', await p.evaluate(() => !document.querySelector('#bmnCam video.bmn-cam-v')));
  await dockCreate(p); await sleep(600); const stops1 = await p.evaluate(() => window.__stops);
  await p.setInputFiles('#bmnCam .bmn-cam-bot input', [F('photo1.png')]); await sleep(2500);
  check(T + 'F4: choosing from the camera library hands off to the editor and releases the stream', (await p.evaluate(() => window.__stops)) > stops1 && !(await camPresent(p)) && await studioOpen(p));
  await closeStudio(p); await sleep(300);

  // ---- G. reduced motion
  await p.emulateMedia({ reducedMotion: 'reduce' });
  check(T + 'G1: reduced-motion switches motion to the fade mode', await p.evaluate(() => BMNMotion.mode() === 'fade'));
  await p.evaluate(() => window.LGTT.openCreate()); await sleep(40);
  const rm = await p.evaluate(() => { const kf = document.getAnimations().filter(a => { const t = a.effect && a.effect.target; return t && t.id === 'lgttCreate'; }).flatMap(a => { try { return a.effect.getKeyframes(); } catch (_) { return []; } }); return { props: [...new Set(kf.flatMap(k => Object.keys(k)))].filter(k => !['offset', 'easing', 'composite', 'computedOffset'].includes(k)), last: BMNMotion.stats.last }; });
  check(T + 'G2: reduced-motion animates opacity only (' + rm.props.join(',') + ')', !!rm.last && rm.last.mode === 'fade' && !rm.props.some(k => /transform|translate|scale/.test(k)), JSON.stringify(rm));
  await settled(p, 2000);
  check(T + 'G3: reduced-motion: no edge-light rim element', await p.evaluate(() => !document.querySelector('.bmn-mo-rim')));
  await closeCreate(p);
  await p.emulateMedia({ reducedMotion: 'no-preference' });
  await sleep(300);

  // ---- H. Quick Glass tiers
  const g = await p.evaluate(() => ({ tier: window.__bmnGlassTier, glass: document.querySelectorAll('.lg-glass').length, android: document.documentElement.classList.contains('bmn-android') }));
  const rimHidden = await p.evaluate(() => { const r = document.createElement('i'); r.className = 'bmn-mo-rim'; document.body.appendChild(r); const d = getComputedStyle(r).display; r.remove(); return d === 'none'; });
  if (DEVICE === 'iphone') {
    check(T + 'H1: iPhone runs the Quick Glass (ios) tier with the glass engine active', g.tier === 'ios' && g.glass > 10 && !g.android, JSON.stringify(g));
    check(T + 'H2: iPhone motion uses the full spring profile', await p.evaluate(() => BMNMotion.mode() === 'full'));
  } else if (DEVICE === 'android') {
    check(T + 'H1: Android stays on the lightweight (lite) glass, no engine elements', g.tier === 'lite' && g.glass === 0 && g.android, JSON.stringify(g));
    check(T + 'H2: Android motion is lite and the edge-light rim stays off', await p.evaluate(() => BMNMotion.mode() === 'lite') && rimHidden);
  } else {
    check(T + 'H1: desktop keeps its existing glass profile (' + g.tier + ')', ['desktop', 'lite', 'ios'].includes(g.tier) && !g.android, JSON.stringify(g));
    check(T + 'H2: desktop animation mode is valid', await p.evaluate(() => ['full', 'lite', 'fade'].includes(BMNMotion.mode())));
  }

  // ---- I. hidden-surface performance
  const anim = () => p.evaluate(() => document.getAnimations().filter(a => a.playState === 'running' && /lgttAmb|lgttDrift/.test(a.animationName || '')).length);
  const idleRunning = await anim();
  await dockCreate(p); await sleep(900);
  const underCam = await anim();
  check(T + 'I1: ambient loops are paused while the camera covers the app (' + idleRunning + ' -> ' + underCam + ')', underCam === 0);
  await p.evaluate(() => document.querySelector('#bmnCam [data-x]').click()); await sleep(900);
  await p.evaluate(() => window.bmnStudio.openUploader()); await sleep(1200);
  const underStudio = await anim();
  check(T + 'I2: ambient loops are paused while the Studio covers the app (' + underStudio + ' running)', underStudio === 0);
  await closeStudio(p); await sleep(500);
  const rafIdle = await p.evaluate(async () => { let n = 0; const o = window.requestAnimationFrame; window.requestAnimationFrame = f => { n++; return o.call(window, f); }; await new Promise(r => setTimeout(r, 2000)); window.requestAnimationFrame = o; return n; });
  check(T + 'I3: idle app does little rAF work (' + rafIdle + ' calls / 2 s)', rafIdle <= 130, String(rafIdle));
  check(T + 'I4: no motion animation left running when idle', await settled(p, 2000));
  check(T + 'I5: dock still tappable afterwards', await p.evaluate(() => { const b = document.querySelector('#lgttDock [data-dock="create"]'); const r = b.getBoundingClientRect(); const e = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return !!e && (e === b || b.contains(e) || !!e.closest('[data-bmn-glass-host]')); }));

  // ---- J. rapid use + error sweep
  await p.evaluate(() => { for (let i = 0; i < 5; i++) window.LGTT.openCreate(); }); await sleep(900);
  for (let i = 0; i < 4; i++) { await pressClose(p); await sleep(60); } await sleep(900);
  check(T + 'J1: rapid open/close x5 leaves at most one layer open', await p.evaluate(() => document.querySelectorAll('.lgtt-sheet.is-open').length <= 1));
  await closeCreate(p);
  check(T + 'J2: no page errors during the whole run', u.errs.length === errs0, u.errs.slice(errs0).join(' || '));
  check(T + 'J3: no leftover camera/Studio open', !(await camPresent(p)) && !(await studioOpen(p)));
  await u.ctx.close();
  summary(); process.exit(0);
})().catch(e => { console.error('TEST CRASH', e); process.exit(1); });
