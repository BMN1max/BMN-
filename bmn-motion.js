/*!
 * BMN Motion: iOS 26 style "liquid" open / close for sheets, panels, menus and overlays.
 *
 * One small module, no dependencies, no second glass system. Existing surfaces keep their own markup and glass material; they only call
 *   BMNMotion.enter(node, {kind, target})   right after they show themselves
 *   BMNMotion.exit(node,  {kind, target, finish})   instead of hiding themselves at once (returns true when it took over; finish() hides the node)
 *
 * Opening: the surface grows out of the control that was tapped (transform-origin = that control), with a damped spring and a slight
 * squash and stretch (height lags width) so it reads as a liquid, plus a short edge-light that sweeps across the rim.
 * Closing: it is pulled back into the same control, accelerating, and fades at the very end.
 *
 * Only transform and opacity are animated (compositor only, no layout). Nothing runs while a surface is hidden. Every animation is a WAAPI
 * animation that is cancelled if the surface is reopened or closed again, so there is never a stuck, half-open or double-open surface.
 *
 * Modes (chosen live, per call):
 *   full  iPhone / desktop with the full glass tier: spring + squash + rim light
 *   lite  Android / low-end / frame-governor level 1: plain scale + fade, shorter, no rim, no squash
 *   fade  prefers-reduced-motion, or the saver level: opacity only, about 0.14 s
 *   off   ?motion=off (remembered) or no Web Animations support: the surfaces use their own CSS exactly as before
 */
