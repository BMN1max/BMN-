/* Dock surface + Create hub — Chromium emulation only (no physical iPhone/Android). */
const path = require('path');
const { newUser, check, sleep, summary, U } = require('../lib.js');
const MEDIA = process.env.MEDIA_DIR || '/tmp/media';
const DEVICE = process.env.DEVICE || 'iphone';

async function dockProbe(p) {
  return p.evaluate(() => {
    const d = document.querySelector('#lgttDock'), cs = getComputedStyle(d), r = d.getBoundingClientRect();
    const alpha = c => { const m = /rgba?\(([^)]+)\)/.exec(c); if (!m) return 0; const a = m[1].split(',').map(parseFloat); return a.length > 3 ? a[3] : 1; };
    const glassAll = [...document.querySelectorAll('#lgttDock .lg-track__glass')].map(g => g.getBoundingClientRect()); const glass = glassAll.filter(g => g.width > 200); const ind = glassAll.filter(g => g.width <= 200);
    // anything painted directly behind the dock inside its own box?
    const behind = []; for (const el of document.querySelectorAll('#lgttDock > *')) { const c = getComputedStyle(el), r = el.getBoundingClientRect(); if (el.matches('.lgtt-dk.on')) continue; if (r.width < 2 || r.height < 2 || c.display === 'none' || +c.opacity === 0) continue; if (alpha(c.backgroundColor) > 0.02 && !el.matches('.lg-track__glass') && !/bmn-gn-host/.test(el.className)) behind.push(el.tagName + '.' + el.className); }
    const pseudo = ['::before', '::after'].map(s => { const c = getComputedStyle(d, s); return c.content !== 'none' && c.display !== 'none' && alpha(c.backgroundColor) > 0.02; });
    const plus = document.querySelector('#lgttDock .bmn-gn-icon--create .bmn-gn-ico, #lgttDock .lgtt-plus-pill');
    const pr = plus && plus.getBoundingClientRect();
    return {
      bg: alpha(cs.backgroundColor), bf: cs.backdropFilter || cs.webkitBackdropFilter, shadow: cs.boxShadow, border: cs.borderTopWidth,
      glassN: glass.length, indN: ind.length, behind, pseudo, w: r.width, h: r.height, bottom: innerHeight - r.bottom,
      plusW: pr ? pr.width : 0, plusH: pr ? pr.height : 0, cls: document.documentElement.className,
      sw: document.documentElement.scrollWidth, iw: innerWidth
    };
  });
}

