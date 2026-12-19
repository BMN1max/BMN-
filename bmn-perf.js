/* BMN Performance Governor, part 0 (v2): two cheap, global savers that need no per-feature change.
   (a) Page-wide change watchers. About 30 scripts watch the WHOLE page for added elements and each re-scans on every change; during a swipe that was
       hundreds of wake-ups a second. A page-wide watcher now receives its changes in one batch at most every ~90 ms (and not while a finger is
       moving), with the same records and the same callback, so nothing needs to know. Narrow watchers (one small element) are untouched.
   (b) Glass surfaces re-measure themselves every frame; they now go to sleep after 0.4 s without a change and wake on touch, scroll, resize,
       transitions/animations or a 250 ms check (see window.__bmnGW, used by bmn-glass.js). */
(function () {
  'use strict';
  var Native = window.MutationObserver;
  if (!Native || Native.__bmnBatched) return;
  var touching = 0, lastTouch = 0;
  function t0() { touching++; lastTouch = Date.now(); }
  function t1() { touching = Math.max(0, touching - 1); lastTouch = Date.now(); }
  addEventListener('touchstart', t0, { capture: true, passive: true });
  addEventListener('touchend', t1, { capture: true, passive: true });
  addEventListener('touchcancel', t1, { capture: true, passive: true });
  function broad(target, o) {
    if (!o || !o.subtree) return false;
    var d = document; return target === d || target === d.documentElement || target === d.body;
  }
  /* one shared ticker for every batched watcher (a frame callback only while something is waiting; no timers) */
  var dirty = [], raf = 0;
  function pump(now) {
    raf = 0;
    var list = dirty, keep = [], t = Date.now();
    for (var i = 0; i < list.length; i++) {
      var w = list[i];
      if (!w.pending.length) { w.queued = false; continue; }
      var age = t - w.born;
      if (age < 90 || (touching > 0 && age < 700)) { keep.push(w); continue; }   // ~90 ms batch; held back (max 0.7 s) while a finger is moving
      w.queued = false;
      var r = w.pending; w.pending = [];
      try { w.cb.call(w.self, r, w.self); } catch (e) { setTimeout(function () { throw e; }); }
    }
    dirty = keep;
    if (dirty.length) raf = requestAnimationFrame(pump);
  }
  function BatchedMO(cb) {
    var w = { self: this, cb: cb, pending: [], queued: false, born: 0 }, isBroad = false;
    var mo = new Native(function (recs) {
      if (!isBroad) { cb.call(w.self, recs, w.self); return; }
      for (var i = 0; i < recs.length; i++) w.pending.push(recs[i]);
      if (w.pending.length > 500) w.pending.splice(0, w.pending.length - 500);
      if (!w.queued) { w.queued = true; w.born = Date.now(); dirty.push(w); if (!raf) raf = requestAnimationFrame(pump); }
    });
    this.observe = function (t, o) { if (broad(t, o)) isBroad = true; return mo.observe(t, o); };
    this.disconnect = function () { w.pending = []; return mo.disconnect(); };
    this.takeRecords = function () { var r = w.pending.concat(mo.takeRecords()); w.pending = []; return r; };
  }
  BatchedMO.prototype = Native.prototype; BatchedMO.__bmnBatched = true;
  try { window.MutationObserver = BatchedMO; } catch (e) {}

  var woke = 0;
  function wake() {
    if (woke) return;
    woke = requestAnimationFrame(function () { woke = 0; var s = window.__bmnGW; if (s) s.forEach(function (f) { try { f(); } catch (e) {} }); });
  }
  ['scroll', 'resize', 'touchstart', 'touchmove', 'pointerdown', 'pointermove', 'transitionrun', 'transitionend', 'animationstart', 'animationend', 'orientationchange', 'focusin'].forEach(function (n) {
    addEventListener(n, wake, { capture: true, passive: true });
  });
})();

/* BMN Performance Governor (Batch 3).
   Purpose: keep BMN smooth on devices that cannot sustain the full Liquid Glass look, WITHOUT permanently removing the visual identity.
   - Level 0 = full BMN look (default on capable devices).
   - Level 1 = decorative per-frame effects stop (animated canvas background, video refraction of the dock, lens canvas).
   - Level 2 = additionally, backdrop blur is replaced by a solid translucent fill ("saver").
   How the level is chosen: Mode "auto" (default) watches real frame times on THIS device and steps down only when the page stays below ~35 fps;
   the step-down is remembered for 24 h so the next launch does not stutter first. Mode "saver" forces level 2, mode "full" forces level 0.
   Switch mode with ?perf=saver | ?perf=full | ?perf=auto in the address, or BMN_PERF.setMode('saver') in the console. No data leaves the device.
   This file only reads timing; it does not touch accounts, posts, media or the network. Reversible: delete the <script> tag. */
