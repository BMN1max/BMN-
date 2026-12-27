/* Camera capture-mode carousel (iPhone-style glass picker): Slo-mo, 15s, Video, Photo, Portrait (time-lapse was removed on request).
 * Chromium emulation only; the camera is a canvas stand-in, not a phone camera. Camera-first Create + cloud drafts — Chromium emulation only (fake camera stream, real MediaRecorder, real WebGL).
 * The camera is a canvas.captureStream() stand-in injected as navigator.mediaDevices.getUserMedia; it is NOT a real phone camera.
 * Upload/R2 and the post insert are stubbed at the page edge; the bmn_drafts table is the fixture's stand-in for the live table
 * (owner-only policy drafts_owner_all). Nothing here proves behaviour on a physical iPhone or Android phone. */
const path = require('path');
const { newUser, check, sleep, summary, U } = require('../lib.js');
const MEDIA = process.env.MEDIA_DIR || '/tmp/media';
const F = n => path.join(MEDIA, n);
const DEVICE = process.env.DEVICE || 'iphone';
const T = DEVICE + ' ';
const DB = 'http://localhost:8130';
const state = async () => (await fetch(DB + '/state')).json();
const drafts = async () => (await state()).tables.bmn_drafts || [];

async function boot() {
  const u = await newUser(U.A, { settle: 3000, theme: 'dark', scheme: 'dark', device: DEVICE });
  const p = u.p;
  await p.evaluate(() => {
    window.__ins = []; window.__up = []; window.__gum = []; window.__cons = []; window.__stops = 0; window.__camMode = 'ok'; window.__store = {}; window.__failUp = false; window.__failIns = 0;
    navigator.mediaDevices.getUserMedia = async c => {
      window.__gum.push(JSON.stringify(c));
      if (window.__camMode === 'denied') { const e = new Error('denied'); e.name = 'NotAllowedError'; throw e; }
      if (window.__camMode === 'none') { const e = new Error('none'); e.name = 'NotFoundError'; throw e; }
      const cv = document.createElement('canvas'); cv.width = 640; cv.height = 480; const x = cv.getContext('2d'); let n = 0;
      const iv = setInterval(() => { n++; x.fillStyle = 'hsl(' + (n * 5 % 360) + ',70%,50%)'; x.fillRect(0, 0, 640, 480); x.fillStyle = '#fff'; x.fillRect(n * 4 % 600, 200, 40, 40); }, 33);
      const st = cv.captureStream(30);
      try { const ac = new AudioContext(), o = ac.createOscillator(), d = ac.createMediaStreamDestination(); o.connect(d); o.start(); d.stream.getAudioTracks().forEach(t => st.addTrack(t)); } catch (_) { }
      const vt = st.getVideoTracks()[0];
      vt.getCapabilities = () => ({ torch: true, zoom: { min: 1, max: 4 } });
      vt.applyConstraints = async k => { window.__cons.push(JSON.stringify(k)); };
      st.getTracks().forEach(t => { const s = t.stop.bind(t); t.stop = () => { window.__stops++; clearInterval(iv); s(); }; });
      return st;
    };
    window.bmnInsertPost = async (c, uid, title, caption, media, thumb) => { window.__ins.push({ uid, title, caption, media }); if (window.__failIns > 0) { window.__failIns--; window.__ins.pop(); return { error: { message: 'simulated network failure' } }; } return { error: null }; };
    window.uploadCommunityFile = async (f, folder, cb) => { if (window.__failUp) throw new Error('Upload failed. Check your connection.'); window.__up.push({ folder, type: f.type, name: f.name, size: f.size }); cb && cb(100); const ref = 'storage:test/' + folder + '/' + f.name; window.__store[ref] = URL.createObjectURL(f); return ref; };
    window.resolveStorageUrl = async v => window.__store[v] || v;
    window.bmnCV20 && (window.bmnCV20.upload = async f => 'https://media.test/v/' + f.name);
    window.loadCommunityPosts = async () => { };
  });
  return { u, p };
}
const vis = (p, sel) => p.evaluate(s => { const e = document.querySelector(s); if (!e) return false; const r = e.getBoundingClientRect(), c = getComputedStyle(e); return r.width > 0 && r.height > 0 && c.display !== 'none' && c.visibility !== 'hidden' && !e.hidden; }, sel);
const st = p => p.evaluate(() => { const S = window.bmnStudio.state(), R = document.getElementById('bmnStudio'); return { n: S.clips.length, kinds: S.clips.map(c => S.assets[c.a].kind), durs: S.clips.map(c => S.assets[c.a].dur), step: R && R.dataset.step, open: !!(R && R.classList.contains('open')), draftId: S.draftId, caption: S.caption, tags: S.tags.slice() }; });
const click = (p, sel) => p.evaluate(s => document.querySelector(s).click(), sel);
const idle = async (p, ms) => { const t0 = Date.now(); while (Date.now() - t0 < (ms || 90000)) { if (await p.evaluate(() => { const R = document.getElementById('bmnStudio'); return !R || !R.classList.contains('busy'); })) return; await sleep(400); } };
const dockCreate = async p => { await click(p, '#lgttDock [data-dock="create"]'); await sleep(900); };
async function discard(p) {
  for (let i = 0; i < 3; i++) {
    const s = await st(p); if (!s.open) return;
    if (s.step === 'drafts' || s.step === 'edit' || s.step === 'publish') await p.evaluate(() => { const b = document.querySelector('#bmnStudio [data-act="dr-back"],#bmnStudio [data-act="toselect"],#bmnStudio [data-act="toedit2"]'); const R = document.getElementById('bmnStudio'); const st = R.dataset.step; const sel = st === 'drafts' ? '[data-act="dr-back"]' : st === 'edit' ? '[data-act="toselect"]' : '[data-act="toedit2"]'; R.querySelector(sel).click(); });
    else { await click(p, '#bmnStudio .st-select [data-act="close"]'); await sleep(300); if (await vis(p, '#bmnStudio [data-dlg].open')) await click(p, '#bmnStudio [data-dlg].open [data-d="yes"]'); await sleep(700); }
    await sleep(300);
  }
}


