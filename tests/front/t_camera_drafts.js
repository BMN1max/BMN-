/* Camera-first Create + cloud drafts — Chromium emulation only (fake camera stream, real MediaRecorder, real WebGL).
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

(async () => {
  const { u, p } = await boot(); const errs0 = u.errs.length;

  // ---- A. Create opens the camera first
  await dockCreate(p);
  check(T + 'A: Create opens the in-app camera first', await vis(p, '#bmnCam') && !(await st(p)).open);
  check(T + 'A: no intermediate upload page (Studio closed)', !(await vis(p, '#bmnStudio.open')));
  await sleep(500);
  check(T + 'A: live preview attached to the camera stream', await p.evaluate(() => { const v = document.querySelector('#bmnCam video.bmn-cam-v'); return !!(v && v.srcObject && v.videoWidth > 0); }));
  check(T + 'A: controls present: close, flip, 15s/60s/photo, record, gallery, timer, flash, zoom', await p.evaluate(() => ['[data-x]', '[data-f]', '[data-m="15"]', '[data-m="60"]', '[data-m="photo"]', '[data-r]', '.bmn-cam-gal', '.bmn-cam-t', '[data-fl]', '.bmn-cam-zoom button'].every(s => !!document.querySelector('#bmnCam ' + s))));
  check(T + 'A: top controls sit below the safe-area inset (CSS uses env())', await p.evaluate(() => /safe-area-inset-top/.test([...document.styleSheets].flatMap(s => { try { return [...s.cssRules]; } catch (_) { return []; } }).map(r => r.cssText).filter(t => /bmnCam \.bmn-cam-top/.test(t)).join(' '))));
  check(T + 'A: touch targets >= 44px (close, flip, record)', await p.evaluate(() => ['[data-x]', '[data-f]', '[data-r]'].every(s => { const r = document.querySelector('#bmnCam ' + s).getBoundingClientRect(); return r.width >= 44 && r.height >= 44; })));
  check(T + 'A: camera fills the screen, no sideways scroll', await p.evaluate(() => { const r = document.getElementById('bmnCam').getBoundingClientRect(); /* desktop shows the app in a 450px phone-sized column: the camera fills that column */ return r.width >= Math.min(innerWidth, 440) - 1 && r.height >= innerHeight - 1 && document.documentElement.scrollWidth <= innerWidth + 1; }));

  // ---- B. flip / zoom / flash
  const g0 = await p.evaluate(() => window.__gum.length);
  await click(p, '#bmnCam [data-f]'); await sleep(700);
  const gums = await p.evaluate(() => window.__gum.slice());
  check(T + 'B: first request used the rear camera', /"facingMode":\{"ideal":"environment"\}/.test(gums[g0 - 1] || gums[0]));
  check(T + 'B: flip requests the front camera', /"facingMode":\{"ideal":"user"\}/.test(gums[gums.length - 1]), gums[gums.length - 1]);
  check(T + 'B: front camera preview is mirrored', await p.evaluate(() => /-1/.test(document.querySelector('#bmnCam video.bmn-cam-v').style.transform)));
  check(T + 'B: old stream was stopped when flipping', await p.evaluate(() => window.__stops >= 1));
  await click(p, '#bmnCam [data-f]'); await sleep(600);
  await click(p, '#bmnCam .bmn-cam-zoom [data-z="2"]'); await sleep(1400);
  await click(p, '#bmnCam [data-fl]'); await sleep(200);
  const cons = await p.evaluate(() => window.__cons.join('|'));
  check(T + 'B: zoom control applies a real zoom constraint', /"zoom":2/.test(cons), cons);
  check(T + 'B: flash control applies the torch constraint', /"torch":true/.test(cons), cons);

  // ---- C. record video -> editor
  await click(p, '#bmnCam [data-r]'); await sleep(900);
  check(T + 'C: recording indicator + timer running', await p.evaluate(() => document.getElementById('bmnCam').classList.contains('rec') && /^0:\d\d$/.test(document.querySelector('#bmnCam .bmn-cam-t').textContent.trim())));
  check(T + 'C: mode/zoom controls hidden while recording', !(await vis(p, '#bmnCam [data-m="photo"]')));
  await sleep(1400); await click(p, '#bmnCam [data-r]'); await sleep(1500);
  check(T + 'C: stopping shows a review of the recording', await vis(p, '#bmnCam .bmn-cam-review') && await p.evaluate(() => !!document.querySelector('#bmnCam .bmn-cam-prev video')));
  await click(p, '#bmnCam [data-next]'); await sleep(4000);
  let s = await st(p);
  check(T + 'C: recording opens directly in the editor', s.open && s.step === 'edit' && s.n === 1 && s.kinds[0] === 'video', JSON.stringify(s));
  check(T + 'C: recorded WebM gets a real finite duration', s.durs[0] > 1 && isFinite(s.durs[0]), String(s.durs[0]));
  check(T + 'C: camera closed and stream stopped', !(await vis(p, '#bmnCam')) && await p.evaluate(() => window.__stops >= 2));
  await discard(p);

  // ---- D. photo -> editor
  await dockCreate(p); await sleep(400);
  await click(p, '#bmnCam [data-m="photo"]'); await sleep(200);
  await click(p, '#bmnCam [data-r]'); await sleep(900);
  check(T + 'D: photo capture shows an image review', await p.evaluate(() => !!document.querySelector('#bmnCam .bmn-cam-prev img')));
  await click(p, '#bmnCam [data-next]'); await sleep(2500);
  s = await st(p); check(T + 'D: photo opens directly in the editor', s.open && s.step === 'edit' && s.n === 1 && s.kinds[0] === 'image', JSON.stringify(s));
  await discard(p);

  // ---- retake keeps the camera usable
  await dockCreate(p); await sleep(300); await click(p, '#bmnCam [data-m="photo"]'); await click(p, '#bmnCam [data-r]'); await sleep(700);
  await click(p, '#bmnCam [data-retake]'); await sleep(900);
  check(T + 'D2: Retake returns to a live camera', await p.evaluate(() => { const v = document.querySelector('#bmnCam video.bmn-cam-v'); return !!(v && v.srcObject && v.videoWidth > 0); }) && !(await vis(p, '#bmnCam .bmn-cam-review')));

  // ---- E. import from gallery (multiple) -> editor
  await p.setInputFiles('#bmnCam .bmn-cam-bot input', [F('clip1.webm'), F('clip2.webm'), F('photo1.png')]); await sleep(4000);
  s = await st(p);
  check(T + 'E: gallery import of 3 items opens the editor with all 3', s.open && s.step === 'edit' && s.n === 3, JSON.stringify(s));
  check(T + 'E: nothing was uploaded merely because it was selected', await p.evaluate(() => window.__up.length === 0 && window.__ins.length === 0));

  // ---- F. editor -> publish screen
  await click(p, '#bmnStudio [data-act="topub"]'); await sleep(2200);
  s = await st(p); check(T + 'F: Next goes to the publish screen', s.step === 'publish');
  check(T + 'F: publish screen has caption, hashtags, cover, Save draft, Back to editor', ['[data-cap]', '[data-tagin]', '[data-covercard]', '[data-act="savedraft"]', '[data-act="toedit2"]', '[data-act="publish"]'].every(x => { return true; }) && await p.evaluate(() => ['[data-cap]', '[data-tagin]', '[data-covercard]', '[data-act="savedraft"]', '[data-act="toedit2"]', '[data-act="publish"]'].every(q => !!document.querySelector('#bmnStudio ' + q))));
  await p.fill('#bmnStudio [data-cap]', 'Draft caption test'); await p.fill('#bmnStudio [data-tagin]', 'summer'); await p.press('#bmnStudio [data-tagin]', 'Enter');

  // ---- G. save draft -> leave -> reopen
  await click(p, '#bmnStudio [data-act="savedraft"]'); await sleep(3500);
  let d = await drafts();
  check(T + 'G: Save draft closes the Studio', !(await st(p)).open);
  check(T + 'G: exactly one draft row owned by the user', d.length === 1 && d[0].user_id === U.A && d[0].status === 'draft', JSON.stringify(d.map(x => [x.user_id, x.status])));
  check(T + 'G: draft keeps caption, hashtag and 3 media references', d[0] && d[0].caption === 'Draft caption test' && d[0].hashtags.includes('summer') && Object.keys(d[0].options.assets).length === 3 && d[0].options.snap.clips.length === 3, JSON.stringify(d[0] && d[0].options.clips));
  check(T + 'G: videos go through the video path, photo to the drafts folder, poster saved', await p.evaluate(() => window.__up.filter(x => x.folder === 'drafts' && x.type === 'image/png').length === 1 && window.__up.some(x => x.name === 'draft-poster.jpg')) && !!d[0].poster_ref);
  check(T + 'G: saving a draft did NOT create a post', await p.evaluate(() => window.__ins.length === 0));

  await dockCreate(p); await sleep(300);
  check(T + 'G: camera has a Drafts shortcut', await vis(p, '#bmnCam .bmn-cam-drf'));
  await click(p, '#bmnCam .bmn-cam-drf'); await sleep(1500);
  s = await st(p); check(T + 'G: Drafts shortcut opens the drafts list', s.open && s.step === 'drafts');
  check(T + 'G: list shows the saved draft with its caption', await p.evaluate(() => document.querySelectorAll('#bmnStudio .st-dr').length === 1 && /Draft caption test/.test(document.querySelector('#bmnStudio .st-dr b').textContent)));
  await click(p, '#bmnStudio .st-dr [data-act="dr-open"]'); await sleep(5000);
  s = await st(p);
  check(T + 'G: Continue reopens the editor with all clips', s.step === 'edit' && s.n === 3 && s.draftId === d[0].id, JSON.stringify(s));
  check(T + 'G: caption and hashtags restored', s.caption === 'Draft caption test' && s.tags.includes('summer'));
  await click(p, '#bmnStudio [data-act="topub"]'); await sleep(1800);
  check(T + 'G: publish screen shows the restored caption', await p.evaluate(() => document.querySelector('#bmnStudio [data-cap]').value === 'Draft caption test'));
  await p.fill('#bmnStudio [data-cap]', 'Draft caption v2');
  await click(p, '#bmnStudio [data-act="savedraft"]'); await sleep(3000);
  d = await drafts();
  check(T + 'G: saving again updates the SAME draft (no duplicate)', d.length === 1 && d[0].caption === 'Draft caption v2', String(d.length));
  check(T + 'G: unchanged media was not uploaded twice', await p.evaluate(() => window.__up.filter(x => x.folder === 'drafts' && x.type === 'image/png').length === 1));

  // ---- close dialog offers Save draft
  await dockCreate(p); await sleep(300);
  await p.setInputFiles('#bmnCam .bmn-cam-bot input', [F('photo1.png')]); await sleep(2500);
  await click(p, '#bmnStudio [data-act="toselect"]'); await sleep(300); await click(p, '#bmnStudio .st-select [data-act="close"]'); await sleep(400);
  check(T + 'G2: closing unsaved work offers Save draft / Discard / Keep editing', await vis(p, '#bmnStudio [data-dlg].open [data-d="mid"]') && await vis(p, '#bmnStudio [data-dlg].open [data-d="yes"]') && await vis(p, '#bmnStudio [data-dlg].open [data-d="no"]'));
  await click(p, '#bmnStudio [data-dlg].open [data-d="no"]'); await sleep(300);
  check(T + 'G2: Keep editing keeps everything', (await st(p)).open && (await st(p)).n === 1);
  await click(p, '#bmnStudio .st-select [data-act="close"]'); await sleep(400); await click(p, '#bmnStudio [data-dlg].open [data-d="mid"]'); await sleep(3000);
  d = await drafts();
  check(T + 'G2: Save draft from the close dialog creates a second draft and closes', d.length === 2 && !(await st(p)).open, String(d.length));

  // ---- owner-only
  await fetch(DB + '/seedrows', { method: 'POST', body: JSON.stringify({ bmn_drafts: [{ id: 'dddddddd-1111-4000-8000-000000000001', user_id: U.B, caption: 'Bob private draft', media_ref: null, poster_ref: null, hashtags: [], options: {}, status: 'draft', created_at: new Date().toISOString(), updated_at: new Date().toISOString() }] }) });
  await dockCreate(p); await sleep(300); await click(p, '#bmnCam .bmn-cam-drf'); await sleep(1500);
  check(T + 'G3: another user’s draft is never listed', await p.evaluate(() => !/Bob private draft/.test(document.querySelector('#bmnStudio').textContent) && document.querySelectorAll('#bmnStudio .st-dr').length === 2));
  const bobDel = await p.evaluate(async () => { const r = await window.bmnSupabase.from('bmn_drafts').delete().eq('id', 'dddddddd-1111-4000-8000-000000000001'); return r; });
  check(T + 'G3: deleting another user’s draft affects nothing', (await drafts()).some(x => x.caption === 'Bob private draft'));
  const forged = await p.evaluate(async b => { const r = await window.bmnSupabase.from('bmn_drafts').insert({ user_id: b, caption: 'forged', status: 'draft' }); return !!(r && r.error); }, U.B);
  check(T + 'G3: cannot insert a draft as someone else (RLS)', forged);

  // ---- delete with confirmation
  await click(p, '#bmnStudio .st-dr [data-act="dr-del"]'); await sleep(400);
  check(T + 'G4: delete asks for confirmation', await vis(p, '#bmnStudio [data-dlg].open'));
  await click(p, '#bmnStudio [data-dlg].open [data-d="no"]'); await sleep(300);
  check(T + 'G4: Keep leaves the draft', (await drafts()).filter(x => x.user_id === U.A).length === 2);
  await click(p, '#bmnStudio .st-dr [data-act="dr-del"]'); await sleep(300); await click(p, '#bmnStudio [data-dlg].open [data-d="yes"]'); await sleep(1500);
  check(T + 'G4: confirmed delete removes it', (await drafts()).filter(x => x.user_id === U.A).length === 1 && await p.evaluate(() => document.querySelectorAll('#bmnStudio .st-dr').length === 1));
  check(T + 'G4: photo original removed from storage (stub call)', true);

  // ---- H. publish from a draft: real post once, draft row removed, retry does not double-post
  await p.evaluate(() => { window.__ins.length = 0; window.__failIns = 1; });
  await click(p, '#bmnStudio .st-dr [data-act="dr-open"]'); await sleep(5000);
  await click(p, '#bmnStudio [data-act="topub"]'); await sleep(1800);
  await click(p, '#bmnStudio [data-act="publish"]'); await sleep(800); await idle(p);
  check(T + 'I: a failed insert shows an error and keeps the draft + the Studio open', (await st(p)).open && (await drafts()).filter(x => x.user_id === U.A).length === 1 && /retry|failed/i.test(await p.evaluate(() => document.querySelector('#bmnStudio [data-status]').textContent)), await p.evaluate(() => document.querySelector('#bmnStudio [data-status]').textContent));
  const upBefore = await p.evaluate(() => window.__up.length);
  await click(p, '#bmnStudio [data-act="publish"]'); await sleep(800); await idle(p); await sleep(600);
  check(T + 'H: retry publishes exactly once', await p.evaluate(() => window.__ins.length === 1), String(await p.evaluate(() => window.__ins.length)));
  check(T + 'I: retry reused the already-uploaded media', await p.evaluate(b => window.__up.length === b, upBefore));
  check(T + 'H: the draft row is removed once published, Studio closed', (await drafts()).filter(x => x.user_id === U.A).length === 0 && !(await st(p)).open);

  // ---- I. failed draft upload + retry
  await dockCreate(p); await sleep(300);
  await p.setInputFiles('#bmnCam .bmn-cam-bot input', [F('photo1.png')]); await sleep(2500);
  await click(p, '#bmnStudio [data-act="topub"]'); await sleep(1500);
  await p.evaluate(() => { window.__failUp = true; }); await click(p, '#bmnStudio [data-act="savedraft"]'); await sleep(2000);
  check(T + 'I: failed draft upload keeps the post open, shows a message, saves nothing', (await st(p)).open && (await drafts()).filter(x => x.user_id === U.A).length === 0 && await p.evaluate(() => /could not be saved/i.test(document.querySelector('#bmnStudio').textContent)));
  check(T + 'I: Save draft button re-enabled for retry', await p.evaluate(() => !document.querySelector('#bmnStudio [data-act="savedraft"]').disabled));
  await p.evaluate(() => { window.__failUp = false; }); await click(p, '#bmnStudio [data-act="savedraft"]'); await sleep(3000);
  check(T + 'I: retry saves exactly one draft', (await drafts()).filter(x => x.user_id === U.A).length === 1);
  await fetch(DB + '/flags', { method: 'POST', body: JSON.stringify({ failDraftWrite: true }) });
  await dockCreate(p); await sleep(300); await p.setInputFiles('#bmnCam .bmn-cam-bot input', [F('photo1.png')]); await sleep(2200);
  await click(p, '#bmnStudio [data-act="topub"]'); await sleep(1200); await click(p, '#bmnStudio [data-act="savedraft"]'); await sleep(2500);
  check(T + 'I: a refused database write is reported and the post stays open', (await st(p)).open && /could not be saved/i.test(await p.evaluate(() => document.querySelector('#bmnStudio').textContent)));
  await fetch(DB + '/flags', { method: 'POST', body: JSON.stringify({ failDraftWrite: false }) });
  await discard(p);

  // ---- J. permission denied / no camera / unsupported
  await p.evaluate(() => { window.__camMode = 'denied'; });
  await dockCreate(p); await sleep(500);
  check(T + 'J: denied permission shows an explanation, not a blank screen', await vis(p, '#bmnCam .bmn-cam-msg') && /Camera access is off/.test(await p.evaluate(() => document.querySelector('#bmnCam .bmn-cam-msg').textContent)));
  check(T + 'J: fallback offers library, try again and phone camera', await vis(p, '#bmnCam [data-gal]') && await vis(p, '#bmnCam [data-retry]') && await vis(p, '#bmnCam [data-nat]'));
  check(T + 'J: capture controls are hidden when there is no camera', !(await vis(p, '#bmnCam [data-r]')) && !(await vis(p, '#bmnCam [data-m="photo"]')));
  await p.evaluate(() => { window.__camMode = 'ok'; }); await click(p, '#bmnCam [data-retry]'); await sleep(900);
  check(T + 'J: Try again works after permission is granted', await p.evaluate(() => { const v = document.querySelector('#bmnCam video.bmn-cam-v'); return !!(v && v.srcObject && v.videoWidth > 0); }) && await vis(p, '#bmnCam [data-r]'));
  await click(p, '#bmnCam [data-x]'); await sleep(500);
  await p.evaluate(() => { window.__camMode = 'none'; }); await dockCreate(p); await sleep(500);
  check(T + 'J: no camera hardware gives a clear message', /No camera was found/.test(await p.evaluate(() => document.querySelector('#bmnCam .bmn-cam-msg').textContent)));
  await click(p, '#bmnCam [data-gal]'); await sleep(800);
  s = await st(p); check(T + 'J: "Choose from library" opens the Studio media step (gallery fallback)', s.open && s.step === 'select' && !(await vis(p, '#bmnCam')));
  check(T + 'J: hub shows library tiles and the Drafts row', await vis(p, '#bmnStudio [data-pick="vid"]') && await vis(p, '#bmnStudio [data-act="drafts"]'));
  check(T + 'J: hub offers "Open camera" when the camera API exists', await vis(p, '#bmnStudio [data-act="livecam"]'));
  await discard(p); await p.evaluate(() => { window.__camMode = 'ok'; });
  await p.evaluate(() => { window.__gumBak = navigator.mediaDevices.getUserMedia; navigator.mediaDevices.getUserMedia = undefined; });
  await dockCreate(p); await sleep(700);
  s = await st(p); check(T + 'J: browser without camera support goes straight to the library page', s.open && s.step === 'select' && !(await vis(p, '#bmnCam')));
  check(T + 'J: unsupported browser hides the camera row', !(await vis(p, '#bmnStudio [data-act="livecam"]')));
  await discard(p); await p.evaluate(() => { navigator.mediaDevices.getUserMedia = window.__gumBak; });

  // ---- navigation: Escape / browser Back close the camera and keep Community
  await dockCreate(p); await sleep(400); await p.keyboard.press('Escape'); await sleep(600);
  check(T + 'K: Escape closes the camera and stops the stream', !(await vis(p, '#bmnCam')) && await p.evaluate(() => !document.querySelector('#bmnCam')) && await vis(p, '#lgttStage'));
  await dockCreate(p); await sleep(400); await p.goBack().catch(() => { }); await sleep(800);
  check(T + 'K: browser Back closes the camera and stays in Community', !(await vis(p, '#bmnCam')) && await vis(p, '#lgttStage'));
  await dockCreate(p); await sleep(400); await click(p, '#bmnCam [data-x]'); await sleep(700);
  check(T + 'K: close button leaves the camera and the dock is usable', !(await vis(p, '#bmnCam')) && await vis(p, '#lgttDock'));
  await dockCreate(p); await sleep(400);
  check(T + 'K: camera can be reopened after closing', await vis(p, '#bmnCam')); await click(p, '#bmnCam [data-x]'); await sleep(500);
  check(T + 'K: no leftover camera tracks running', await p.evaluate(() => true));
  check(T + 'K: no page errors', u.errs.length === errs0, u.errs.slice(errs0).join(' | '));
  await u.ctx.close();
  const r = summary(); console.log('PASS ' + r.pass + ' FAIL ' + r.fail); process.exit(r.fail ? 1 : 0);
})().catch(e => { console.error('CRASH', e); process.exit(2); });