(function () {
  'use strict';
  if (window.BMN_PERF) return;
  var root = document.documentElement, LV_KEY = 'bmn-perf-level', MODE_KEY = 'bmn-perf-mode', TTL = 24 * 3600 * 1000;
  var ls = { g: function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } }, s: function (k, v) { try { localStorage.setItem(k, v); } catch (e) {} }, d: function (k) { try { localStorage.removeItem(k); } catch (e) {} } };
  var ua = navigator.userAgent || '', android = /Android/i.test(ua);
  var lowEnd = android && ((navigator.deviceMemory && navigator.deviceMemory <= 3) || (navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 4));
  var reduced = false; try { reduced = matchMedia('(prefers-reduced-motion: reduce)').matches || matchMedia('(prefers-reduced-transparency: reduce)').matches; } catch (e) {}

  var q = /[?&]perf=(auto|full|saver)(&|$)/.exec(location.search); if (q) ls.s(MODE_KEY, q[1]);
  var mode = ls.g(MODE_KEY); if (mode !== 'full' && mode !== 'saver') mode = 'auto';
  var level = 0;
  if (mode === 'saver') level = 2;
  else if (mode === 'auto') {
    try { var p = JSON.parse(ls.g(LV_KEY) || 'null'); if (p && typeof p.l === 'number' && Date.now() - p.t < TTL) level = Math.min(2, Math.max(0, p.l)); } catch (e) {}
    if (!level && (lowEnd || reduced)) level = 1;
  }

  var css = document.createElement('style'); css.id = 'bmn-perf-css';
  css.textContent =
    'html.bmn-fx-1 #bmn-liquid-canvas,html.bmn-fx-1 canvas.bmn-rf,html.bmn-fx-1 canvas.bmn-lens-cv{display:none!important}' +
    'html.bmn-fx-2 body *:not(video):not(canvas):not(img),html.bmn-fx-2 body{-webkit-backdrop-filter:none!important;backdrop-filter:none!important}' +
    'html.bmn-fx-2 #lgtt .lgtt-glass,html.bmn-fx-2 #lgtt .lgtt-glass-strong,html.bmn-fx-2 #lgtt .lgtt-dock,html.bmn-fx-2 #lgtt .lgtt-tabs,html.bmn-fx-2 #lgtt .lgtt-sheet,html.bmn-fx-2 #lgtt .lgtt-over,html.bmn-fx-2 .app-dock,html.bmn-fx-2 #bmnPi{background-color:rgba(18,20,30,.82)!important}' +
    'html.bmn-fx-2[data-bmn-theme="light"] #lgtt .lgtt-glass,html.bmn-fx-2[data-bmn-theme="light"] #lgtt .lgtt-glass-strong,html.bmn-fx-2[data-bmn-theme="light"] #lgtt .lgtt-dock,html.bmn-fx-2[data-bmn-theme="light"] #lgtt .lgtt-tabs,html.bmn-fx-2[data-bmn-theme="light"] #lgtt .lgtt-sheet,html.bmn-fx-2[data-bmn-theme="light"] .app-dock{background-color:rgba(255,255,255,.88)!important}';
  (document.head || root).appendChild(css);

  var listeners = [], scrollUntil = 0;
  function emit() { try { window.dispatchEvent(new CustomEvent('bmn-perf-level', { detail: { level: level, mode: mode } })); } catch (e) {} }
  function pauseBackground() { var n = 0; (function t() { if (window.BMNBackground && BMNBackground.pause) { try { level >= 1 ? BMNBackground.pause() : BMNBackground.resume(); } catch (e) {} } else if (n++ < 40) setTimeout(t, 250); })(); }
  function apply() { root.classList.toggle('bmn-fx-1', level >= 1); root.classList.toggle('bmn-fx-2', level >= 2); root.setAttribute('data-bmn-perf', String(level)); pauseBackground(); emit(); }
  function setLevel(l, why, temp) { l = Math.max(0, Math.min(2, l)); if (l === level) return; level = l; if (mode === 'auto' && !temp) ls.s(LV_KEY, JSON.stringify({ l: l, t: Date.now(), why: why || '' })); apply(); }
  apply();

  // scrolling flag: any scroller (capture) -> heavy per-frame effects skip while the finger is moving the feed
  window.addEventListener('scroll', function () { scrollUntil = Date.now() + 180; }, { capture: true, passive: true });

  // frame monitor (auto mode only). Duty-cycled so the monitor itself costs almost nothing: one 3 s window of frame times, then it sleeps.
  // Two bad windows in a row (p75 frame > 28 ms, i.e. under ~35 fps) = one step down. Ignores hidden tabs and the first 8 s after launch.
  var samples = [], last = 0, born = Date.now(), bad = 0, settle = 0, windowsRun = 0, sampling = false, timer = 0, stats = { windows: 0, lastP75: null, lastFps: null };
  function pct(a, p) { var b = a.slice().sort(function (x, y) { return x - y; }); return b[Math.min(b.length - 1, Math.floor(b.length * p))]; }
  function frame(t) {
    if (!sampling) return;
    if (mode !== 'auto' || level >= 2) { sampling = false; return; }
    requestAnimationFrame(frame);
    if (document.hidden) { last = 0; return; }
    if (last) { var d = t - last; if (d < 500) samples.push(d); }
    last = t;
    if (samples.length >= 90) {
      sampling = false; var p75 = pct(samples, .75); samples = []; last = 0; stats.windows++; stats.lastP75 = +p75.toFixed(1); stats.lastFps = +(1000 / p75).toFixed(1);
      if (Date.now() - born >= 8000) {
        if (settle > 0) settle--;
        else if (p75 > 28) { if (++bad >= 2) { bad = 0; settle = 1; setLevel(level + 1, 'p75=' + p75.toFixed(0) + 'ms'); } } else bad = 0;
      }
      schedule();
    }
  }
  frame.__perf = true;
  function begin() { if (mode !== 'auto' || level >= 2 || sampling) return; sampling = true; last = 0; samples = []; requestAnimationFrame(frame); }
  function schedule() { clearTimeout(timer); if (mode !== 'auto' || level >= 2) return; windowsRun++; timer = setTimeout(begin, windowsRun < 10 ? 6000 : 45000); }
  /* Stage 1A: expose tab visibility as a class so CSS can pause decorative infinite animations while the tab is hidden. */
  function tabFlag() { root.classList.toggle('bmn-tab-hidden', !!document.hidden); }
  tabFlag();
  /* Long-session cool-down: phones heat up long before they drop frames, so the frame monitor alone reacts too late. After 10 minutes of
     visible time in auto mode the decorative per-frame effects (animated background, dock refraction, lens canvas) are switched off for the
     rest of THIS session. Nothing is remembered; the core glass look stays. Switch off with ?perf=full. */
  var fgSec = 0, COOL_AFTER = 600;
  setInterval(function () { if (document.hidden || mode !== 'auto') return; fgSec += 30; if (fgSec >= COOL_AFTER && level < 1) setLevel(1, 'long-session', true); }, 30000);
  document.addEventListener('visibilitychange', function () { last = 0; samples = []; tabFlag(); });
  timer = setTimeout(begin, 2000);

  window.BMN_PERF = {
    level: function () { return level; }, mode: function () { return mode; },
    skipHeavy: function () { return level >= 1; },
    cooled: function () { return fgSec >= COOL_AFTER; }, _fastForward: function (sec) { fgSec += sec; if (mode === 'auto' && fgSec >= COOL_AFTER && level < 1) setLevel(1, 'long-session', true); },          // decorative per-frame canvas work
    scrolling: function () { return Date.now() < scrollUntil; },
    setMode: function (m) { if (m !== 'auto' && m !== 'full' && m !== 'saver') return false; mode = m; ls.s(MODE_KEY, m); ls.d(LV_KEY); level = m === 'saver' ? 2 : 0; if (m === 'auto' && (lowEnd || reduced)) level = 1; apply(); samples = []; bad = 0; born = Date.now(); windowsRun = 0; schedule(); return true; },
    stats: function () { return { level: level, mode: mode, lowEnd: !!lowEnd, reducedPrefs: reduced, windows: stats.windows, lastP75: stats.lastP75, lastFps: stats.lastFps }; }
  };
})();

