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
  /* where the surface visually is right now (scale + opacity), so a surface that is closed while it is still opening (or the reverse)
     carries on from there instead of jumping to its resting size first: that jump is what makes UI feel mechanical. */
  function live(t) {
    if (!t.__moAnims) return null;
    try {
      var cs = getComputedStyle(t), m = /^matrix\(([^)]+)\)/.exec(cs.transform), sc = 1;
      if (m) { var v = m[1].split(','); sc = Math.sqrt(Math.abs(+v[0] * +v[3] - +v[1] * +v[2])) || 1; }
      return { s: clamp(sc, .05, 1.2), o: clamp(+cs.opacity, 0, 1) };
    } catch (_) { return null; }
  }
  /* The "water" in the motion: the surface leans toward the control it came from while it is moving fast and settles upright with a
     decaying wobble, and it stretches a little along its travel (area is kept), like a drop of liquid, never a rigid card. */
  function frames(g, m, dir, from) {
    var N = m === 'lite' ? 8 : 26, lag = m === 'full' ? .07 : 0, out = [], i, k, p, py, op, rot, tilt = 0;
    if (m === 'full' && g.org) tilt = clamp((g.ox / g.R.width - .5) * 2, -1, 1) * (g.kind === 'sheet' ? .5 : 1.1);
    var s0 = g.s0, s1 = from ? from.s : 1, o0 = from ? from.o : 0;
    for (i = 0; i <= N; i++) {
      k = i / N;
      if (dir === 'in') {
        var a = from ? from.s : s0;
        p = spring(k); py = spring(k - lag); op = o0 + (1 - o0) * Math.min(1, k / .22);
        rot = tilt * Math.sin(k * 6.9) * Math.exp(-3.4 * k);
        var sx = a + (1 - a) * p, sy = a + (1 - a) * py;
      } else {
        p = 1 - pull(k); py = 1 - pull(k - lag * .6); op = (k < .45 ? 1 : 1 - (k - .45) / .55) * (from ? from.o : 1);
        rot = tilt * Math.sin(k * 3.1) * .55 * (1 - k);
        var sx = s0 + (s1 - s0) * p, sy = s0 + (s1 - s0) * py;
      }
      if (i === N) { sx = dir === 'in' ? 1 : s0; sy = sx; op = dir === 'in' ? 1 : 0; rot = 0; }
      out.push({ transform: 'scale(' + sx.toFixed(4) + ',' + sy.toFixed(4) + ')' + (rot ? ' rotate(' + rot.toFixed(3) + 'deg)' : ''), opacity: +op.toFixed(3), offset: k });
    }
    return out;
  }

  /* ---------- enter ---------- */
  function enter(node, o) {
    o = o || {}; var m = mode(); if (m === 'off' || !node) return false;
    var t = o.target || node, lv = live(t); cancel(t); prepare(t);
    if (!visible(t)) { cancel(t); return false; }
    var g = geometry(t, o, m), anims = [], dur, kf, add = cur(t) !== 'none';
    t.__moOrg = g.org ? { x: g.org.x, y: g.org.y, w: g.org.w, h: g.org.h } : null;
    if (m === 'fade') { dur = 140; kf = [{ opacity: 0 }, { opacity: 1 }]; }
    else { dur = m === 'lite' ? 240 : (g.kind === 'menu' ? 460 : 600); kf = frames(g, m, 'in', lv); t.style.transformOrigin = g.ox.toFixed(1) + 'px ' + g.oy.toFixed(1) + 'px'; }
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
    var org = t.__moOrg, saved = org ? { org: org } : null, lv = live(t); cancel(t); prepare(t);
    var g = geometry(t, Object.assign({}, o, { origin: o.origin || (saved && saved.org) || null }), m), anims = [], dur, kf;
    if (m === 'fade') { dur = 120; kf = [{ opacity: 1 }, { opacity: 0 }]; }
    else { dur = m === 'lite' ? 200 : (g.kind === 'menu' ? 240 : 340); kf = frames(g, m, 'out', lv); t.style.transformOrigin = g.ox.toFixed(1) + 'px ' + g.oy.toFixed(1) + 'px'; }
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

  /* ---------- banner: drops in like a liquid drop, follows the finger, is flicked away ---------- */
  /* spring with its own damping, used for the drop (bouncier than the surfaces: an iOS 26 notification has a visible, soft bounce). */
  function spr(t, z, w) { if (t <= 0) return 0; if (t >= 1) return 1; var wd = w * Math.sqrt(1 - z * z); return 1 - Math.exp(-z * w * t) * (Math.cos(wd * t) + (z * w / wd) * Math.sin(wd * t)); }
  function dropFrames(travel, m) {
    var N = m === 'full' ? 30 : 12, out = [], i, k, y, sc, sx, sy, op, v, eps = .015;
    for (i = 0; i <= N; i++) {
      k = i / N;
      y = -travel * (1 - spr(k, .56, 10.5));                                  // falls from above the screen, overshoots, settles
      if (m === 'full') {
        v = Math.abs(spr(k + eps, .56, 10.5) - spr(k - eps, .56, 10.5)) / (2 * eps);   // speed of the fall
        sc = .9 + .1 * spr(k, .7, 9);                                          // grows from a smaller drop
        var st = clamp(v * .028, 0, .07);                                      // stretches along the fall, area preserved
        sy = sc * (1 + st); sx = sc * (1 - st * .55);
      } else { sx = sy = .96 + .04 * Math.min(1, k * 2); }
      op = Math.min(1, k / .2);
      if (i === N) { y = 0; sx = sy = 1; op = 1; }
      out.push({ transform: 'translateY(' + y.toFixed(2) + 'px) scale(' + sx.toFixed(4) + ',' + sy.toFixed(4) + ')', opacity: +op.toFixed(3), offset: k });
    }
    return out;
  }
  function drop(node, o) {
    o = o || {}; var m = mode(); if (m === 'off' || !node || !node.isConnected) return false;
    cancel(node); prepare(node);
    var R = node.getBoundingClientRect(), travel = Math.max(80, R.bottom + 14);
    node.style.transformOrigin = '50% 0';
    var kf, dur;
    if (m === 'fade') { dur = 140; kf = [{ opacity: 0 }, { opacity: 1 }]; } else { dur = m === 'lite' ? 320 : 700; kf = dropFrames(travel, m); }
    var a = node.animate(kf, { duration: dur, easing: 'linear', fill: 'none' });
    stats.entered++; stats.last = { dir: 'in', mode: m, kind: 'banner', dur: dur, frames: kf.length, origin: false };
    var tok = {}; node.__moTok = tok;
    track(node, [a]).then(function () { if (node.__moTok === tok) cancel(node); });
    return true;
  }
  /* flick/slide away; startY = where the finger left it, vy in px/ms (negative = up) */
  function lift(node, o) {
    o = o || {}; var m = mode();
    if (m === 'off' || !node || !node.isConnected) return false;
    cancel(node); prepare(node);
    var R = node.getBoundingClientRect(), y0 = o.startY || 0, travel = R.bottom + 20, dur = clamp(Math.round((travel / Math.max(.6, Math.abs(o.vy || 0))) * .8), 200, 340);
    node.style.transformOrigin = '50% 0';
    var kf = m === 'fade' ? [{ opacity: 1 }, { opacity: 0 }] : [
      { transform: 'translateY(' + y0 + 'px) scale(1)', opacity: 1, offset: 0 },
      { transform: 'translateY(' + (y0 * .5 - travel * .35).toFixed(1) + 'px) scale(.985)', opacity: 1, offset: .45, easing: 'cubic-bezier(.4,0,.8,.6)' },
      { transform: 'translateY(' + (-travel).toFixed(1) + 'px) scale(.94,.9)', opacity: 0, offset: 1 }];
    var a = node.animate(kf, { duration: m === 'fade' ? 120 : dur, easing: 'cubic-bezier(.32,.0,.67,0)', fill: 'forwards' });
    stats.exited++; stats.last = { dir: 'out', mode: m, kind: 'banner', dur: dur, frames: kf.length, origin: false };
    var tok = {}, done = false; node.__moTok = tok;
    var fin = function () { if (done) return; done = true; if (node.__moTok !== tok) return; try { o.finish && o.finish(); } catch (e) { console.error(e); } cancel(node); };
    track(node, [a]).then(fin);
    return true;
  }
  /* settle back after an unfinished pull */
  function settle(node, fromY) {
    var m = mode(); if (m === 'off' || m === 'fade') { node.style.transform = ''; return; }
    cancel(node); prepare(node); node.style.transformOrigin = '50% 0';
    var N = 16, kf = [], i, k, y;
    for (i = 0; i <= N; i++) { k = i / N; y = fromY * (1 - spr(k, .62, 11)); kf.push({ transform: 'translateY(' + y.toFixed(2) + 'px)', offset: k }); }
    var a = node.animate(kf, { duration: 420, easing: 'linear', fill: 'none' });
    var tok = {}; node.__moTok = tok; node.style.transform = '';
    track(node, [a]).then(function () { if (node.__moTok === tok) cancel(node); });
  }
  /* Gesture: drag follows the finger (rubber-band when pulled down), flick or pull up past 28 px dismisses, a short still touch is a tap. */
  function dragBanner(node, h) {
    var id = null, y0 = 0, t0 = 0, dy = 0, lastY = 0, lastT = 0, vy = 0, moved = false;
    node.style.touchAction = 'none';
    node.addEventListener('pointerdown', function (e) {
      if (id != null || (e.button != null && e.button > 0)) return;
      id = e.pointerId; y0 = lastY = e.clientY; t0 = lastT = performance.now(); dy = 0; vy = 0; moved = false;
      try { node.setPointerCapture(id); } catch (_) { }
      cancel(node); h.onHold && h.onHold();
    });
    node.addEventListener('pointermove', function (e) {
      if (e.pointerId !== id) return;
      var now = performance.now(), raw = e.clientY - y0;
      if (Math.abs(raw) > 6) moved = true;
      if (now - lastT > 0) vy = .8 * vy + .2 * ((e.clientY - lastY) / (now - lastT));
      lastY = e.clientY; lastT = now;
      dy = raw < 0 ? raw : 30 * (1 - Math.exp(-raw / 46));              // up: 1:1, down: rubber band
      node.style.transition = 'none'; node.style.transformOrigin = '50% 0';
      node.style.transform = 'translateY(' + dy.toFixed(1) + 'px) scale(' + (raw > 0 ? (1 + Math.min(raw, 80) / 1800) : 1).toFixed(4) + ')';
    });
    var end = function (e, cancelled) {
      if (e.pointerId !== id) return; id = null; try { node.releasePointerCapture(e.pointerId); } catch (_) { }
      var dismissed = !cancelled && (dy < -28 || vy < -.45);
      if (dismissed) { h.onDismiss && h.onDismiss(dy, vy); }
      else if (!cancelled && !moved && performance.now() - t0 < 600) { node.style.transform = ''; h.onTap && h.onTap(); }
      else { if (dy) settle(node, dy); h.onRelease && h.onRelease(); }
    };
    node.addEventListener('pointerup', function (e) { end(e, false); });
    node.addEventListener('pointercancel', function (e) { end(e, true); });
    node.addEventListener('click', function (e) { if (e.detail === 0) { h.onTap && h.onTap(); } e.preventDefault(); e.stopPropagation(); });   // keyboard / assistive "click"; touch is handled above
  }

  /* ---------- touch response: glass swells under the finger and a soft light follows it ---------- */
  /* Uses the individual `scale` property, so it composes with whatever transform the control already has (never fights it). */
  var PRESS = '.lg-glass,.lgtt-btn,.lgtt-dk,.lgtt-act-btn,.lgtt-tile,.pill,.icon-btn,.post-action,.close-btn,.swatch,.backend-btn,.bmnn-banner,.bmn-glassy,.bm-circle,.bm-pill,.st-chip,.st-tab,button,[role="button"]';
  var NOPRESS = '#lgttDock,.app-dock,.bm-msg,.bm-row,.bm-bub,input,textarea,select,video,.bmn-ri-row,[data-nopress]';
  function press(el, e) {
    var md = mode(); if ((md !== 'full' && md !== 'lite') || !el.animate) return;
    var a = el.__moPress; if (a) { try { a.cancel(); } catch (_) { } }
    var big = el.getBoundingClientRect(); if (big.width > 260 || big.height > 120 || !big.width) return;       // small controls only; big glass surfaces stay still
    var up = 1.045;
    /* the glass library animates its own controls: never stack a second scale on top (that is what looked like a wobble) */
    var foreign = false; try { foreign = el.getAnimations().length > 0; } catch (_) { }
    var anim = foreign ? { cancel: function () { }, dummy: 1 } : el.animate([{ scale: '1' }, { scale: String(up) }], { duration: 190, easing: 'cubic-bezier(.22,1,.36,1)', fill: 'forwards' });
    el.__moPress = anim;
    var glow = null;
    try {
      if (md === 'full' && getComputedStyle(el).position !== 'static') {
        glow = D.createElement('i'); glow.className = 'bmn-mo-glow'; glow.setAttribute('aria-hidden', 'true');
        glow.style.left = (e.clientX - big.left) + 'px'; glow.style.top = (e.clientY - big.top) + 'px';
        el.appendChild(glow); glow.animate([{ opacity: 0, transform: 'translate(-50%,-50%) scale(.4)' }, { opacity: 1, transform: 'translate(-50%,-50%) scale(1)' }], { duration: 180, easing: 'ease-out', fill: 'forwards' });
      }
    } catch (_) { }
    var release = function () {
      D.removeEventListener('pointerup', release, true); D.removeEventListener('pointercancel', release, true); D.removeEventListener('pointermove', drift, true);
      if (el.__moPress !== anim) return;
      if (anim.dummy) { el.__moPress = null; if (glow) { var g0 = glow; glow = null; var f0 = g0.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 380, easing: 'ease-out', fill: 'forwards' }); f0.finished.then(function () { g0.remove(); }, function () { g0.remove(); }); } return; }
      var from = curScale(el), back = el.animate([{ scale: String(from) }, { scale: '1' }], { duration: 420, easing: 'cubic-bezier(.22,1,.36,1)', fill: 'none' });   /* one smooth settle, no wobble */
      try { anim.cancel(); } catch (_) { } el.__moPress = back; back.finished.then(function () { if (el.__moPress === back) el.__moPress = null; }, function () { });
      if (glow) { var g = glow; glow = null; var f = g.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 380, easing: 'ease-out', fill: 'forwards' }); f.finished.then(function () { g.remove(); }, function () { g.remove(); }); }
    };
    /* a finger that starts scrolling after the press began lets go of it at once */
    var sx = e.clientX, sy = e.clientY;
    var drift = function (ev) { if (Math.abs(ev.clientX - sx) > 10 || Math.abs(ev.clientY - sy) > 10) { D.removeEventListener('pointermove', drift, true); release(); } };
    D.addEventListener('pointermove', drift, true);
    D.addEventListener('pointerup', release, true); D.addEventListener('pointercancel', release, true);
  }
  D.addEventListener('pointerdown', function (e) {
    if (e.pointerType === 'mouse' && e.button > 0) return;
    var el = e.target && e.target.closest && e.target.closest(PRESS);   // only things you can actually press
    if (el && !el.disabled && !el.closest('[inert]') && !el.closest(NOPRESS)) arm(el, e);
  }, { capture: true, passive: true });
  /* the press look starts after 70 ms and only if the finger has not moved: scrolling over a control must never make it jump */
  function arm(el, e) {
    var sx = e.clientX, sy = e.clientY, t = 0;
    var off = function () { clearTimeout(t); D.removeEventListener('pointermove', mv, true); D.removeEventListener('pointerup', up, true); D.removeEventListener('pointercancel', off, true); };
    var mv = function (ev) { if (Math.abs(ev.clientX - sx) > 8 || Math.abs(ev.clientY - sy) > 8) off(); };
    var up = function () { off(); press(el, e); setTimeout(function () { D.dispatchEvent(new Event('pointerup')); }, 90); };   /* quick tap: show a short press, then release */
    t = setTimeout(function () { off(); press(el, e); }, 70);
    D.addEventListener('pointermove', mv, true); D.addEventListener('pointerup', up, true); D.addEventListener('pointercancel', off, true);
  }

  /* ---------- css (injected, so the feature is one file) ---------- */
  var css = D.createElement('style'); css.id = 'bmn-motion-css';
  css.textContent =
    '.bmn-mo-rim{position:absolute;inset:0;border-radius:inherit;pointer-events:none;z-index:3;opacity:0;' +
    'box-shadow:inset 0 0 0 1px rgba(255,255,255,.42),inset 0 1.5px 0 rgba(255,255,255,.7),inset 0 -1px 0 rgba(150,205,255,.32),0 0 22px rgba(140,190,255,.24);' +
    'background:radial-gradient(130% 70% at var(--mo-x,50%) var(--mo-y,0%),rgba(255,255,255,.2),rgba(255,255,255,0) 58%)}' +
    '.bmn-mo-glow{position:absolute;width:120%;aspect-ratio:1;max-width:220px;border-radius:50%;pointer-events:none;z-index:4;opacity:0;background:radial-gradient(closest-side,rgba(255,255,255,.34),rgba(255,255,255,.12) 55%,rgba(255,255,255,0) 100%);mix-blend-mode:plus-lighter}' +
    '@media(prefers-reduced-motion:reduce){.bmn-mo-rim,.bmn-mo-glow{display:none}}' +
    'html.bmn-android .bmn-mo-rim,html.bmn-glass-lite .bmn-mo-rim,html.bmn-android .bmn-mo-glow,html.bmn-glass-lite .bmn-mo-glow{display:none}';
  (D.head || root).appendChild(css);

  /* ---------- hold: a pressed bubble / row sinks under the finger while the long-press timer runs (like an iOS context-menu preview),
     then springs back up when the menu opens (commit) or the finger leaves first (cancel). Scale only: no filters, no layout. ---------- */
  var NOHOLD = { commit: function () { }, cancel: function () { } };
  function curScale(el) { try { var v = parseFloat(getComputedStyle(el).scale); return v > 0 ? v : 1; } catch (_) { return 1; } }
  function hold(el, o) {
    o = o || {}; var m = mode(); if (!el || !el.animate || m === 'off' || m === 'fade') return NOHOLD;
    var depth = o.depth || .955, done = false, sink;
    try { sink = el.animate([{ scale: '1' }, { scale: String(depth) }], { duration: o.ms || 420, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'forwards' }); } catch (_) { return NOHOLD; }
    el.__moHold = sink; stats.holds = (stats.holds || 0) + 1;
    var spring = function (kf, dur) { var from = curScale(el); try { sink.cancel(); } catch (_) { } if (el.__moHold === sink) el.__moHold = null; kf[0].scale = String(from); var a = el.animate(kf, { duration: dur, easing: 'cubic-bezier(.3,.8,.3,1)', fill: 'none' }); el.__moHold = a; a.finished.then(function () { if (el.__moHold === a) el.__moHold = null; }, function () { }); };
    return {
      commit: function () { if (done) return; done = true; spring([{ scale: '1' }, { scale: '1.045', offset: .42 }, { scale: '1' }], 460); },
      cancel: function () { if (done) return; done = true; spring([{ scale: '1' }, { scale: '1.012', offset: .6 }, { scale: '1' }], 320); }
    };
  }

  W.BMNMotion = {
    enter: enter, hold: hold, exit: exit, drop: drop, lift: lift, drag: dragBanner, press: press, mode: mode, stats: stats,
    running: function () { return stats.running; },
    setEnabled: function (on) { killed = !on; try { localStorage.setItem('bmn-motion', on ? 'on' : 'off'); } catch (_) { } },
    origin: origin
  };
})();