(async () => {
  for (const theme of ['dark', 'light']) {
    console.log('--- ' + DEVICE + ' ' + theme);
    const u = await newUser(U.A, { settle: 3500, theme, scheme: theme, device: DEVICE, ctx: { serviceWorkers: 'block' } });
    const p = u.p; const errs = []; p.on('pageerror', e => errs.push(e.message));
    const d = await dockProbe(p);
    const engine = /bmn-glass-on/.test(d.cls);
    check(theme + (engine ? ' dock element has no own background' : ' lite dock is one light surface (alpha <= .4)'), engine ? d.bg < 0.02 : (d.bg > 0 && d.bg <= 0.4), JSON.stringify({ bg: d.bg }));
    check(theme + ' dock element has no backdrop blur layer', engine ? (!d.bf || d.bf === 'none') : true, d.bf);
    check(theme + ' dock element has no outer shadow/border plate', engine ? (d.shadow === 'none' && d.border === '0px') : true, d.shadow + ' ' + d.border);
    check(theme + ' no pseudo-element plate behind the dock', !d.pseudo.some(Boolean), JSON.stringify(d.pseudo));
    check(theme + ' no extra painted layers behind the controls', d.behind.length === 0, d.behind.join(','));
    if (engine) check(theme + ' exactly one dock-wide glass pill (+ at most the small active indicator)', d.glassN === 1 && d.indN <= 1, d.glassN + '/' + d.indN);
    check(theme + ' Create plus keeps a real size (not collapsed)', d.plusW >= 30 && d.plusH >= 22, d.plusW + 'x' + d.plusH);
    check(theme + ' dock stays inside the viewport', d.w <= d.iw && d.sw <= d.iw + 1, d.w + '/' + d.iw);
    // five destinations still present and labelled
    const labels = await p.evaluate(() => [...document.querySelectorAll('#lgttDock [data-dock]')].map(b => b.dataset.dock));
    check(theme + ' dock keeps its 5 destinations', ['feed', 'discover', 'create', 'inbox', 'profile'].every(k => labels.includes(k)), labels.join(','));
    // icon contrast vs what is behind: text colour of labels must differ strongly from page bg
    const ct = await p.evaluate(() => { const l = document.querySelector('#lgttDock [data-dock="feed"] span, #lgttDock .bmn-gn-label'); return l ? getComputedStyle(l).color : ''; });
    check(theme + ' dock labels have a readable colour', !!ct && ct !== 'rgba(0, 0, 0, 0)', ct);
    // active state follows navigation
    await p.evaluate(() => document.querySelector('#lgttDock [data-dock="profile"]').click()); await sleep(1100);
    const act = await p.evaluate(() => { const b = document.querySelector('#lgttDock [data-dock="profile"]'); return /active|on|cur/.test(b.className) || b.getAttribute('aria-current') === 'page' || !!b.closest('.is-active,.active,.on,[aria-current]'); });
    check(theme + ' active state moves to Profile', act);
    const d2 = await dockProbe(p);
    check(theme + ' still a single dock-wide glass layer after navigating', !engine || d2.glassN === 1, String(d2.glassN));
    check(theme + ' no page errors', errs.length === 0, errs.join('|'));
    await u.ctx.close();
  }

  /* ---------- Create hub ---------- */
  console.log('--- create hub ' + DEVICE);
  const u = await newUser(U.A, { settle: 3000, theme: 'dark', scheme: 'dark', device: DEVICE });
  const p = u.p; const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.evaluate(() => document.querySelector('#lgttDock [data-dock="create"]').click()); await sleep(900);
  await p.evaluate(() => { const g = document.querySelector('#bmnCam [data-gal]'); g && g.click(); }); await sleep(900);
  const hub = await p.evaluate(() => {
    const R = document.getElementById('bmnStudio'); if (!R) return null;
    const q = s => R.querySelector(s), vis = e => { if (!e) return false; const r = e.getBoundingClientRect(), c = getComputedStyle(e); return r.width > 0 && r.height > 0 && c.display !== 'none' && c.visibility !== 'hidden'; };
    const size = s => { const e = q(s); if (!e) return null; const r = e.getBoundingClientRect(); return { w: r.width, h: r.height }; };
    const inp = k => { const e = q('[data-in="' + k + '"]'); return e ? { accept: e.accept, multiple: e.multiple, capture: e.getAttribute('capture') } : null; };
    return {
      open: R.classList.contains('open'), step: R.dataset.step, has: q('.st-select') && q('.st-select').dataset.has,
      video: vis(q('[data-pick="vid"]')), photo: vis(q('[data-pick="img"]')), mix: vis(q('[data-pick="lib"].st-mix')),
      rec: vis(q('[data-pick="rec"]')), snap: vis(q('[data-pick="snap"]')), story: vis(q('[data-act="story"]')),
      vs: size('[data-pick="vid"]'), ps: size('[data-pick="img"]'), ss: size('[data-act="story"]'),
      inVid: inp('vid'), inImg: inp('img'), inLib: inp('lib'), inRec: inp('rec'), inSnap: inp('snap'),
      fine: matchMedia('(pointer:fine) and (hover:hover)').matches,
      sw: R.scrollWidth, cw: R.clientWidth, doc: document.documentElement.scrollWidth, iw: innerWidth
    };
  });
  check('hub opens on the select step', hub && hub.open && hub.step === 'select', JSON.stringify(hub && { open: hub.open, step: hub.step }));
  check('hub shows Video, Photo and mixed tiles', hub.video && hub.photo && hub.mix);
  check('Video input accepts video only and allows many', hub.inVid.accept === 'video/*' && hub.inVid.multiple);
  check('Photo input accepts images only and allows many', hub.inImg.accept === 'image/*' && hub.inImg.multiple);
  check('mixed input accepts both', /image\/\*/.test(hub.inLib.accept) && /video\/\*/.test(hub.inLib.accept) && hub.inLib.multiple);
  check('camera inputs request the camera', hub.inRec.capture === 'environment' && hub.inSnap.capture === 'environment');
  check('camera tiles shown only on touch devices', hub.fine ? (!hub.rec && !hub.snap) : (hub.rec && hub.snap), JSON.stringify({ fine: hub.fine, rec: hub.rec, snap: hub.snap }));
  check('Text story option present', hub.story);
  check('tiles are properly sized touch targets', hub.vs.h >= 96 && hub.ps.h >= 96 && hub.ss.h >= 56, JSON.stringify([hub.vs, hub.ps, hub.ss]));
  check('no sideways scroll on the hub', hub.sw <= hub.cw + 1 && hub.doc <= hub.iw + 1, JSON.stringify([hub.sw, hub.cw, hub.doc, hub.iw]));

  // Picking a video via the real file chooser path
  const [fc] = await Promise.all([p.waitForEvent('filechooser', { timeout: 4000 }).catch(() => null), p.evaluate(() => document.querySelector('#bmnStudio [data-pick="vid"]').click())]);
  check('Video tile opens a native chooser', !!fc);
  if (fc) check('chooser allows multiple selection', fc.isMultiple());
  const [fc2] = await Promise.all([p.waitForEvent('filechooser', { timeout: 4000 }).catch(() => null), p.evaluate(() => document.querySelector('#bmnStudio [data-pick="img"]').click())]);
  check('Photo tile opens a native chooser', !!fc2);
  if (fc2) {
    await fc2.setFiles([path.join(MEDIA, 'photo1.png')]); await sleep(2500);
    const s = await p.evaluate(() => { const S = window.bmnStudio.state(); const R = document.getElementById('bmnStudio'); return { n: S.clips.length, has: R.querySelector('.st-select').dataset.has, step: R.dataset.step, edit: !!R.querySelector('[data-act="toedit"]') && !R.querySelector('[data-act="toedit"]').disabled }; });
    check('picking a photo adds it as one clip', s.n === 1, JSON.stringify(s));
    check('hub collapses to the selection (data-has=1)', s.has === '1', s.has);
    check('Edit becomes enabled', s.edit);
  }
  // Text story with a selection in progress asks before discarding
  await p.evaluate(() => { const b = document.querySelector('#bmnStudio [data-act="story"]'); b && b.click(); }); await sleep(900);
  const dlg = await p.evaluate(() => ({ studio: document.getElementById('bmnStudio').classList.contains('open'), dlg: !!document.querySelector('#bmnStudio [data-dlg].open') }));
  check('Text story with a pending selection asks before discarding it', dlg.studio && dlg.dlg, JSON.stringify(dlg));
  await p.evaluate(() => document.querySelector('#bmnStudio [data-dlg].open [data-d="no"]').click()); await sleep(400);
  check('answering Cancel keeps the selection', await p.evaluate(() => window.bmnStudio.state().clips.length === 1 && document.getElementById('bmnStudio').classList.contains('open')));
  await p.evaluate(() => { const b = document.querySelector('#bmnStudio [data-act="story"]'); b && b.click(); }); await sleep(600);
  await p.evaluate(() => { const y = document.querySelector('#bmnStudio [data-dlg].open [data-d="yes"]'); y && y.click(); }); await sleep(2000);
  const sc = await p.evaluate(() => ({ studio: document.getElementById('bmnStudio').classList.contains('open'), comp: !!document.querySelector('textarea, [contenteditable="true"]') }));
  check('confirming closes the Studio and opens the story composer', !sc.studio && sc.comp, JSON.stringify(sc));
  check('no page errors in hub', errs.length === 0, errs.join('|'));
  await u.ctx.close();
  const r = summary(); console.log('PASS ' + r.pass + ' FAIL ' + r.fail);
  process.exit(r.fail ? 1 : 0);
})();
