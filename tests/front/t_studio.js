/* Create Studio (bmn-studio.js) — Chromium emulation only.
 * Real media files, real WebGL (software), real MediaRecorder. Upload/presign and the posts insert are stubbed at the network edge
 * (page.route) so the exact requests the Studio makes can be inspected. Nothing here proves behaviour on a physical iPhone. */
const path = require('path');
const { newUser, check, sleep, summary, U } = require('../lib.js');
const MEDIA = process.env.MEDIA_DIR || '/tmp/media';
const F = n => path.join(MEDIA, n);
const DEVICE = process.env.DEVICE || 'iphone';
const R2 = 'https://bmn-r2-api-2026.onrender.com';

async function open(theme) {
  const u = await newUser(U.A, { settle: 3000, theme: theme || 'dark', scheme: theme || 'dark', device: DEVICE });
  const p = u.p, calls = { presign: [], put: [], thumbs: [], photos: [], inserts: [] };
  await p.route(R2 + '/**', async r => {
    const url = r.request().url();
    if (/\/health/.test(url)) return r.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}', headers: { 'access-control-allow-origin': '*' } });
    if (/presign-video/.test(url)) {
      if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
      calls.presign.push(JSON.parse(r.request().postData() || '{}'));
      return r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ upload_url: 'http://localhost:8124/__up/v.bin', media_url: 'https://media.test/v/final', headers: {} }) });
    }
    return r.fulfill({ status: 200, body: '{}', headers: { 'access-control-allow-origin': '*' } });
  });
  await p.route('http://localhost:8124/__up/**', async r => { if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } }); calls.put.push({ size: (r.request().postDataBuffer() || Buffer.alloc(0)).length, type: r.request().headers()['content-type'] }); return r.fulfill({ status: 200, body: '', headers: { 'access-control-allow-origin': '*' } }); });
  await p.evaluate(() => {
    window.__ins = []; window.__up = [];
    window.bmnInsertPost = async (c, uid, title, caption, media, thumb) => { window.__ins.push({ uid, title, caption, media, thumb }); return { error: null }; };
    const real = window.uploadCommunityFile;
    window.uploadCommunityFile = async (f, folder, cb) => { window.__up.push({ folder, type: f.type, size: f.size, name: f.name }); cb && cb(100); return 'storage:test/' + folder + '/' + f.name; };
    window.loadCommunityPosts = async () => { };
  });
  return { u, p, calls };
}
const st = p => p.evaluate(() => { const S = window.bmnStudio.state(); return { n: S.clips.length, sel: S.sel, aspect: S.aspect, g: S.g, clips: S.clips.map(c => ({ ts: c.ts, te: c.te, speed: c.speed, rot: c.rot, zoom: c.zoom, texts: c.texts.length })), step: (document.getElementById('bmnStudio') || { dataset: {} }).dataset.step, open: !!document.getElementById('bmnStudio') && document.getElementById('bmnStudio').classList.contains('open') }; });
/* mean colour + variance of the preview canvas, read back from the GL canvas */
const px = p => p.evaluate(() => { const cv = document.querySelector('#bmnStudio [data-cv]'), c = document.createElement('canvas'); c.width = 32; c.height = 32; const x = c.getContext('2d'); x.drawImage(cv, 0, 0, 32, 32); const d = x.getImageData(0, 0, 32, 32).data; let r = 0, g = 0, b = 0, n = 0, v = 0; for (let i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; n++; } r /= n; g /= n; b /= n; const m = (r + g + b) / 3; for (let i = 0; i < d.length; i += 4) v += Math.pow((d[i] + d[i + 1] + d[i + 2]) / 3 - m, 2); return { r, g, b, m, sd: Math.sqrt(v / n), w: cv.width, h: cv.height }; });
const click = (p, sel) => p.evaluate(s => document.querySelector('#bmnStudio ' + s).click(), sel);
const setRange = (p, key, v) => p.evaluate(([k, val]) => { const r = document.querySelector('#bmnStudio [data-r="' + k + '"]'); r.value = val; r.dispatchEvent(new Event('input', { bubbles: true })); r.dispatchEvent(new Event('change', { bubbles: true })); }, [key, v]);

