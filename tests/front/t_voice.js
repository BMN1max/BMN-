/* Voice notes in messages: record -> send -> bubble -> play. Chromium + a synthetic microphone (a generated tone) and the fixture backend.
   A real iPhone microphone / Safari MediaRecorder cannot be exercised here (UNVERIFIED on device). */
const { newUser, check, sleep, summary } = require('../lib.js');
const { seedMessages, U } = require('./msg_seed.js');
const DEV = process.env.DEVICE || 'iphone', T = DEV + ' ';
(async () => {
  await seedMessages({ long: 5 }); const errs = [];
  const init = `(()=>{const md=navigator.mediaDevices||(navigator.mediaDevices={});md.getUserMedia=async()=>{const ac=new (window.AudioContext||webkitAudioContext)();const o=ac.createOscillator();const d=ac.createMediaStreamDestination();o.connect(d);o.start();return d.stream;};})();`;
  const u = await newUser(U.A, { settle: 3200, theme: 'dark', scheme: 'dark', device: DEV === 'iphone' ? undefined : DEV, init }), p = u.p;
  p.on('pageerror', e => errs.push(String(e).slice(0, 200)));
  await p.evaluate(() => document.querySelector('#lgttDock [data-dock="inbox"]').click()); await sleep(1800);
  await p.evaluate(() => document.querySelector('#bmnMsg .bm-row[data-peer]').click()); await sleep(1800);
  check(T + 'V0: chat open with a mic button when the box is empty', await p.evaluate(() => { const m = document.getElementById('bmMic'); return !!m && getComputedStyle(m).display !== 'none'; }));
  await p.evaluate(() => document.getElementById('bmMic').click()); await sleep(1500);
  check(T + 'V1: recorder bar appears and a timer runs', await p.evaluate(() => { const b = document.getElementById('bmVnBar'); return !!b && getComputedStyle(b).display !== 'none' && /\d:\d\d/.test(document.getElementById('bmVnTime').textContent); }));
  const vis = () => p.evaluate(() => { const r = id => { const e = document.getElementById(id); if (!e) return false; const b = e.getBoundingClientRect(), cs = getComputedStyle(e); if (cs.display === 'none' || cs.visibility === 'hidden' || b.width < 4 || b.height < 4) return false; for (let n = e.parentElement; n; n = n.parentElement) if (getComputedStyle(n).display === 'none') return false; return b.bottom > 0 && b.top < innerHeight; }; return { bar: r('bmVnBar'), go: r('bmVnGo'), del: r('bmVnDel'), mic: r('bmMic'), input: r('bmInput') }; });
  const rv = await vis();
  check(T + 'V1b: while recording the bar, its delete and send buttons are REALLY on screen (not just display!=none on a hidden parent)', rv.bar && rv.go && rv.del, JSON.stringify(rv));
  await sleep(1300);
  await p.evaluate(() => document.getElementById('bmVnGo').click()); await sleep(2500);
  const bub = await p.evaluate(() => { const v = document.querySelector('#bmnMsg .bm-vn'); return v ? { p: v.dataset.p || '', d: v.dataset.d || '', play: !!v.querySelector('.bm-vn-play') } : null; });
  check(T + 'V2: a voice bubble with a play button is in the chat', !!bub && bub.play, JSON.stringify(bub));
  const row = await p.evaluate(async () => { const r = await window.bmnSupabase.from('messages').select('*').order('created_at', { ascending: false }).limit(1); return JSON.stringify(r.data || r.error); });
  check(T + 'V3: it was saved as a bmn-voice message', /bmn-voice:/.test(row), row.slice(0, 160));
  check(T + 'V4: bar closes after sending', await p.evaluate(() => getComputedStyle(document.getElementById('bmVnBar')).display === 'none'));
  const av = await vis();
  check(T + 'V4b: after sending, the message box and the mic are back on screen', av.input && av.mic && !av.bar, JSON.stringify(av));
  // cancel path
  await p.evaluate(() => document.getElementById('bmMic').click()); await sleep(900);
  const n0 = await p.evaluate(() => document.querySelectorAll('#bmnMsg .bm-vn').length);
  check(T + 'V5a: while recording again the bar is really visible', (await vis()).bar);
  await p.evaluate(() => document.getElementById('bmVnDel').click()); await sleep(700);
  check(T + 'V5: deleting a recording sends nothing', await p.evaluate(n => document.querySelectorAll('#bmnMsg .bm-vn').length === n && getComputedStyle(document.getElementById('bmVnBar')).display === 'none', n0));
  const dv = await vis();
  check(T + 'V5b: after deleting, the message box and the mic are back on screen', dv.input && dv.mic && !dv.bar, JSON.stringify(dv));
  // failure paths: the box and the mic must always come back
  await p.evaluate(() => { window.__gum = navigator.mediaDevices.getUserMedia; navigator.mediaDevices.getUserMedia = () => Promise.reject(Object.assign(new Error('denied'), { name: 'NotAllowedError' })); });
  await p.evaluate(() => document.getElementById('bmMic').click()); await sleep(900);
  const fd = await vis();
  check(T + 'V7: microphone denied -> box and mic stay on screen, nothing stuck in recording mode', fd.input && fd.mic && !fd.bar && await p.evaluate(() => !document.getElementById('bmForm').classList.contains('vn-rec') && /blocked/i.test(document.getElementById('bmNote').textContent)), JSON.stringify(fd));
  await p.evaluate(() => { navigator.mediaDevices.getUserMedia = window.__gum; window.__mrs = MediaRecorder.prototype.start; MediaRecorder.prototype.start = function () { throw new Error('boom'); }; });
  await p.evaluate(() => document.getElementById('bmMic').click()); await sleep(900);
  const fs = await vis();
  check(T + 'V8: recorder refuses to start -> box and mic stay on screen', fs.input && fs.mic && !fs.bar && await p.evaluate(() => !document.getElementById('bmForm').classList.contains('vn-rec')), JSON.stringify(fs));
  await p.evaluate(() => { MediaRecorder.prototype.start = window.__mrs; });
  await p.evaluate(() => document.getElementById('bmMic').click()); await sleep(900);
  check(T + 'V9a: recording works again after a failure', (await vis()).bar);
  await p.evaluate(() => { const b = document.getElementById('bmBack'); if (b) b.click(); }); await sleep(900);
  check(T + 'V9b: going back while recording ended the recording', await p.evaluate(() => !document.getElementById('bmForm').classList.contains('vn-rec')));
  await p.evaluate(() => document.querySelector('#bmnMsg .bm-row[data-peer]').click()); await sleep(1500);
  const fb = await vis();
  check(T + 'V9: leaving the chat while recording stops it; back in the chat the box and mic are there', fb.input && fb.mic && !fb.bar, JSON.stringify(fb));
  check(T + 'V6: no page errors', errs.length === 0, errs.join(' | '));
  await u.ctx.close(); summary(); process.exit(0);
})();
