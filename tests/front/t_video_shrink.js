/* Upload size reduction (bmn-video-shrink.js): Chromium EMULATION only. A real iPhone's encoder (H.264 through Safari's MediaRecorder) and its autoplay rules
 * must be checked on a device. Needs /media/big1440.webm (2560x1440, ~11 MB, 5 s clip with sound). A 4K software-decoded clip is too slow for this headless machine (the module then correctly keeps the original); real phones decode 4K in hardware in MEDIA_DIR; test only. */
const { newUser, check, sleep, summary, close, U } = require('../lib.js');
const { seed } = require('./seed.js');
const DEV = process.env.DEVICE || 'iphone', T = DEV + ' ';
(async () => {
  await seed();
  const u = await newUser(U.A, { settle: 3500, theme: 'dark', scheme: 'dark', device: DEV }); const p = u.p;
  await p.mouse.click(5, 5).catch(() => { });   // a real upload starts from a tap; this gives the page the same permission
  check(T + 'S1: the module is loaded', await p.evaluate(() => !!(window.BMNVideoShrink && BMNVideoShrink.shrink && BMNVideoShrink.plan)));
  const mk = (name) => p.evaluate(async (n) => { const b = await (await fetch('http://localhost:8130/media/' + n)).blob(); window.__f = new File([b], n, { type: b.type }); return { size: b.size, type: b.type }; }, name);
  const big = await mk('big1440.webm');
  const plan = await p.evaluate(() => BMNVideoShrink.plan(window.__f));
  check(T + 'S2: a 2560x1440 clip with a high bit rate is planned for shrinking to 1920x1080', plan.need === true && plan.tw <= 1920 && plan.th <= 1920 && plan.tw === 1920, JSON.stringify(plan));
  const out = await p.evaluate(async () => {
    const prog = []; const t = Date.now();
    const f = await BMNVideoShrink.shrink(window.__f, { onProgress: x => prog.push(+x.toFixed(2)) });
    const url = URL.createObjectURL(f), v = document.createElement('video'); v.muted = true; v.src = url;
    const meta = await new Promise(r => { v.onloadedmetadata = () => r({ w: v.videoWidth, h: v.videoHeight }); v.onerror = () => r(null); setTimeout(() => r(null), 8000) });
    return { name: f.name, size: f.size, type: f.type, ms: Date.now() - t, prog: prog.length, last: prog[prog.length - 1], meta, stats: BMNVideoShrink.stats.last };
  });
  console.log('  info', JSON.stringify(out));
  check(T + 'S3: the result is a different, clearly smaller file (< 40% of the original)', out.name !== 'big1440.webm' && out.size < big.size * 0.4, JSON.stringify({ from: big.size, to: out.size, why: out.stats && out.stats.reason }));
  check(T + 'S4: the result is 1920 wide (scaled down, aspect kept) and still playable', !!out.meta && out.meta.w === 1920 && out.meta.h === 1080, JSON.stringify(out.meta));
  check(T + 'S5: progress was reported', out.prog > 3);
  const small = await mk('clip1.webm');
  const same = await p.evaluate(async () => { const f = await BMNVideoShrink.shrink(window.__f); return { same: f === window.__f, why: BMNVideoShrink.stats.last.reason }; });
  check(T + 'S6: a small clip is left untouched (same file object)', same.same === true, JSON.stringify(same));
  const bad = await p.evaluate(async () => { const f = new File([new Uint8Array(8 * 1024 * 1024)], 'broken.mp4', { type: 'video/mp4' }); const r = await BMNVideoShrink.shrink(f); return { same: r === f, why: BMNVideoShrink.stats.last.reason }; });
  check(T + 'S7: a file that cannot be read keeps the original (never fails the upload)', bad.same === true, JSON.stringify(bad));
  check(T + 'S8: no script errors', u.errs.length === 0, JSON.stringify(u.errs.slice(0, 3)));
  summary(); await close(); process.exit(0);
})();