(function () {
  'use strict';
  if (window.BMNMotion) return;
  var W = window, D = document, root = D.documentElement;

  var stats = { entered: 0, exited: 0, running: 0, last: null };
  var killed = false;
  try {
    var q = /[?&]motion=(on|off)(&|$)/.exec(location.search); if (q) localStorage.setItem('bmn-motion', q[1]);
    killed = localStorage.getItem('bmn-motion') === 'off';
  } catch (_) { }

  function reduced() { try { return W.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (_) { return false; } }
  function mode() {
    if (killed || !Element.prototype.animate) return 'off';
    if (reduced() || root.classList.contains('bmn-fx-2')) return 'fade';
    if (W.__bmnGlassTier === 'lite' || root.classList.contains('bmn-fx-1') || root.classList.contains('bmn-glass-lite')) return 'lite';
    return 'full';
  }

  /* ---------- where did the tap come from ---------- */
  var last = null;
  var INTERACTIVE = 'button,[role="button"],a,.lgtt-btn,[data-act],[data-dock],[data-create],[data-pick],[data-action],summary';
  function note(e) {
    var x, y, w = 1, h = 1, t = e.target && e.target.closest ? e.target.closest(INTERACTIVE) : null;
    if (t) { var r = t.getBoundingClientRect(); if (r.width > 0 && r.height > 0 && r.width < 420) { x = r.left + r.width / 2; y = r.top + r.height / 2; w = r.width; h = r.height; } }
    if (x == null) { if (e.clientX == null || (!e.clientX && !e.clientY)) return; x = e.clientX; y = e.clientY; }
    last = { x: x, y: y, w: w, h: h, t: performance.now() };
  }
  D.addEventListener('pointerdown', note, { capture: true, passive: true });
  D.addEventListener('contextmenu', note, { capture: true, passive: true });
  D.addEventListener('click', function (e) { if (!last || performance.now() - last.t > 400) note(e); }, { capture: true, passive: true });
  D.addEventListener('keydown', function (e) { if ((e.key === 'Enter' || e.key === ' ') && e.target && e.target.getBoundingClientRect) note({ target: e.target, clientX: 0, clientY: 0 }); }, { capture: true, passive: true });
  function origin() { return last && performance.now() - last.t < 1500 ? last : null; }

  /* ---------- spring ---------- */
  /* damped oscillator step response, settled (< 0.2%) at t = 1. zeta .74 gives about 3% overshoot: alive, not bouncy. */
  var ZETA = .74, OMEGA = 6.2 / ZETA, WD = OMEGA * Math.sqrt(1 - ZETA * ZETA);
  function spring(t) { if (t <= 0) return 0; if (t >= 1) return 1; return 1 - Math.exp(-ZETA * OMEGA * t) * (Math.cos(WD * t) + (ZETA * OMEGA / WD) * Math.sin(WD * t)); }
  function pull(t) { t = Math.max(0, Math.min(1, t)); return t * t * t * (t * (t * 6 - 15) + 10); }   // smootherstep: water draining back
  var clamp = function (v, a, b) { return Math.max(a, Math.min(b, v)); };

  /* ---------- bookkeeping ---------- */
  function cancel(t) {
    var a = t.__moAnims; t.__moAnims = null; t.__moTok = null;
    if (a) { a.forEach(function (x) { try { x.cancel(); } catch (_) { } }); }
    if (t.__moRim) { try { t.__moRim.remove(); } catch (_) { } t.__moRim = null; }
    if (t.__moRestore) { t.__moRestore(); t.__moRestore = null; }
  }
  function visible(t) { if (!t || !t.isConnected) return false; var r = t.getBoundingClientRect(); if (!r.width || !r.height) return false; var cs = getComputedStyle(t); return cs.display !== 'none' && cs.visibility !== 'hidden'; }
  function rim(t) {
    try { if (getComputedStyle(t).position === 'static') return null; } catch (_) { return null; }
    var i = D.createElement('i'); i.className = 'bmn-mo-rim'; i.setAttribute('aria-hidden', 'true'); t.appendChild(i); return i;
  }
  function track(t, anims) {
    stats.running += anims.length; t.__moAnims = anims;
    return Promise.all(anims.map(function (a) { return a.finished.catch(function () { }); })).then(function () { stats.running -= anims.length; });
  }
  function prepare(t) {
    var prevTr = t.style.transition, prevOr = t.style.transformOrigin, prevAn = t.style.animation, prevWc = t.style.willChange;
    t.style.transition = 'none'; t.style.animation = 'none'; t.style.willChange = 'transform, opacity';
    t.__moRestore = function () { t.style.transition = prevTr; t.style.transformOrigin = prevOr; t.style.animation = prevAn; t.style.willChange = prevWc; };
  }
  function geometry(t, o, m) {
    var R = t.getBoundingClientRect(), org = o.origin || t.__moOrg || origin(), kind = o.kind || 'sheet';
    var g = { R: R, org: org, kind: kind };
    if (org) {
      g.ox = clamp(org.x - R.left, -R.width * 1.5, R.width * 2.5); g.oy = clamp(org.y - R.top, -R.height * 1.5, R.height * 2.5);
      g.s0 = clamp(Math.max(org.w / R.width, org.h / R.height) * 1.5, .16, .55);
    } else {   // programmatic open (no tap): a gentle rise from the bottom edge of the surface
      g.ox = R.width / 2; g.oy = kind === 'sheet' ? R.height : R.height / 2; g.s0 = .9;
    }
    return g;
  }
  var cur = function (t) { return getComputedStyle(t).transform; };
  function frames(g, m, dir) {
    var N = m === 'lite' ? 8 : 22, lag = m === 'full' ? .07 : 0, out = [], i, k, p, py, op;
    for (i = 0; i <= N; i++) {
      k = i / N;
      if (dir === 'in') { p = spring(k); py = spring(k - lag); op = Math.min(1, k / .26); }
      else { p = 1 - pull(k); py = 1 - pull(k - lag * .6); op = k < .45 ? 1 : 1 - (k - .45) / .55; }
      var sx = g.s0 + (1 - g.s0) * p, sy = g.s0 + (1 - g.s0) * py;
      if (i === N) { sx = dir === 'in' ? 1 : g.s0; sy = sx; op = dir === 'in' ? 1 : 0; }
      out.push({ transform: 'scale(' + sx.toFixed(4) + ',' + sy.toFixed(4) + ')', opacity: +op.toFixed(3), offset: k });
    }
    return out;
  }

  /* ---------- enter ---------- */
  function enter(node, o) {
    o = o || {}; var m = mode(); if (m === 'off' || !node) return false;
    var t = o.target || node; cancel(t); prepare(t);
    if (!visible(t)) { cancel(t); return false; }
    var g = geometry(t, o, m), anims = [], dur, kf, add = cur(t) !== 'none';
    t.__moOrg = g.org ? { x: g.org.x, y: g.org.y, w: g.org.w, h: g.org.h } : null;
    if (m === 'fade') { dur = 140; kf = [{ opacity: 0 }, { opacity: 1 }]; }
    else { dur = m === 'lite' ? 240 : (g.kind === 'menu' ? 440 : 580); kf = frames(g, m, 'in'); t.style.transformOrigin = g.ox.toFixed(1) + 'px ' + g.oy.toFixed(1) + 'px'; }
    var opts = { duration: dur, easing: 'linear', fill: 'none' };
    if (add && m !== 'fade') kf.forEach(function (f) { f.composite = 'add'; });
    var a = t.animate(kf, opts); anims.push(a);
    if (m === 'full') {
      var r = rim(t);
      if (r) { r.style.setProperty('--mo-x', (g.ox / g.R.width * 100).toFixed(0) + '%'); r.style.setProperty('--mo-y', (g.oy / g.R.height * 100).toFixed(0) + '%'); t.__moRim = r; anims.push(r.animate([{ opacity: 0 }, { opacity: 1, offset: .3 }, { opacity: 0 }], { duration: dur * .9, easing: 'ease-out', fill: 'both' })); }
    }
    stats.entered++; stats.last = { dir: 'in', mode: m, kind: g.kind, dur: dur, frames: kf.length, origin: !!g.org };
    var tok = {}; t.__moTok = tok;
    track(t, anims).then(function () { if (t.__moTok === tok) { cancel(t); } });
    return true;
  }

  /* ---------- exit ---------- */
  function exit(node, o) {
    o = o || {}; var m = mode(); if (m === 'off' || !node) return false;
    var t = o.target || node; if (!visible(t)) return false;
    var org = t.__moOrg, saved = org ? { org: org } : null; cancel(t); prepare(t);
    var g = geometry(t, Object.assign({}, o, { origin: o.origin || (saved && saved.org) || null }), m), anims = [], dur, kf;
    if (m === 'fade') { dur = 120; kf = [{ opacity: 1 }, { opacity: 0 }]; }
    else { dur = m === 'lite' ? 200 : (g.kind === 'menu' ? 240 : 340); kf = frames(g, m, 'out'); t.style.transformOrigin = g.ox.toFixed(1) + 'px ' + g.oy.toFixed(1) + 'px'; }
    var add = false; try { add = cur(t) !== 'none'; } catch (_) { }
    if (add && m !== 'fade') kf.forEach(function (f) { f.composite = 'add'; });
    var a = t.animate(kf, { duration: dur, easing: 'linear', fill: 'forwards' }); anims.push(a);
    if (m === 'full') { var r = rim(t); if (r) { t.__moRim = r; r.style.setProperty('--mo-x', (g.ox / g.R.width * 100).toFixed(0) + '%'); r.style.setProperty('--mo-y', (g.oy / g.R.height * 100).toFixed(0) + '%'); anims.push(r.animate([{ opacity: 0 }, { opacity: .8, offset: .2 }, { opacity: 0 }], { duration: dur * .8, fill: 'both' })); } }
    stats.exited++; stats.last = { dir: 'out', mode: m, kind: g.kind, dur: dur, frames: kf.length, origin: !!g.org };
    var tok = {}; t.__moTok = tok; var done = false;
    var finalize = function () {
      if (done) return; done = true;
      if (t.__moTok !== tok) return;   // reopened or closed again meanwhile: whoever cancelled us owns the state now
      try { o.finish && o.finish(); } catch (e) { console.error(e); }
      void t.offsetWidth; cancel(t);   // after finish() has hidden the node, with transitions still off, so nothing flashes
    };
    if (o.finishNow) {   // a card inside its own scrim: the scrim fades by CSS right away while the card plays its exit
      done = true; try { o.finish && o.finish(); } catch (e) { console.error(e); }
      track(t, anims).then(function () { if (t.__moTok === tok) cancel(t); });
    } else track(t, anims).then(finalize);
    return true;
  }

  /* ---------- css (injected, so the feature is one file) ---------- */
  var css = D.createElement('style'); css.id = 'bmn-motion-css';
  css.textContent =
    '.bmn-mo-rim{position:absolute;inset:0;border-radius:inherit;pointer-events:none;z-index:3;opacity:0;' +
    'box-shadow:inset 0 0 0 1px rgba(255,255,255,.42),inset 0 1.5px 0 rgba(255,255,255,.7),inset 0 -1px 0 rgba(150,205,255,.32),0 0 22px rgba(140,190,255,.24);' +
    'background:radial-gradient(130% 70% at var(--mo-x,50%) var(--mo-y,0%),rgba(255,255,255,.2),rgba(255,255,255,0) 58%)}' +
    '@media(prefers-reduced-motion:reduce){.bmn-mo-rim{display:none}}' +
    'html.bmn-android .bmn-mo-rim,html.bmn-glass-lite .bmn-mo-rim{display:none}';
  (D.head || root).appendChild(css);

  W.BMNMotion = {
    enter: enter, exit: exit, mode: mode, stats: stats,
    running: function () { return stats.running; },
    setEnabled: function (on) { killed = !on; try { localStorage.setItem('bmn-motion', on ? 'on' : 'off'); } catch (_) { } },
    origin: origin
  };
})();
