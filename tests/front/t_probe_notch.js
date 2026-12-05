// Diagnostic probe (TEST ONLY): emulate an iPhone notch (safe-area top 59px, bottom 34px) and list what paints over the
// top strip and the bottom edge, and where the video and the controls sit.
const { newUser, sleep, close } = require('../lib.js');
const { seed, U } = require('./seed.js');
const OUT = process.env.OUT || __dirname + '/shots';
(async () => {
  await seed();
  const u = await newUser(U.A, { settle: 3000 });
  const p = u.p;
  const cdp = await p.context().newCDPSession(p);
  let ok = 'yes';
  try { await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 59, bottom: 34, left: 0, right: 0 } }); } catch (e) { ok = 'NO: ' + e.message; }
  console.log('safe-area override:', ok);
  await sleep(1500);
  await p.screenshot({ path: OUT + '/' + (process.env.TAG || 'notch') + '-iphone.png' });
  const r = await p.evaluate(() => {
    const t = document.createElement('div'); t.style.cssText = 'position:fixed;top:0;height:env(safe-area-inset-top);padding-bottom:env(safe-area-inset-bottom)'; document.body.appendChild(t);
    const sat = getComputedStyle(t).height, sab = getComputedStyle(t).paddingBottom; t.remove();
    const desc = e => e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + (e.className && typeof e.className === 'string' ? '.' + e.className.trim().split(/\s+/).slice(0, 3).join('.') : '');
    const painted = e => { const s = getComputedStyle(e); const bg = s.backgroundColor, bf = s.backdropFilter || s.webkitBackdropFilter, bi = s.backgroundImage; return (bg && !/rgba\(0, 0, 0, 0\)|transparent/.test(bg)) || (bf && bf !== 'none') || (bi && bi !== 'none') ? { bg, bf, bi: bi && bi.slice(0, 60), op: s.opacity } : null; };
    const seen = new Map();
    [3, 20, 45, 58].forEach(y => [10, 120, 195, 280, 380].forEach(x => {
      document.elementsFromPoint(x, y).forEach(e => { if (e === document.documentElement || e === document.body) return; const pp = painted(e); if (!pp) return; const k = desc(e); if (!seen.has(k)) { const b = e.getBoundingClientRect(); seen.set(k, Object.assign({ el: k, rect: [Math.round(b.top), Math.round(b.bottom), Math.round(b.left), Math.round(b.right)], z: getComputedStyle(e).zIndex }, pp)); } });
    }));
    const v = document.querySelector('#lgttTrack .lgtt-slide.is-active video'), vr = v && v.getBoundingClientRect();
    const box = s => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); return [Math.round(b.top), Math.round(b.bottom), Math.round(b.left), Math.round(b.right)]; };
    return { sat, sab, inner: [innerWidth, innerHeight], cls: document.documentElement.className, bodyCls: document.body.className, top: [...seen.values()], video: vr && [Math.round(vr.top), Math.round(vr.bottom)], stage: box('#lgttStage'), lgtt: box('#lgtt'), tabs: box('#lgttTabs'), topRow: box('.lgtt-top-row'), search: box('[data-act="goto-discover"]'), dock: box('#lgttDock'), side: box('.lgtt-slide.is-active .lgtt-side'), meta: box('.lgtt-slide.is-active .lgtt-meta'), prog: box('.lgtt-slide.is-active .lgtt-prog') };
  });
  console.log(JSON.stringify(r, null, 1));
  await close();
})().catch(async e => { console.error(e); await close(); process.exit(1); });