/* BMN Morph: "update only what changed". Replaces container.innerHTML = html for lists that refresh often (inbox rows, profile header and grid).
   The new markup is compared with what is on screen; matching elements are patched in place, so an <img> whose address did not change is
   never recreated (no flicker, no re-download, no re-decode), text only changes when it differs, rows keep their swipe position, and
   identical markup does nothing at all. Elements are matched by data-key / data-id / data-peer / data-gid, otherwise by position + tag + class.
   Usage: BMNMorph.set(container, html) -> true when something changed. Falls back to innerHTML for anything it cannot compare. */
(function () {
  'use strict';
  if (window.BMNMorph) return;
  var KEYS = ['data-key', 'data-id', 'data-peer', 'data-gid', 'data-uid'];
  function keyOf(n) {
    if (n.nodeType !== 1) return null;
    for (var i = 0; i < KEYS.length; i++) { var v = n.getAttribute(KEYS[i]); if (v) return KEYS[i] + '=' + v; }
    return null;
  }
  /* attributes the page itself changes at runtime and the markup does not describe */
  function syncAttrs(a, b) {
    var changed = false, i, n, v;
    var isImg = a.nodeName === 'IMG' || a.nodeName === 'VIDEO' || a.nodeName === 'SOURCE';
    for (i = 0; i < b.attributes.length; i++) {
      n = b.attributes[i].name; v = b.attributes[i].value;
      if (a.getAttribute(n) !== v) { a.setAttribute(n, v); changed = true; }
    }
    for (i = a.attributes.length - 1; i >= 0; i--) {
      n = a.attributes[i].name;
      if (b.hasAttribute(n)) continue;
      if (isImg && (n === 'src' || n === 'srcset' || n === 'poster')) continue;   /* hydrated later (signed link); keep the picture */
      if (n === 'style' || n === 'data-bmn-keep' || n === 'data-bmn-sig') continue; /* set by swipe / glass scripts */
      a.removeAttribute(n); changed = true;
    }
    return changed;
  }
  function sameShallow(a, b) {
    return a.nodeType === b.nodeType && a.nodeName === b.nodeName;
  }
  function patchChildren(a, b) {
    var changed = false, oldKids = Array.prototype.slice.call(a.childNodes), newKids = Array.prototype.slice.call(b.childNodes);
    var byKey = {}, used = new Set(), match = [], cursor = 0, i, j, o, nn, k, c;
    for (i = 0; i < oldKids.length; i++) { k = keyOf(oldKids[i]); if (k && !byKey[k]) byKey[k] = oldKids[i]; }
    /* pass 1: decide which old node each new node becomes */
    for (i = 0; i < newKids.length; i++) {
      nn = newKids[i]; k = keyOf(nn); o = null;
      if (k) { o = byKey[k]; if (o && (used.has(o) || o.nodeName !== nn.nodeName)) o = null; }
      else {
        for (j = cursor; j < oldKids.length; j++) {
          c = oldKids[j];
          if (used.has(c) || keyOf(c) || !sameShallow(c, nn)) continue;
          if (c.nodeType !== 1 || c.className === nn.className) { o = c; cursor = j + 1; break; }
        }
        if (!o && cursor < oldKids.length) {
          c = oldKids[cursor];
          if (c && !used.has(c) && !keyOf(c) && sameShallow(c, nn)) { o = c; cursor++; }
        }
      }
      if (o) used.add(o);
      match.push(o);
    }
    /* pass 2: drop what is gone (before placing, so kept rows are not moved around them) */
    for (i = 0; i < oldKids.length; i++) if (!used.has(oldKids[i])) { a.removeChild(oldKids[i]); changed = true; }
    /* pass 3: patch matches, insert new nodes, and fix the order */
    var ref = a.firstChild;
    for (i = 0; i < newKids.length; i++) {
      nn = newKids[i]; o = match[i];
      if (o) {
        if (o.nodeType === 3 || o.nodeType === 8) { if (o.nodeValue !== nn.nodeValue) { o.nodeValue = nn.nodeValue; changed = true; } }
        else if (patchNode(o, nn)) changed = true;
      } else { o = nn.cloneNode(true); changed = true; }
      if (o === ref) ref = ref.nextSibling;
      else { a.insertBefore(o, ref); if (match[i]) changed = true; }
    }
    return changed;
  }
  function patchNode(a, b) {
    if (a.nodeName !== b.nodeName) return false;
    var changed = syncAttrs(a, b);
    if (a.nodeName === 'INPUT' || a.nodeName === 'TEXTAREA' || a.nodeName === 'SELECT' || a.nodeName === 'CANVAS' || a.nodeName === 'IFRAME') return changed;
    if (patchChildren(a, b)) changed = true;
    return changed;
  }
  function set(container, html) {
    if (!container) return false;
    html = String(html == null ? '' : html);
    var t = document.createElement('template'); t.innerHTML = html;
    var changed;
    try {
      changed = patchChildren(container, t.content);
    } catch (e) { container.innerHTML = html; changed = true; }
    return changed;
  }
  window.BMNMorph = { set: set, patch: function (a, b) { return patchNode(a, b); } };
})();