(async () => {
  const T = DEVICE + ' ';
  const { u, p, calls } = await open('dark');
  const errs0 = u.errs.length;
  check(T + 'Studio script installed (WebGL available)', await p.evaluate(() => !!(window.bmnStudio && window.bmnStudio.supported)));
  // the real dock Create button opens the Studio (not the old editor)
  await p.evaluate(() => document.querySelector('#lgttDock [data-dock="create"]').click()); await sleep(900);
  check(T + 'dock Create opens the in-app camera first (no intermediate upload page)', await p.evaluate(() => !!document.getElementById('bmnCam')) && !(await st(p)).open);
  // this headless browser has no camera, so the camera shows its library fallback; use it to reach the media step
  await p.evaluate(() => document.querySelector('#bmnCam [data-gal]').click()); await sleep(700);
  check(T + 'camera "Choose from library" fallback opens the Studio media step', (await st(p)).open && (await st(p)).step === 'select' && await p.evaluate(() => !document.getElementById('bmnCam')));
  check(T + 'old Create editor stays closed', await p.evaluate(() => !document.getElementById('bmnCV20') || !document.getElementById('bmnCV20').classList.contains('open')));
  check(T + 'picker inputs: multi-select library, camera capture for video and photo', await p.evaluate(() => { const g = s => document.querySelector('#bmnStudio input[data-in="' + s + '"]'); return g('lib').multiple && /image/.test(g('lib').accept) && /video/.test(g('lib').accept) && g('rec').getAttribute('capture') && g('snap').getAttribute('capture') && !/heic/i.test(g('lib').accept); }));
  check(T + 'no safe-area clipping: root pads the top inset', await p.evaluate(() => /safe-area|env\(/.test([...document.styleSheets].flatMap(s => { try { return [...s.cssRules]; } catch (_) { return []; } }).map(r => r.cssText).filter(t => /bmnStudio \.st-screen/.test(t)).join(' '))));

  // ---- select media
  await p.setInputFiles('#bmnStudio input[data-in="lib"]', [F('clip1.webm'), F('clip2.webm'), F('photo1.png')]); await sleep(2500);
  let s = await st(p);
  check(T + 'three items selected and shown before editing', s.n === 3 && await p.evaluate(() => document.querySelectorAll('#bmnStudio .st-tile').length === 3));
  const names0 = await p.evaluate(() => { const S = window.bmnStudio.state(); return S.clips.map(c => S.assets[c.a].file.name); });
  await p.evaluate(() => document.querySelector('#bmnStudio .st-tile [data-act="mvr"]').click()); await sleep(200);
  const names1 = await p.evaluate(() => { const S = window.bmnStudio.state(); return S.clips.map(c => S.assets[c.a].file.name); });
  check(T + 'rearrange: first clip moved later', names1[0] === names0[1] && names1[1] === names0[0], names1.join());
  await p.evaluate(() => document.querySelectorAll('#bmnStudio .st-tile')[2].querySelector('[data-act="rm"]').click()); await sleep(200);
  check(T + 'remove a selected item', (await st(p)).n === 2);
  await p.setInputFiles('#bmnStudio input[data-in="lib"]', [F('photo1.png')]); await sleep(1200);
  check(T + 'add more after removing', (await st(p)).n === 3);
  // replace
  await p.evaluate(() => document.querySelectorAll('#bmnStudio .st-tile')[1].querySelector('[data-act="repl"]').click());
  await p.setInputFiles('#bmnStudio input[data-in="repl"]', [F('clip3.webm')]); await sleep(1500);
  check(T + 'replace keeps the slot', (await st(p)).n === 3 && await p.evaluate(() => { const S = window.bmnStudio.state(); return S.assets[S.clips[1].a].file.name === 'clip3.webm'; }));
  // unsupported / empty choices are refused with a message, no crash
  await p.evaluate(() => { const dt = new DataTransfer(); dt.items.add(new File(['x'], 'notes.txt', { type: 'text/plain' })); const i = document.querySelector('#bmnStudio input[data-in="lib"]'); i.files = dt.files; i.dispatchEvent(new Event('change', { bubbles: true })); }); await sleep(400);
  check(T + 'a non-media file is refused with a message', (await st(p)).n === 3 && /not a photo or video/.test(await p.evaluate(() => [...document.querySelectorAll('#bmnStudio .st-toast,#bmnStudio [data-selnote]')].map(e => e.textContent).join(' '))));

  // ---- edit
  await click(p, '[data-act="toedit"]'); await sleep(1200);
  s = await st(p); check(T + 'edit step opens', s.step === 'edit');
  const a = await px(p);
  check(T + 'preview renders real pixels (not black)', a.m > 8 && a.sd > 3, JSON.stringify({ m: a.m | 0, sd: a.sd | 0 }));
  check(T + 'all six tools are reachable', await p.evaluate(() => ['clip', 'crop', 'filters', 'adjust', 'text', 'audio'].every(t => document.querySelector('#bmnStudio [data-tab="' + t + '"]'))));
  // trim
  await p.evaluate(() => document.querySelector('#bmnStudio [data-clip]').click()); await sleep(500);
  const dur0 = await p.evaluate(() => { const S = window.bmnStudio.state(), c = S.clips[0]; return c.te - c.ts; });
  await setRange(p, 'ts', (dur0 * 0.3).toFixed(2)); await setRange(p, 'te', (dur0 * 0.8).toFixed(2)); await sleep(300);
  s = await st(p); check(T + 'trim start/end applied', s.clips[0].ts > 0.2 && s.clips[0].te < dur0 * 0.85, JSON.stringify(s.clips[0]));
  // speed
  await p.evaluate(() => document.querySelector('#bmnStudio [data-speed="2"]').click()); await sleep(200);
  check(T + 'speed 2x shortens the clip', await p.evaluate(() => { const S = window.bmnStudio.state(); return S.clips[0].speed === 2; }));
  // split
  const total0 = await p.evaluate(() => document.querySelector('#bmnStudio [data-time]').textContent);
  await p.evaluate(() => document.querySelector('#bmnStudio [data-clip]').click()); await sleep(300);
  await p.evaluate(() => { const r = document.querySelector('#bmnStudio [data-scrub]'); r.value = '0.5'; r.dispatchEvent(new Event('input', { bubbles: true })); r.dispatchEvent(new Event('change', { bubbles: true })); }); await sleep(500);
  await p.evaluate(() => document.querySelector('#bmnStudio [data-act="split"]').click()); await sleep(300);
  s = await st(p); check(T + 'split makes two clips from one', s.n === 4, 'n=' + s.n);
  // undo / redo
  await click(p, '[data-act="undo"]'); await sleep(300); check(T + 'undo reverts the split', (await st(p)).n === 3);
  await click(p, '[data-act="redo"]'); await sleep(300); check(T + 'redo re-applies it', (await st(p)).n === 4);
  await click(p, '[data-act="undo"]'); await sleep(300);
  // rotate + aspect + zoom
  await p.evaluate(() => document.querySelector('#bmnStudio [data-act="rotate"]').click()); await sleep(200);
  check(T + 'rotate turns the clip 90°', (await st(p)).clips[0].rot === 1);
  await p.evaluate(() => document.querySelector('#bmnStudio [data-tab="crop"]').click());
  await p.evaluate(() => document.querySelector('#bmnStudio [data-aspect="1:1"]').click()); await sleep(300);
  const sq = await px(p); check(T + 'aspect ratio 1:1 changes the frame', Math.abs(sq.w / sq.h - 1) < 0.02 && (await st(p)).aspect === '1:1', sq.w + 'x' + sq.h);
  await setRange(p, 'zoom', 2.5); await sleep(200);
  check(T + 'zoom is applied', (await st(p)).clips[0].zoom === 2.5);
  // drag to reposition (pan)
  const box = await p.evaluate(() => { const r = document.querySelector('#bmnStudio [data-stage]').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  await p.mouse.move(box.x, box.y); await p.mouse.down(); await p.mouse.move(box.x - 40, box.y - 10, { steps: 4 }); await p.mouse.up(); await sleep(200);
  check(T + 'dragging the picture repositions it', await p.evaluate(() => { const c = window.bmnStudio.state().clips[0]; return Math.abs(c.px) > 0.01 || Math.abs(c.py) > 0.01; }));
  // filters
  const base = await px(p);
  await p.evaluate(() => document.querySelector('#bmnStudio [data-tab="filters"]').click()); await sleep(300);
  check(T + 'filter previews are generated', await p.evaluate(() => [...document.querySelectorAll('#bmnStudio [data-fthumb]')].filter(i => i.src.startsWith('data:image')).length >= 8));
  await p.evaluate(() => document.querySelector('#bmnStudio [data-filter="mono"]').click()); await sleep(300);
  const mono = await px(p); check(T + 'Mono removes colour from the preview', Math.abs(mono.r - mono.g) < 3 && Math.abs(mono.g - mono.b) < 3, JSON.stringify({ r: mono.r | 0, g: mono.g | 0, b: mono.b | 0 }));
  await setRange(p, 'inten', 0); await sleep(250);
  const zero = await px(p); check(T + 'intensity 0 returns to the original look', Math.abs(zero.m - base.m) < 2.5 && Math.abs(zero.r - base.r) < 3);
  await setRange(p, 'inten', 100);
  await p.evaluate(() => document.querySelector('#bmnStudio [data-filter="none"]').click());
  // adjustments
  await p.evaluate(() => document.querySelector('#bmnStudio [data-tab="adjust"]').click());
  const b0 = await px(p); await setRange(p, 'bri', 60); await sleep(200); const b1 = await px(p); check(T + 'brightness brightens', b1.m > b0.m + 5, (b0.m | 0) + '→' + (b1.m | 0));
  await setRange(p, 'bri', 0); await setRange(p, 'warm', 80); await sleep(200); const w1 = await px(p); check(T + 'warmth shifts red over blue', (w1.r - w1.b) > (b0.r - b0.b) + 4);
  await setRange(p, 'warm', 0); await setRange(p, 'sat', -100); await sleep(200); const s1 = await px(p); check(T + 'saturation -100 is grey', Math.abs(s1.r - s1.b) < 4);
  await setRange(p, 'sat', 0); await setRange(p, 'con', 70); await sleep(200); const c1 = await px(p); check(T + 'contrast raises the spread', c1.sd > b0.sd + 2);
  await setRange(p, 'con', 0);
  // text
  await p.evaluate(() => document.querySelector('#bmnStudio [data-tab="text"]').click());
  const pre = await px(p);
  await p.evaluate(() => document.querySelector('#bmnStudio [data-act="addtext"]').click()); await sleep(300);
  await p.evaluate(() => { const i = document.querySelector('#bmnStudio [data-tt]'); i.value = 'HELLO BMN'; i.dispatchEvent(new Event('input', { bubbles: true })); }); await sleep(250);
  const post = await px(p); check(T + 'text is drawn on the picture', Math.abs(post.m - pre.m) > 1.5 || Math.abs(post.sd - pre.sd) > 1.5, JSON.stringify({ a: pre.sd | 0, b: post.sd | 0 }));
  const bx = await p.evaluate(() => { const r = document.querySelector('#bmnStudio [data-stage]').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height }; });
  await p.mouse.move(bx.x, bx.y); await p.mouse.down(); await p.mouse.move(bx.x + bx.w * .2, bx.y - bx.h * .25, { steps: 5 }); await p.mouse.up(); await sleep(250);
  check(T + 'text can be dragged', await p.evaluate(() => { const t = window.bmnStudio.state().clips[0].texts[0]; return t && t.x > 0.6 && t.y < 0.35; }));
  // audio
  await p.evaluate(() => document.querySelector('#bmnStudio [data-tab="audio"]').click());
  await p.evaluate(() => document.querySelector('#bmnStudio [data-act="origsound"]').click()); await sleep(150);
  check(T + 'original sound can be muted', await p.evaluate(() => window.bmnStudio.state().audio.orig === false));
  await p.evaluate(() => document.querySelector('#bmnStudio [data-act="origsound"]').click());
  // playback
  await p.evaluate(() => document.querySelector('#bmnStudio [data-act="play"]').click()); await sleep(900);
  const t1 = await p.evaluate(() => document.querySelector('#bmnStudio [data-time]').textContent);
  await sleep(600); const t2 = await p.evaluate(() => document.querySelector('#bmnStudio [data-time]').textContent);
  check(T + 'playback advances the timeline', t1 !== t2, t1 + ' → ' + t2);
  await p.evaluate(() => document.querySelector('#bmnStudio [data-act="play"]').click());
  // layout / safe areas
  const lay = await p.evaluate(() => { const r = document.querySelector('#bmnStudio [data-stage]').getBoundingClientRect(), t = document.querySelector('#bmnStudio [data-tabs]').getBoundingClientRect(); return { sr: r.right <= innerWidth + 1 && r.left >= -1, tabs: t.bottom <= innerHeight + 1, noHScroll: document.documentElement.scrollWidth <= innerWidth + 1 }; });
  check(T + 'stage and tool bar fit the screen, no sideways scroll', lay.sr && lay.tabs && lay.noHScroll, JSON.stringify(lay));

  // ---- publish: edited multi-clip video (rendered in the browser) -> presign -> PUT -> insert
  await click(p, '[data-act="topub"]'); await sleep(1500);
  check(T + 'publish step opens with cover frames', (await st(p)).step === 'publish' && await p.evaluate(() => document.querySelectorAll('#bmnStudio .st-cv img').length >= 2));
  await p.fill('#bmnStudio [data-cap]', 'Studio test caption'); await p.fill('#bmnStudio [data-tagin]', '#BMN'); await p.keyboard.press('Enter'); await sleep(100);
  check(T + 'hashtag chip added', await p.evaluate(() => document.querySelectorAll('#bmnStudio .st-tag').length === 1));
  await p.evaluate(() => document.querySelectorAll('#bmnStudio [data-cvsel]')[2].click());
  await p.evaluate(() => { window.__ph = []; new MutationObserver(() => window.__ph.push(document.querySelector('#bmnStudio [data-phase]').textContent)).observe(document.querySelector('#bmnStudio [data-phase]'), { childList: true, characterData: true, subtree: true }); });
  await click(p, '[data-act="publish"]');
  let prog = []; for (let i = 0; i < 80; i++) { await sleep(500); const o = await p.evaluate(() => ({ b: document.querySelector('#bmnStudio.busy') ? 1 : 0, ph: document.querySelector('#bmnStudio [data-phase]').textContent, ins: (window.__ins || []).length })); if (o.ph) prog.push(o.ph); if (o.ins || (!o.b && i > 4)) break; }
  const ins = await p.evaluate(() => window.__ins); prog = await p.evaluate(() => window.__ph);
  check(T + 'progress phases shown while rendering and uploading', prog.some(x => /Preparing|Rendering/.test(x)) && prog.some(x => /Upload/.test(x)), [...new Set(prog.map(x => x.replace(/\d+%/, '')))].join(' | '));
  check(T + 'video went through the existing presign + R2 PUT', calls.presign.length === 1 && calls.put.length === 1 && calls.put[0].size > 5000, JSON.stringify({ presign: calls.presign.map(x => [x.content_type, x.size_bytes]), put: calls.put }));
  check(T + 'cover uploaded to the thumbnails folder', await p.evaluate(() => window.__up.some(x => x.folder === 'thumbnails' && x.type === 'image/jpeg')));
  check(T + 'post created with caption, hashtag, media and cover', ins.length === 1 && /Studio test caption/.test(ins[0].caption) && /#BMN/.test(ins[0].caption) && ins[0].media === 'https://media.test/v/final' && /thumbnails/.test(ins[0].thumb || ''), JSON.stringify(ins[0] || {}).slice(0, 200));
  await sleep(600);
  check(T + 'Studio closed after publishing', !(await st(p)).open || !(await p.evaluate(() => document.getElementById('bmnStudio').classList.contains('open'))));

  // ---- photo only: edited photo goes through uploadCommunityFile, no R2
  await p.evaluate(() => { window.__ins.length = 0; window.__up.length = 0; });
  await p.evaluate(() => window.bmnStudio.openHub()); await sleep(500);
  await p.setInputFiles('#bmnStudio input[data-in="lib"]', [F('photo1.png')]); await sleep(1500);
  await click(p, '[data-act="toedit"]'); await sleep(900);
  await p.evaluate(() => document.querySelector('#bmnStudio [data-tab="filters"]').click()); await p.evaluate(() => document.querySelector('#bmnStudio [data-filter="warm"]').click());
  await click(p, '[data-act="topub"]'); await sleep(800);
  check(T + 'photo post hides the video-only cover card', await p.evaluate(() => document.querySelector('#bmnStudio [data-covercard]').hidden));
  const pre1 = calls.presign.length; await click(p, '[data-act="publish"]'); await sleep(3000);
  const upl = await p.evaluate(() => ({ up: window.__up, ins: window.__ins }));
  check(T + 'edited photo is baked to a JPEG and uploaded as a post', upl.up.some(x => x.folder === 'posts' && x.type === 'image/jpeg') && upl.ins.length === 1 && calls.presign.length === pre1, JSON.stringify(upl.up.map(x => [x.folder, x.type, x.size])));

  // ---- untouched video is uploaded as the original file (no re-encode)
  await p.evaluate(() => { window.__ins.length = 0; }); calls.presign.length = 0;
  await p.evaluate(() => window.bmnStudio.openHub()); await sleep(400);
  await p.setInputFiles('#bmnStudio input[data-in="lib"]', [F('clip4.webm')]); await sleep(1500);
  await click(p, '[data-act="toedit"]'); await sleep(800); await click(p, '[data-act="topub"]'); await sleep(900);
  const origSize = require('fs').statSync(F('clip4.webm')).size;
  await click(p, '[data-act="publish"]'); await sleep(3500);
  check(T + 'untouched video is uploaded as the original file', calls.presign.length >= 1 && calls.presign[calls.presign.length - 1].size_bytes === origSize, JSON.stringify(calls.presign.map(x => x.size_bytes)) + ' vs ' + origSize);

  // ---- failure + retry: presign refused
  await p.evaluate(() => { window.__ins.length = 0; });
  await p.route(R2 + '/api/media/presign-video', r => r.fulfill({ status: 500, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"error":"boom"}' }));
  await p.evaluate(() => window.bmnStudio.openHub()); await sleep(400);
  await p.setInputFiles('#bmnStudio input[data-in="lib"]', [F('clip5.webm')]); await sleep(1500);
  await click(p, '[data-act="toedit"]'); await sleep(600); await click(p, '[data-act="topub"]'); await sleep(700);
  await click(p, '[data-act="publish"]'); await sleep(9000);
  const msg = await p.evaluate(() => ({ t: document.querySelector('#bmnStudio [data-status]').textContent, busy: document.getElementById('bmnStudio').classList.contains('busy'), btn: document.querySelector('#bmnStudio [data-act="publish"]').disabled }));
  check(T + 'upload error is shown with a retry hint and the post is kept', /Could not publish/.test(msg.t) && /retry/i.test(msg.t) && !msg.busy && !msg.btn && (await st(p)).n === 1, msg.t.slice(0, 120));

  // ---- back navigation inside the Studio
  await p.evaluate(() => history.back()); await sleep(500);
  check(T + 'browser back goes publish → edit', (await st(p)).step === 'edit');
  await p.evaluate(() => history.back()); await sleep(500);
  check(T + 'browser back goes edit → media', (await st(p)).step === 'select');
  check(T + 'Studio stays open on back (no page reload)', (await st(p)).open && await p.evaluate(() => performance.getEntriesByType('navigation').length <= 1));

  // ---- Escape (desktop keyboards): confirm dialog first, then step back / close
  await p.evaluate(() => document.querySelector('#bmnStudio [data-act="toedit"]').click()); await sleep(600);
  await p.keyboard.press('Escape'); await sleep(400);
  check(T + 'Escape steps back from edit to media', (await st(p)).step === 'select' && (await st(p)).open);
  await p.keyboard.press('Escape'); await sleep(400);
  check(T + 'Escape with a selection asks before discarding', await p.evaluate(() => document.querySelector('#bmnStudio [data-dlg].open') !== null));
  await p.keyboard.press('Escape'); await sleep(400);
  check(T + 'Escape on the dialog keeps the post', (await st(p)).open && (await st(p)).n > 0);

  const bad = u.errs.slice(errs0).filter(e => !/Failed to load resource|net::ERR|ResizeObserver/.test(e));
  check(T + 'no page errors', bad.length === 0, bad.slice(0, 2).join(' | '));
  await u.ctx.close().catch(() => { });
  const r = summary(); console.log('PASS ' + r.pass + '  FAIL ' + r.fail); process.exit(r.fail ? 1 : 0);
})().catch(e => { console.error('CRASH', e); process.exit(2); });