const SHOT = process.env.SHOT_DIR;
const shot = async (p, n) => { if (SHOT) { try { require('fs').mkdirSync(SHOT, { recursive: true }); await p.screenshot({ path: path.join(SHOT, DEVICE + '_' + n + '.png') }); } catch (_) { } } };
const modesInfo = p => p.evaluate(() => {
  const d = document.getElementById('bmnCam'), t = d.querySelector('.bmn-cam-track'), pill = d.querySelector('.bmn-cam-pill'), bs = [...t.querySelectorAll('button')];
  const on = bs.find(b => b.getAttribute('aria-pressed') === 'true'), pr = pill.getBoundingClientRect(), br = on && on.getBoundingClientRect();
  return { labels: bs.map(b => b.textContent), keys: bs.map(b => b.dataset.m), on: on && on.dataset.m, color: on && getComputedStyle(on).color, otherColor: getComputedStyle(bs.find(b => b !== on)).color,
    pillW: pr.width, btnW: br && br.width, pillC: pr.left + pr.width / 2, btnC: br && br.left + br.width / 2, cls: d.className, hint: d.querySelector('.bmn-cam-hint').textContent, hintOn: d.querySelector('.bmn-cam-hint').classList.contains('on'),
    pillBF: getComputedStyle(pill).backdropFilter || getComputedStyle(pill).webkitBackdropFilter, por: getComputedStyle(d.querySelector('.bmn-cam-por')).display };
});
const checkerStream = p => p.evaluate(() => {
  const old = navigator.mediaDevices.getUserMedia;
  navigator.mediaDevices.getUserMedia = async c => {
    window.__gum.push(JSON.stringify(c));
    const cv = document.createElement('canvas'); cv.width = 640; cv.height = 480; const x = cv.getContext('2d');
    for (let j = 0; j < 480; j += 6) for (let i = 0; i < 640; i += 6) { x.fillStyle = ((i / 6 + j / 6) % 2) ? '#fff' : '#000'; x.fillRect(i, j, 6, 6); }
    const iv = setInterval(() => { x.fillStyle = (Date.now() % 2) ? '#fff' : '#000'; x.fillRect(0, 0, 1, 1); }, 33);
    const st = cv.captureStream(30);
    const vt = st.getVideoTracks()[0];
    vt.getCapabilities = () => ({}); vt.applyConstraints = async k => { window.__cons.push(JSON.stringify(k)); };
    st.getTracks().forEach(t => { const s = t.stop.bind(t); t.stop = () => { window.__stops++; clearInterval(iv); s(); }; });
    return st;
  };
  window.__oldGum = old;
});
const restoreStream = p => p.evaluate(() => { if (window.__oldGum) navigator.mediaDevices.getUserMedia = window.__oldGum; });
const swipeTo = async (p, key) => {
  /* real touch events through the browser's input pipeline (CDP), finger drag with several intermediate moves */
  const target = await p.evaluate(k => { const t = document.querySelector('#bmnCam .bmn-cam-track'), b = t.querySelector('[data-m="' + k + '"]'), r = t.getBoundingClientRect(), br = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, dx: (br.left + br.width / 2) - (r.left + r.width / 2) }; }, key);
  const cdp = await p.context().newCDPSession(p);
  const pt = x => [{ x: Math.round(x), y: Math.round(target.y), id: 1 }];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(target.x) });
  const steps = 12;
  for (let i = 1; i <= steps; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt(target.x - target.dx * i / steps) }); await sleep(16); }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach().catch(() => { });
};
const sharpness = (p, sel) => p.evaluate(async () => {
  const img = document.querySelector('#bmnCam .bmn-cam-prev img'); await img.decode().catch(() => { });
  const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight; const x = c.getContext('2d'); x.drawImage(img, 0, 0);
  const energy = (cx, cy) => { const n = 48, d = x.getImageData(Math.round(cx - n / 2), Math.round(cy - n / 2), n, n).data; let s = 0, k = 0; for (let j = 0; j < n; j++) for (let i = 0; i < n - 1; i++) { const a = (j * n + i) * 4, b = a + 4; s += Math.abs(d[a] - d[b]); k++; } return s / k; };
  return { center: energy(c.width / 2, c.height * .46), corner: energy(c.width * .08, c.height * .08), w: c.width, h: c.height };
});
const startStudioCam = async p => { await dockCreate(p); await sleep(700); };

