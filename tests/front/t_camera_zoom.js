/* Camera zoom: stop chips + Apple-style circular dial, range from the camera's own capabilities, photo = what you saw (no zoomed-out blur).
 * Chromium EMULATION only: the camera is a canvas.captureStream() stand-in with scripted capabilities. It proves the logic, not a phone lens. TEST ONLY. */
const { newUser, check, sleep, summary, U } = require('../lib.js');
const DEVICE = process.env.DEVICE || 'iphone', T = DEVICE + ' ';
const click = (p, sel) => p.evaluate(s => document.querySelector(s).click(), sel);
const vis = (p, sel) => p.evaluate(s => { const e = document.querySelector(s); if (!e) return false; const r = e.getBoundingClientRect(), c = getComputedStyle(e); return r.width > 0 && r.height > 0 && c.display !== 'none' && c.visibility !== 'hidden' && !e.hidden && c.opacity !== '0'; }, sel);
const chips = p => p.evaluate(() => [...document.querySelectorAll('#bmnCam .bmn-cam-zoom button')].map(b => b.dataset.z));
const zoom = p => p.evaluate(() => Number(document.getElementById('bmnCam').dataset.zoom));
async function boot(caps) {
  const u = await newUser(U.A, { settle: 3000, theme: 'dark', scheme: 'dark', device: DEVICE }); const p = u.p;
  await p.evaluate(c => {
    window.__cons = []; window.__zcaps = c;
    navigator.mediaDevices.getUserMedia = async () => {
      const cv = document.createElement('canvas'); cv.width = 640; cv.height = 480; const x = cv.getContext('2d');
      /* left half red, right half blue, so a crop can be measured */
      const iv = setInterval(() => { x.fillStyle = '#d22'; x.fillRect(0, 0, 320, 480); x.fillStyle = '#22d'; x.fillRect(320, 0, 320, 480); x.fillStyle = '#fff'; x.fillRect(300, 220, 40, 40); }, 33);
      const st = cv.captureStream(30); const vt = st.getVideoTracks()[0];
      vt.getCapabilities = () => Object.assign({ width: { min: 320, max: 4032 }, height: { min: 240, max: 3024 } }, window.__zcaps);
      vt.applyConstraints = async k => { window.__cons.push(JSON.stringify(k)); };
      st.getTracks().forEach(t => { const s = t.stop.bind(t); t.stop = () => { clearInterval(iv); s(); }; });
      return st;
    };
  }, caps);
  return { u, p };
}
const open = async p => { await click(p, '#lgttDock [data-dock="create"]'); await sleep(1500); };
const shut = async p => { await click(p, '#bmnCam [data-x]'); await sleep(700); };
const swipeDial = async (p, dx) => {
  const r = await p.evaluate(() => { const w = document.querySelector('#bmnCam .bmn-cam-dial-wheel').getBoundingClientRect(); return { x: w.left + w.width / 2, y: w.top + w.height * .7 }; });
  const cdp = await p.context().newCDPSession(p); const pt = x => [{ x: Math.round(x), y: Math.round(r.y), id: 1 }];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(r.x) });
  for (let i = 1; i <= 14; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt(r.x + dx * i / 14) }); await sleep(16); }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await cdp.detach().catch(() => { });
};
(async () => {
  // ---------------- A. a lens that really zooms to 30x
  let { u, p } = await boot({ zoom: { min: .5, max: 30 } }); let errs0 = u.errs.length;
  await open(p);
  let c = await chips(p);
  check(T + 'A: stops follow the camera: .5 1 2 5 10 30 (no 100x, the lens stops at 30x)', JSON.stringify(c) === JSON.stringify(['0.5', '1', '2', '5', '10', '30']), JSON.stringify(c));
  check(T + 'A: starts at 1x', Math.abs(await zoom(p) - 1) < .02);
  check(T + 'A: the active chip is yellow and shows the value', await p.evaluate(() => { const b = document.querySelector('#bmnCam .bmn-cam-zoom [aria-pressed="true"]'); return !!b && getComputedStyle(b).color === 'rgb(255, 214, 10)' && /1/.test(b.textContent); }));
  await click(p, '#bmnCam .bmn-cam-zoom [data-z="5"]'); await sleep(700);
  check(T + 'A: tapping 5 glides to 5x and asks the real lens for it', Math.abs(await zoom(p) - 5) < .1 && await p.evaluate(() => window.__cons.some(k => /"zoom":5(\.0+)?\b/.test(k) || /"zoom":4\.9/.test(k))), String(await zoom(p)) + ' ' + await p.evaluate(() => window.__cons.slice(-2).join(' ')));
  check(T + 'A: no dial yet', !(await vis(p, '#bmnCam .bmn-cam-dial')));
  await click(p, '#bmnCam .bmn-cam-zoom [aria-pressed="true"]'); await sleep(600);
  check(T + 'A: tapping the active chip opens the circular dial', await vis(p, '#bmnCam .bmn-cam-dial') && await p.evaluate(() => document.getElementById('bmnCam').classList.contains('zdial')));
  check(T + 'A: the dial shows the same value as the camera', await p.evaluate(() => /5/.test(document.querySelector('#bmnCam .bmn-cam-dial-val').textContent)));
  check(T + 'A: dial ticks cover the range (.5 up to 30x, labelled)', await p.evaluate(() => { const l = [...document.querySelectorAll('#bmnCam .bmn-cam-dial-ring b')].map(b => b.textContent); return l.includes('1×') && l.includes('10×') && l.includes('30×') && !l.includes('100×'); }));
  const z0 = await zoom(p); await swipeDial(p, -260); await sleep(200); const z1 = await zoom(p);
  check(T + 'A: dragging the dial left zooms in (' + z0.toFixed(1) + ' to ' + z1.toFixed(1) + ')', z1 > z0 * 1.4, z0 + ' -> ' + z1);
  check(T + 'A: dial label follows the zoom', await p.evaluate(z => { const t = document.querySelector('#bmnCam .bmn-cam-dial-val').textContent.replace('×', ''); return Math.abs(parseFloat(t) - z) <= (z < 10 ? .06 : .51); }, z1));
  await swipeDial(p, -900); await sleep(200);
  check(T + 'A: it stops at the lens limit (30x), never beyond', Math.abs(await zoom(p) - 30) < .3 && await p.evaluate(() => Math.max(...window.__cons.map(k => (/"zoom":([\d.]+)/.exec(k) || [0, 0])[1]).map(Number)) <= 30.001));
  await swipeDial(p, 2000); await sleep(200);
  check(T + 'A: and at the bottom stops at .5x', Math.abs(await zoom(p) - .5) < .02, String(await zoom(p)));
  check(T + 'A: the dial closes by itself after a moment', await (async () => { await sleep(3200); return !(await vis(p, '#bmnCam .bmn-cam-dial')); })());
  // photo mode on a real 30x lens: range reaches 30 and the dial/chips stay
  await click(p, '#bmnCam [data-m="photo"]'); await sleep(600);
  c = await chips(p);
  check(T + 'A: photo mode keeps the 30x lens range', c.includes('30') && c.includes('10'), JSON.stringify(c));
  check(T + 'A: entering photo asks for the sharpest picture (about 8 MP, not 4K) and video goes back to 1080p', await p.evaluate(() => window.__cons.some(k => /"width":\{"ideal":3264\}|"height":\{"ideal":3264\}/.test(k))));
  await click(p, '#bmnCam [data-m="60"]'); await sleep(600);
  check(T + 'A: back to video: 1080p requested again', await p.evaluate(() => window.__cons.slice(-3).some(k => /1920/.test(k) && /1080/.test(k))), await p.evaluate(() => window.__cons.slice(-3).join(' ')));
  check(T + 'A: no page errors', u.errs.length === errs0, u.errs.slice(errs0).join(' | '));
  await u.ctx.close();

  // ---------------- B. a weaker lens (4x): video stops at 4x, photos reach 10x digitally
  ({ u, p } = await boot({ zoom: { min: 1, max: 4 } })); errs0 = u.errs.length;
  await open(p);
  c = await chips(p);
  check(T + 'B: video mode only offers what the lens can do (1 2)', JSON.stringify(c) === JSON.stringify(['1', '2']), JSON.stringify(c));
  await click(p, '#bmnCam [data-m="photo"]'); await sleep(700);
  c = await chips(p);
  check(T + 'B: photo mode reaches 10x on any phone (1 2 5 10)', JSON.stringify(c) === JSON.stringify(['1', '2', '5', '10']), JSON.stringify(c));
  await click(p, '#bmnCam .bmn-cam-zoom [data-z="10"]'); await sleep(800);
  const tr = await p.evaluate(() => ({ z: Number(document.getElementById('bmnCam').dataset.zoom), t: document.querySelector('#bmnCam .bmn-cam-v').style.transform, hw: Math.max(...window.__cons.map(k => (/"zoom":([\d.]+)/.exec(k) || [0, 0])[1]).map(Number)) }));
  check(T + 'B: 10x = the real lens at 4x plus 2.5x digital (preview shows it)', Math.abs(tr.z - 10) < .1 && tr.hw <= 4.001 && /scale\(2\.5/.test(tr.t), JSON.stringify(tr));
  await click(p, '#bmnCam [data-r]'); await sleep(1500);
  const ph = await p.evaluate(async () => { const i = document.querySelector('#bmnCam .bmn-cam-prev img'); await i.decode().catch(() => { }); return { w: i.naturalWidth, h: i.naturalHeight, fit: i.style.objectFit }; });
  check(T + 'B: the saved 10x photo is the centre crop, not a zoomed-out frame (640x480 / 10 digital x 4 lens handled: 640/2.5 wide)', Math.abs(ph.w - 256) <= 2 && Math.abs(ph.h - 192) <= 2, JSON.stringify(ph));
  await click(p, '#bmnCam [data-retake]'); await sleep(900);
  await click(p, '#bmnCam [data-m="60"]'); await sleep(700);
  check(T + 'B: switching to video clamps the zoom to the real lens (4x max, digital part dropped)', await p.evaluate(() => { const d = document.getElementById('bmnCam'); return Number(d.dataset.zoom) <= 4.001 && document.querySelector('#bmnCam .bmn-cam-v').style.transform === 'none'; }));
  check(T + 'B: no page errors', u.errs.length === errs0, u.errs.slice(errs0).join(' | '));
  await u.ctx.close();

  // ---------------- C. no zoom support (typical iPhone Safari): honest, photos only
  ({ u, p } = await boot({})); errs0 = u.errs.length;
  await open(p);
  check(T + 'C: no real zoom -> no zoom control in video mode (nothing is promised that is not recorded)', !(await vis(p, '#bmnCam .bmn-cam-zoom')));
  await click(p, '#bmnCam [data-m="photo"]'); await sleep(700);
  c = await chips(p);
  check(T + 'C: photo mode still offers 1 2 5 10 (digital, saved into the picture)', JSON.stringify(c) === JSON.stringify(['1', '2', '5', '10']) && await vis(p, '#bmnCam .bmn-cam-zoom'), JSON.stringify(c));
  await click(p, '#bmnCam .bmn-cam-zoom [data-z="2"]'); await sleep(700);
  await click(p, '#bmnCam [data-r]'); await sleep(1500);
  let ph2 = await p.evaluate(async () => { const i = document.querySelector('#bmnCam .bmn-cam-prev img'); await i.decode().catch(() => { }); const c = document.createElement('canvas'); c.width = i.naturalWidth; c.height = i.naturalHeight; const x = c.getContext('2d'); x.drawImage(i, 0, 0); const d = x.getImageData(2, c.height / 2, 1, 1).data, e = x.getImageData(c.width - 3, c.height / 2, 1, 1).data; return { w: i.naturalWidth, h: i.naturalHeight, left: [d[0], d[2]], right: [e[0], e[2]] }; });
  check(T + 'C: 2x photo is half the frame (320x240) and still shows both halves of the scene', Math.abs(ph2.w - 320) <= 2 && Math.abs(ph2.h - 240) <= 2 && ph2.left[0] > ph2.left[1] && ph2.right[1] > ph2.right[0], JSON.stringify(ph2));
  await click(p, '#bmnCam [data-retake]'); await sleep(900);
  // fill / fit: the photo is cut exactly like the live view
  await click(p, '#bmnCam .bmn-cam-zoom [data-z="1"]'); await sleep(500);
  const fit0 = await p.evaluate(() => document.querySelector('#bmnCam .bmn-cam-v').style.objectFit);
  await click(p, '#bmnCam [data-r]'); await sleep(1500);
  const p1 = await p.evaluate(async () => { const i = document.querySelector('#bmnCam .bmn-cam-prev img'); await i.decode().catch(() => { }); return { w: i.naturalWidth, h: i.naturalHeight, fit: i.style.objectFit }; });
  check(T + 'C: live view and photo agree (' + fit0 + '): ' + (fit0 === 'contain' ? 'whole 640x480 frame, shown "contain"' : 'cropped like the screen, shown "cover"'), fit0 === 'contain' ? (p1.w === 640 && p1.h === 480 && p1.fit === 'contain') : (p1.fit === 'cover'), JSON.stringify(p1));
  await click(p, '#bmnCam [data-retake]'); await sleep(900);
  await click(p, '#bmnCam [data-fit]'); await sleep(300);
  const fit1 = await p.evaluate(() => document.querySelector('#bmnCam .bmn-cam-v').style.objectFit);
  await click(p, '#bmnCam [data-r]'); await sleep(1500);
  const p2 = await p.evaluate(async () => { const i = document.querySelector('#bmnCam .bmn-cam-prev img'); await i.decode().catch(() => { }); const b = document.getElementById('bmnCam').getBoundingClientRect(); return { w: i.naturalWidth, h: i.naturalHeight, fit: i.style.objectFit, screen: b.width / b.height }; });
  check(T + 'C: after toggling Fit/Fill the photo follows the new view (' + fit1 + ')', fit1 === 'cover' ? (p2.fit === 'cover' && Math.abs(p2.w / p2.h - p2.screen) < .03) : (p2.fit === 'contain' && p2.w === 640), JSON.stringify(p2));
  check(T + 'C: the review picture is not blurred / downscaled (decoded at full size: ' + p2.w + 'x' + p2.h + ')', p2.h >= 400);
  check(T + 'C: no page errors', u.errs.length === errs0, u.errs.slice(errs0).join(' | '));
  await u.ctx.close();

  const r = summary(); console.log(JSON.stringify(r)); process.exit(r.fail ? 1 : 0);
})().catch(e => { console.error('CRASH', e); process.exit(2); });
