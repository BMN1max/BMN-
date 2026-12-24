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
  await sleep(1300);
  await p.evaluate(() => document.getElementById('bmVnGo').click()); await sleep(2500);
  const bub = await p.evaluate(() => { const v = document.querySelector('#bmnMsg .bm-vn'); return v ? { p: v.dataset.p || '', d: v.dataset.d || '', play: !!v.querySelector('.bm-vn-play') } : null; });
  check(T + 'V2: a voice bubble with a play button is in the chat', !!bub && bub.play, JSON.stringify(bub));
  const row = await p.evaluate(async () => { const r = await window.bmnSupabase.from('messages').select('*').order('created_at', { ascending: false }).limit(1); return JSON.stringify(r.data || r.error); });
  check(T + 'V3: it was saved as a bmn-voice message', /bmn-voice:/.test(row), row.slice(0, 160));
  check(T + 'V4: bar closes after sending', await p.evaluate(() => getComputedStyle(document.getElementById('bmVnBar')).display === 'none'));
  // cancel path
  await p.evaluate(() => document.getElementById('bmMic').click()); await sleep(900);
  const n0 = await p.evaluate(() => document.querySelectorAll('#bmnMsg .bm-vn').length);
  await p.evaluate(() => document.getElementById('bmVnDel').click()); await sleep(700);
  check(T + 'V5: deleting a recording sends nothing', await p.evaluate(n => document.querySelectorAll('#bmnMsg .bm-vn').length === n && getComputedStyle(document.getElementById('bmVnBar')).display === 'none', n0));
  check(T + 'V6: no page errors', errs.length === 0, errs.join(' | '));
  await u.ctx.close(); summary(); process.exit(0);
})();