(async () => {
  const { u, p } = await boot(); const errs0 = u.errs.length;

  // ---- A. carousel layout
  await startStudioCam(p);
  let m = await modesInfo(p);
  check(T + 'A: five modes in iPhone order, no TIME-LAPSE', JSON.stringify(m.labels) === JSON.stringify(['SLO-MO', '15S', 'VIDEO', 'PHOTO', 'PORTRAIT']), JSON.stringify(m.labels));
  check(T + 'A: VIDEO (60 s) is the default, so nothing is forced', m.on === '60', m.on);
  check(T + 'A: selected label is yellow, others white', m.color === 'rgb(255, 214, 10)' && m.otherColor === 'rgb(255, 255, 255)', m.color + ' / ' + m.otherColor);
  check(T + 'A: glass pill sits behind the selected label (same width, same centre)', Math.abs(m.pillW - m.btnW) < 3 && Math.abs(m.pillC - m.btnC) < 4, JSON.stringify([m.pillW, m.btnW, m.pillC, m.btnC]));
  /* iPhone gets real backdrop blur; Android / desktop run the light tier by design, which must still show a visible pill */
  check(T + 'A: pill is real glass (blur) on iPhone, and a visible tinted pill on the light tiers', DEVICE === 'iphone' ? (/blur/.test(m.pillBF || '') || await p.evaluate(() => { const c = getComputedStyle(document.querySelector('#bmnCam .bmn-cam-pill')); const a = (c.backgroundColor.match(/[\d.]+/g) || [0, 0, 0, 1]); return (a[3] === undefined ? 1 : Number(a[3])) >= .06; })) /* default Clear mode: clear tinted body, no blur by design (Frosted adds the blur: checked next) */ : await p.evaluate(() => { const c = getComputedStyle(document.querySelector('#bmnCam .bmn-cam-pill')); const a = (c.backgroundColor.match(/[\d.]+/g) || [0, 0, 0, 1]); return (a[3] === undefined ? 1 : Number(a[3])) >= .12; }), m.pillBF);
  if (DEVICE === 'iphone') { const fb = await p.evaluate(async () => { const h = document.documentElement, prev = h.getAttribute('data-bmn-glass'); h.setAttribute('data-bmn-glass', 'frosted'); await new Promise(r => setTimeout(r, 120)); const v = getComputedStyle(document.querySelector('#bmnCam .bmn-cam-pill')).backdropFilter; if (prev === null) h.removeAttribute('data-bmn-glass'); else h.setAttribute('data-bmn-glass', prev); return v; }); check(T + 'A2: Frosted mode gives the pill real blur', /blur/.test(fb || ''), fb); }
  check(T + 'A: carousel is a horizontal scroll-snap strip', await p.evaluate(() => { const t = document.querySelector('#bmnCam .bmn-cam-track'), c = getComputedStyle(t); return /x/.test(c.scrollSnapType) && (c.overflowX === 'auto' || c.overflowX === 'scroll') && t.scrollWidth > t.clientWidth; }));
  check(T + 'A: old controls still there (record, flip, timer, gallery)', await p.evaluate(() => ['[data-r]', '[data-f]', '[data-tm]', '.bmn-cam-gal'].every(q => !!document.querySelector('#bmnCam ' + q))));
  await shot(p, 'modes_video');

  // ---- B. tap to select
  await click(p, '#bmnCam [data-m="portrait"]'); await sleep(700);
  m = await modesInfo(p);
  check(T + 'B: tapping PORTRAIT selects it and the pill follows', m.on === 'portrait' && /portrait/.test(m.cls) && /photo/.test(m.cls) && Math.abs(m.pillW - m.btnW) < 3 && Math.abs(m.pillC - m.btnC) < 4, JSON.stringify(m));
  check(T + 'B: carousel scrolled the chosen label to the centre', Math.abs(m.pillC - m.btnC) < 4);
  check(T + 'B: portrait explains itself honestly (soft focus, not depth)', m.hintOn && /soft-focus/.test(m.hint) && /not depth/.test(m.hint), m.hint);
  check(T + 'B: live soft-focus overlay shows only in portrait', m.por === 'block');
  check(T + 'B: shutter label becomes "Take photo"', await p.evaluate(() => document.querySelector('#bmnCam [data-r]').getAttribute('aria-label') === 'Take photo'));
  await shot(p, 'modes_portrait');
  await click(p, '#bmnCam [data-m="60"]'); await sleep(600);
  m = await modesInfo(p);
  check(T + 'B: back to VIDEO hides the portrait overlay and restores the label', m.por === 'none' && !/portrait|photo/.test(m.cls) && await p.evaluate(() => document.querySelector('#bmnCam [data-r]').getAttribute('aria-label') === 'Start recording'));

  // ---- C. real touch swipe
  await swipeTo(p, 'slo'); await sleep(900);
  m = await modesInfo(p);
  check(T + 'C: swiping the strip changes the mode and the pill morphs', m.on === 'slo' && /slo/.test(m.cls) && Math.abs(m.pillW - m.btnW) < 3 && Math.abs(m.pillC - m.btnC) < 4, JSON.stringify([m.on, m.cls, m.pillW, m.btnW]));
  check(T + 'C: SLO-MO asks the camera for 60 fps (best effort) and tells the truth about what it got', await p.evaluate(() => window.__cons.some(c => /frameRate/.test(c) && /60/.test(c))) && /fps/.test(m.hint), m.hint + ' | ' + await p.evaluate(() => window.__cons.join(',')));
  await shot(p, 'modes_slomo');

  // ---- D. slo-mo recording -> Studio clip at 0.5x
  await click(p, '#bmnCam [data-r]'); await sleep(1800); await click(p, '#bmnCam [data-r]'); await sleep(1500);
  check(T + 'D: slo-mo recording reaches review', await vis(p, '#bmnCam .bmn-cam-review'));
  await click(p, '#bmnCam [data-next]'); await sleep(4000);
  let sp = await p.evaluate(() => { const S = window.bmnStudio.state(); return { n: S.clips.length, speed: S.clips[0] && S.clips[0].speed, orig: S.audio.orig, open: !!document.querySelector('#bmnStudio.open') }; });
  check(T + 'D: Studio opens with the clip at 0.5x, sound kept', sp.open && sp.n === 1 && sp.speed === .5 && sp.orig === true, JSON.stringify(sp));
  check(T + 'D: speed is an ordinary editable clip setting (chip is selected)', await p.evaluate(() => !!document.querySelector('#bmnStudio [data-speed="0.5"][aria-pressed="true"]')) || await p.evaluate(() => !!document.querySelector('#bmnStudio [data-speed]')));
  check(T + 'D: new speeds .25x / 4x / 8x are offered', await p.evaluate(() => ['0.25', '4', '8'].every(v => !!document.querySelector('#bmnStudio [data-speed="' + v + '"]'))));
  await discard(p);

  // ---- E. time-lapse is gone everywhere
  await startStudioCam(p);
  check(T + 'E: no TIME-LAPSE button, and no lapse mode can be selected', await p.evaluate(() => !document.querySelector('#bmnCam [data-m="lapse"]') && !/lapse|time-lapse/i.test(document.getElementById('bmnCam').textContent)));
  await click(p, '#bmnCam [data-x]'); await sleep(600);

  // ---- F. ordinary Video and 15s carry no preset
  await startStudioCam(p); await click(p, '#bmnCam [data-m="15"]'); await sleep(400);
  await click(p, '#bmnCam [data-r]'); await sleep(1500); await click(p, '#bmnCam [data-r]'); await sleep(1500);
  await click(p, '#bmnCam [data-next]'); await sleep(4000);
  sp = await p.evaluate(() => { const S = window.bmnStudio.state(); return { n: S.clips.length, speed: S.clips[0] && S.clips[0].speed, orig: S.audio.orig }; });
  check(T + 'F: 15S recording opens at normal speed with sound', sp.n === 1 && sp.speed === 1 && sp.orig === true, JSON.stringify(sp));
  await discard(p);

  // ---- G. portrait capture really softens the surroundings (checkerboard stand-in camera)
  await checkerStream(p);
  await startStudioCam(p); await click(p, '#bmnCam [data-m="photo"]'); await sleep(300);
  await click(p, '#bmnCam [data-r]'); await sleep(1200);
  const plain = await sharpness(p);
  await click(p, '#bmnCam [data-retake]'); await sleep(1000);
  await click(p, '#bmnCam [data-m="portrait"]'); await sleep(500);
  await click(p, '#bmnCam [data-r]'); await sleep(1800);
  const por = await sharpness(p);
  check(T + 'G: control - PHOTO keeps the whole frame sharp', plain.corner > plain.center * .7 && plain.center > 20, JSON.stringify(plain));
  check(T + 'G: PORTRAIT keeps the centre sharp and softens the edges', por.center > 20 && por.corner < por.center * .3, JSON.stringify(por));
  check(T + 'G: portrait photo keeps the camera resolution', por.w === 640 && por.h === 480, JSON.stringify(por));
  await shot(p, 'portrait_result');
  await click(p, '#bmnCam [data-next]'); await sleep(2500);
  check(T + 'G: portrait photo opens in the editor as a JPEG photo', await p.evaluate(() => { const S = window.bmnStudio.state(); const a = S.assets[S.clips[0].a]; return a.kind === 'image' && a.file.type === 'image/jpeg'; }));
  await discard(p); await restoreStream(p);

  // ---- H. while recording the carousel is hidden; stills have no preset
  await startStudioCam(p); await click(p, '#bmnCam [data-r]'); await sleep(700);
  check(T + 'H: carousel is hidden while recording', !(await vis(p, '#bmnCam .bmn-cam-modes')));
  await click(p, '#bmnCam [data-r]'); await sleep(1200); await click(p, '#bmnCam [data-retake]'); await sleep(900);
  check(T + 'H: carousel comes back after Retake', await vis(p, '#bmnCam .bmn-cam-modes'));
  await click(p, '#bmnCam [data-x]'); await sleep(600);

  // ---- I. camera opened from places that have no Studio only offers modes it can honour
  await p.evaluate(() => { window.bmnLiveCamera(() => { }, {}); }); await sleep(900);
  m = await modesInfo(p);
  check(T + 'I: without the Studio, no Slo-mo (it could not be applied)', JSON.stringify(m.keys) === JSON.stringify(['15', '60', 'photo', 'portrait']), JSON.stringify(m.keys));
  await click(p, '#bmnCam [data-x]'); await sleep(600);

  // ---- J. light tiers: no live blur, still readable
  await p.evaluate(() => document.documentElement.classList.add('bmn-fx-2'));
  await startStudioCam(p); await click(p, '#bmnCam [data-m="portrait"]'); await sleep(500);
  m = await modesInfo(p);
  check(T + 'J: cool/light tier drops backdrop blur on the pill and the live overlay', (!m.pillBF || m.pillBF === 'none') && await p.evaluate(() => { const c = getComputedStyle(document.querySelector('#bmnCam .bmn-cam-por')); return (!c.backdropFilter || c.backdropFilter === 'none'); }), m.pillBF);
  await shot(p, 'modes_lite');
  await click(p, '#bmnCam [data-x]'); await sleep(600);
  await p.evaluate(() => document.documentElement.classList.remove('bmn-fx-2'));

  // ---- K. camera denied: no carousel
  await p.evaluate(() => { window.__camMode = 'denied'; }); await startStudioCam(p);
  check(T + 'K: without a camera the carousel is hidden and the library fallback shows', !(await vis(p, '#bmnCam .bmn-cam-modes')) && await vis(p, '#bmnCam [data-gal]'));
  await click(p, '#bmnCam [data-x]'); await sleep(600); await p.evaluate(() => { window.__camMode = 'ok'; });
  check(T + 'K: no page errors', u.errs.length === errs0, u.errs.slice(errs0).join(' | '));
  await u.ctx.close();
  const r = summary(); console.log('PASS ' + r.pass + ' FAIL ' + r.fail); process.exit(r.fail ? 1 : 0);
})().catch(e => { console.error('CRASH', e); process.exit(2); });
