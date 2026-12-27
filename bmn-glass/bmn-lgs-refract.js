/* bmn-lgs-refract.js - REAL edge refraction for BMN's Liquid Glass on iPhone / iPad (WebKit), over the playing feed video.
 *
 * WHY THIS EXISTS: iPhone Safari cannot bend what is behind a glass piece with CSS or an SVG filter (backdrop-filter:url(#svg) is Chromium only)
 * and a page cannot read live HTML into WebGL. The one thing a page CAN do on iPhone is draw the playing <video> into a 2D canvas (drawImage works
 * for cross-origin video, the canvas is only "tainted", which we never need to read). So each glass piece that sits directly over the feed video
 * gets a small canvas placed just BEHIND it (a sibling, so the glass's own blur, tint and rim act on it exactly as on the video) that redraws the video behind it, bent like the Liquid Glass Studio bevel (Snell refraction at a rounded rim,
 * profile from bmn-lgs.js). Only the bezel ring is drawn; the middle of the glass stays the engine's own clear glass.
 *
 * HOW THE BEND IS DRAWN (no pixel reads, only drawImage + clip, all GPU):
 *   at depth n px inside the glass edge the studio shows the picture from s(n) = n + e(n) px further in (e = profile * bend). Contour n of a
 *   rounded rectangle maps onto contour s(n) by an (anisotropic) scale about the centre, so every thin ring of the bezel is one clipped,
 *   scaled copy of a snapshot of the video behind the glass. ~10-20 rings per piece.
 *
 * HONEST LIMITS (read this):
 *  - Only the feed video is bent. Text, avatars and other page content behind a glass piece are not (WebKit gives no way to read them).
 *    A glass piece over anything that is not the playing feed video (a sheet, the profile page, a message list) gets no refraction layer.
 *  - No red/green/blue split on this path (a 2D canvas cannot split channels without reading pixels).
 *  - Written and pixel-tested in Chromium (iPhone emulation) only. Never run on a real iPhone by me: real Safari look, frame rate and battery are UNVERIFIED.
 * SWITCH: ?lgsrefract=off (remembered) / ?lgsrefract=on / ?lgsrefract=debug.  Delete the <script> tag to remove it completely.
 * STOPS (canvases removed, no loop): flat tier (Android), switched off, feed not open, hidden tab, performance governor level 1/2, reduced transparency,
 * video not playing/ready, or its own frame cost too high (self-protection, remembered for the tab session). */
(function () {
  'use strict';
  var W = window, D = document, H = D.documentElement, L = W.BMNLGS;
  if (!L || W.BMNLGSRefract) return;
  var KEY = 'bmn-lgs-refract', SKEY = 'bmn-lgs-refract-slow', UA = navigator.userAgent || '';
  function ls(k, v, s) { var st; try { st = s ? sessionStorage : localStorage; if (v === undefined) return st.getItem(k); if (v === null) st.removeItem(k); else st.setItem(k, v); } catch (_) { } return null; }
  var mode = ''; try { var m = /[?&]lgsrefract=(on|off|debug)/.exec(location.search); if (m) { mode = m[1]; ls(KEY, m[1] === 'off' ? 'off' : null); } } catch (_) { }
  var ios = /iPhone|iPad|iPod/.test(UA) || (/Macintosh/.test(UA) && navigator.maxTouchPoints > 1);
  var state = { on: false, why: 'init', hosts: 0, drawn: 0, frames: 0, ms: 0, fps: 0, video: false };
  var busy = false, hosts = [], map = new WeakMap(), scanT = 0, vcb = 0, raf = 0, rvfcVid = null, lastDraw = 0, slow = 0, costN = 0, costSum = 0, activeVid = null, running = false;
  /* the studio bend is tuned for ~100 px shapes; on 36-56 px UI pieces it would sample from the far side of the piece. Real iOS bends the picture by about a quarter of the piece's short side. */
  var BEND_CAP = 0.24;
  var DPR = Math.min(2, Math.max(1, W.devicePixelRatio || 1));
  var snap = D.createElement('canvas'), sctx = snap.getContext && snap.getContext('2d');
  var debug = mode === 'debug';

  function setWhy(w) { state.why = w; H.setAttribute('data-bmn-lgs-refract', w === 'on' ? 'on' : 'off:' + w); }
  function allowedGlobally() {
    if (!sctx) return 'no-canvas';
    if (W.__bmnFlat || H.classList.contains('bmn-glass-flat')) return 'flat';
    if (!H.classList.contains('bmn-glass-on')) return 'no-engine';
    if (!ios && mode !== 'on' && mode !== 'debug') return 'not-ios';
    if (ls(KEY) === 'off' || mode === 'off' || H.classList.contains('bmn-no-refract')) return 'off';
    if (ls(SKEY, undefined, true) === '1' && mode !== 'on') return 'too-slow';
    if (H.classList.contains('bmn-fx-1') || H.classList.contains('bmn-fx-2')) return 'governor';
    try { if (W.matchMedia('(prefers-reduced-transparency: reduce)').matches) return 'reduced-transparency'; } catch (_) { }
    if (D.hidden) return 'hidden';
    var st = D.getElementById('lgttStage'); if (!st || st.getAttribute('data-view') !== 'feed') return 'not-feed';
    return '';
  }

  /* ---------- geometry (cached per size) ---------- */
  var geoCache = {}, geoKeys = [];
  function radiusOf(node, w, h) { var cs = getComputedStyle(node).borderTopLeftRadius || '0', r = parseFloat(cs) || 0; if (/%$/.test(cs)) r = Math.min(w, h) * r / 100; return Math.max(0, Math.min(r, Math.min(w, h) / 2)); }
  function geoFor(w, h, r) {
    var key = w + 'x' + h + 'r' + r + 'd' + DPR; if (geoCache[key]) return geoCache[key];
    var o = L.opt(), k = L.scaleFor(w, h), T = o.thickness * k, B = Math.min(L.bendPx(k, o), BEND_CAP * Math.min(w, h)), half = Math.min(w, h) / 2;
    var lim = Math.max(1, Math.min(r > 0.5 ? r : half, half) - 0.6), nb = Math.max(8, Math.min(26, Math.round(T * DPR / 1.0))), ns = Math.max(5, Math.round(nb / 2));
    function sOf(n) { return Math.min(n + L.profile(n, T, o.index) * B, lim); }
    var bands = [], nodes = [], i;
    for (i = 0; i < nb; i++) { var n0 = i * T / nb, n1 = (i + 1) * T / nb, nm = (n0 + n1) / 2; bands.push({ n0: n0, n1: n1, nm: nm, s: sOf(nm) }); }
    for (i = 0; i <= ns; i++) { var nn = i * T / ns; nodes.push({ n: nn, s: nn >= T - 1e-6 ? T : sOf(nn) }); }
    var g = { T: T, B: B, bands: bands, nodes: nodes, r: r }; geoCache[key] = g; geoKeys.push(key); if (geoKeys.length > 60) delete geoCache[geoKeys.shift()]; return g;
  }
  function rr(c, x, y, w, h, r) { r = Math.max(0, Math.min(r, w / 2, h / 2)); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }

  /* ---------- hosts ---------- */
  var SKIP = '.lg-track__lens,.lg-mirror,.lgtt-act-btn,.lgtt-side .lgtt-btn';   /* the like / comment / save / share / sound icons are plain icons, not glass: they must never get a bent-picture ring */
  function blurOf(cs) { var f = cs.backdropFilter || cs.webkitBackdropFilter || '', m = /blur\(([\d.]+)px\)/.exec(f); return m ? parseFloat(m[1]) : 0; }
  function opaque(e) { var c = getComputedStyle(e).backgroundColor, m = /rgba?\(([^)]+)\)/.exec(c); if (!m) return false; var p = m[1].split(/[ ,\/]+/).filter(Boolean); return p.length < 4 ? true : parseFloat(p[3]) >= 0.6; }
  function eligible(node) {
    if (node.matches(SKIP) || node.closest('.lg-track__lens')) return false;
    var w = node.offsetWidth, h = node.offsetHeight; if (w < 24 || h < 24 || w > 460 || h > 160) return false;
    var cs = getComputedStyle(node); if (!node.parentNode) return false;
    if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity < .05) return false;
    if (blurOf(cs) > 6) return false;
    if (!blurOf(cs) && /rgba\([^)]*,\s*0\)$/.test(cs.backgroundColor || '') && (!cs.boxShadow || cs.boxShadow === 'none') && !node.classList.contains('lg-track__glass')) return false;   /* fully clear, no rim: nothing to bend */                                   /* Frosted / Tinted / sheets: heavy blur hides the bend, keep them as they are */
    var r = node.getBoundingClientRect(); if (r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth) return false;
    /* the first thing directly behind the glass must be the feed video, otherwise (a sheet, an avatar, another page) there is nothing honest to bend */
    var grp = node.closest('#lgttDock,#lgttTabs,.lgtt-top-row,.bmn-gn'), cx = r.left + r.width / 2, cy = r.top + r.height / 2, l = D.elementsFromPoint(cx, cy), i, e;
    for (i = 0; i < l.length; i++) {
      e = l[i]; if (node.contains(e) || (grp && grp.contains(e)) || e.closest('.lg-glass')) continue;
      if (e.contains(node) || (grp && e.contains(grp))) { if (opaque(e)) return false; continue; }      /* a panel with a solid background behind the glass (inbox, sheet, page) */
      return e.tagName === 'VIDEO' && e === activeVid;
    }
    return false;
  }
  function mkCanvas() {
    var c = D.createElement('canvas'); c.className = 'bmn-lgs-rf'; c.setAttribute('aria-hidden', 'true');
    c.style.cssText = 'position:absolute;left:0;top:0;pointer-events:none;opacity:0;transition:opacity .12s linear';
    return c;
  }
  /* the canvas lives in the video's own container, right after the <video>: everything the app paints over the video (shade gradients, captions)
     stays on top of it, and every glass piece's own blur / tint / rim acts on it exactly as on the video */
  function place(c) { var v = activeVid, par = v && v.parentNode; if (par && c.parentNode !== par) par.insertBefore(c, v.nextSibling); }
  function attach(node) {
    var it = map.get(node); if (it) return it;
    var c = mkCanvas(); c.__it = null; place(c);
    it = { node: node, c: c, g: c.getContext('2d'), w: 0, h: 0, sig: '', shown: false, ox: -1e9, oy: -1e9 }; c.__it = it; map.set(node, it); hosts.push(it); return it;
  }
  function detach(it) { try { it.c.remove(); } catch (_) { } map.delete(it.node); }
  function clearAll() { hosts.forEach(detach); hosts = []; state.hosts = 0; }

  /* ---------- active video ---------- */
  function pickVideo() {
    var vs = D.querySelectorAll('#lgttFeed video.lgtt-vid, #lgtt .lgtt-media video'), best = null, bestA = 0, i, vh = innerHeight, vw = innerWidth;
    for (i = 0; i < vs.length; i++) {
      var v = vs[i]; if (v.readyState < 2 || !v.videoWidth) continue;
      var r = v.getBoundingClientRect(), a = Math.max(0, Math.min(r.right, vw) - Math.max(r.left, 0)) * Math.max(0, Math.min(r.bottom, vh) - Math.max(r.top, 0));
      if (a > bestA) { bestA = a; best = v; }
    }
    return bestA > vw * vh * 0.35 ? best : null;
  }
  /* screen point -> video pixel, object-fit: cover / contain / fill with the element's object-position (default centre) */
  function vmap(v) {
    var r = v.getBoundingClientRect(), cs = getComputedStyle(v), fit = cs.objectFit || 'fill', vw = v.videoWidth, vh = v.videoHeight, sc, dw, dh;
    if (fit === 'cover') sc = Math.max(r.width / vw, r.height / vh); else if (fit === 'contain' || fit === 'scale-down') sc = Math.min(r.width / vw, r.height / vh); else sc = 0;
    if (!sc) return { x0: r.left, y0: r.top, kx: r.width / vw, ky: r.height / vh };
    dw = vw * sc; dh = vh * sc; var op = (cs.objectPosition || '50% 50%').split(' '), px = parseFloat(op[0]) / 100, py = parseFloat(op[1]) / 100;
    if (isNaN(px)) px = .5; if (isNaN(py)) py = .5;
    return { x0: r.left + (r.width - dw) * px, y0: r.top + (r.height - dh) * py, kx: sc, ky: sc };
  }

  /* ---------- drawing ---------- */
  /* the bend itself: g = target 2D context, src = canvas holding the picture behind the glass (W2 x H2 device px), w x h CSS px, r corner radius, s px per CSS px */
  function paintRing(g, src, W2, H2, w, h, r, geo, s) {
    var bands = geo.bands, nodes = geo.nodes, T = geo.T, ov = 0.4, i, half = Math.min(w, h) / 2;
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, W2, H2); g.setTransform(s, 0, 0, s, 0, 0);
    if (r < 0.5) r = 0.5;
    var capsH = r >= h / 2 - 0.01 && w > h + 0.5, capsV = r >= w / 2 - 0.01 && h > w + 0.5, disc = r >= half - 0.01 && Math.abs(w - h) <= 0.5, regs = [];
    /* radial regions: rect (dest) + centre of the arc the normal points away from */
    if (disc) regs.push([0, 0, w, h, w / 2, h / 2]);
    else if (capsH) { regs.push([0, 0, r, h, r, h / 2]); regs.push([w - r, 0, r, h, w - r, h / 2]); }
    else if (capsV) { regs.push([0, 0, w, r, w / 2, r]); regs.push([0, h - r, w, r, w / 2, h - r]); }
    else { regs.push([0, 0, r, r, r, r]); regs.push([w - r, 0, r, r, w - r, r]); regs.push([0, h - r, r, r, r, h - r]); regs.push([w - r, h - r, r, r, w - r, h - r]); }
    var j, rg, b, n0, n1, k;
    for (j = 0; j < regs.length; j++) {
      rg = regs[j];
      for (i = 0; i < bands.length; i++) {
        b = bands[i]; n0 = b.n0; n1 = Math.min(T, b.n1 + ov); k = (r - b.nm) / Math.max(0.5, r - b.s);          /* dest radius / source radius (>1: the rim shows the picture from further in, magnified) */
        g.save(); g.beginPath(); g.rect(rg[0], rg[1], rg[2], rg[3]); g.clip(); g.beginPath(); rr(g, n0, n0, w - 2 * n0, h - 2 * n0, r - n0); rr(g, n1, n1, w - 2 * n1, h - 2 * n1, r - n1); g.clip('evenodd');
        g.translate(rg[4], rg[5]); g.scale(k, k); g.translate(-rg[4], -rg[5]); g.drawImage(src, 0, 0, W2, H2, 0, 0, w, h); g.restore();
      }
    }
    /* straight edges: the normal is constant, so the bend is a shift along it; piecewise linear between nodes = continuous, no steps */
    var sides = [], x0 = capsV || disc ? 0 : r, x1 = capsV || disc ? w : w - r, y0 = capsH || disc ? 0 : r, y1 = capsH || disc ? h : h - r;
    if (!disc && !capsV && w - 2 * r > 0.5) { sides.push('t'); sides.push('b'); }
    if (!disc && !capsH && h - 2 * r > 0.5) { sides.push('l'); sides.push('r'); }
    if (capsH && w - 2 * r > 0.5) { sides = ['t', 'b']; } if (capsV && h - 2 * r > 0.5) { sides = ['l', 'r']; }
    var q, d, a0, a1, ds;
    for (j = 0; j < sides.length; j++) {
      var sd = sides[j];
      for (i = 0; i < nodes.length - 1; i++) {
        a0 = nodes[i]; a1 = nodes[i + 1]; ds = a1.s - a0.s; if (Math.abs(ds) < 0.02) ds = ds < 0 ? -0.02 : 0.02; q = (a1.n - a0.n) / ds;        /* dest px per source px */
        var d0 = a0.n, d1 = Math.min(T, a1.n + (i < nodes.length - 2 ? ov : 0));
        g.save(); g.beginPath();
        if (sd === 't') { g.rect(r, d0, w - 2 * r, d1 - d0); g.clip(); g.translate(0, d0); g.scale(1, q); g.translate(0, -a0.s); }
        else if (sd === 'b') { g.rect(r, h - d1, w - 2 * r, d1 - d0); g.clip(); g.translate(0, h - d0); g.scale(1, q); g.translate(0, -(h - a0.s)); }
        else if (sd === 'l') { g.rect(d0, r, d1 - d0, h - 2 * r); g.clip(); g.translate(d0, 0); g.scale(q, 1); g.translate(-a0.s, 0); }
        else { g.rect(w - d1, r, d1 - d0, h - 2 * r); g.clip(); g.translate(w - d0, 0); g.scale(q, 1); g.translate(-(w - a0.s), 0); }
        g.drawImage(src, 0, 0, W2, H2, 0, 0, w, h); g.restore();
      }
    }
  }
  function drawOne(it, v, vm) {
    var node = it.node, w = node.offsetWidth, h = node.offsetHeight; if (w < 8 || h < 8) return false;
    var br = node.getBoundingClientRect(), sx = (br.left - vm.x0) / vm.kx, sy = (br.top - vm.y0) / vm.ky, sw = br.width / vm.kx, sh = br.height / vm.ky;
    if (sx < 0 || sy < 0 || sx + sw > v.videoWidth || sy + sh > v.videoHeight) return false;
    var s = DPR, W2 = Math.round(w * s), H2 = Math.round(h * s);
    if (it.c.parentNode !== v.parentNode) place(it.c);
    var mr = v.parentNode.getBoundingClientRect(), ox = Math.round((br.left - mr.left) * 100) / 100, oy = Math.round((br.top - mr.top) * 100) / 100;
    if (it.ox !== ox || it.oy !== oy) { it.ox = ox; it.oy = oy; it.c.style.left = ox + 'px'; it.c.style.top = oy + 'px'; }
    if (it.w !== w || it.h !== h) { it.c.style.width = w + 'px'; it.c.style.height = h + 'px'; it.c.width = W2; it.c.height = H2; it.w = w; it.h = h; it.r = radiusOf(node, w, h); it.geo = geoFor(w, h, it.r); }
    if (snap.width !== W2 || snap.height !== H2) { snap.width = W2; snap.height = H2; }
    sctx.drawImage(v, sx, sy, sw, sh, 0, 0, W2, H2);
    paintRing(it.g, snap, W2, H2, w, h, it.r, it.geo, s);
    if (!it.shown) { it.shown = true; it.c.style.opacity = '1'; }
    return true;
  }
  function frame() {
    var t0 = performance.now(), v = activeVid; if (!v || v.readyState < 2) return;
    var vm = vmap(v), n = 0, i;
    for (i = 0; i < hosts.length; i++) { var it = hosts[i]; if (!it.node.isConnected) continue; try { if (drawOne(it, v, vm)) n++; else if (it.shown) { it.shown = false; it.c.style.opacity = '0'; } } catch (_) { } }
    var dt = performance.now() - t0; state.drawn = n; state.frames++; state.ms = dt;
    costSum += dt; costN++;
    if (costN >= 40) { var avg = costSum / costN; costSum = 0; costN = 0; if (avg > 14) { slow++; if (slow >= 2) { ls(SKEY, '1', true); stop('too-slow'); } } else slow = 0; }
  }

  /* ---------- scheduling ---------- */
  function tick(now) {
    vcb = 0; raf = 0; if (!running) return;
    if (!busy && (!lastDraw || now - lastDraw >= 40)) { lastDraw = now || performance.now(); frame(); }
    schedule();
  }
  function schedule() {
    if (!running || vcb || raf) return; var v = activeVid;
    if (v && v.requestVideoFrameCallback && !v.paused) { rvfcVid = v; vcb = v.requestVideoFrameCallback(function (n) { tick(n); }); }
    else raf = requestAnimationFrame(function (n) { if (v && v.paused) { lastDraw = 0; frame(); raf = 0; setTimeout(schedule, 250); return; } tick(n); });
  }
  function start() { if (running) return; running = true; state.on = true; setWhy('on'); schedule(); }
  function stop(why) {
    running = false; state.on = false; if (vcb && rvfcVid && rvfcVid.cancelVideoFrameCallback) { try { rvfcVid.cancelVideoFrameCallback(vcb); } catch (_) { } } vcb = 0;
    if (raf) { cancelAnimationFrame(raf); raf = 0; } clearAll(); setWhy(why || 'off');
  }
  function scan() {
    scanT = 0; var why = allowedGlobally(); if (why) { if (state.why !== why || running) stop(why); return; }
    activeVid = pickVideo(); state.video = !!activeVid; if (!activeVid) { if (running || state.why === 'on') stop('no-video'); else setWhy('no-video'); return; }
    var nodes = D.querySelectorAll('.lg-glass'), keep = [], i;
    for (i = 0; i < nodes.length; i++) { var nd = nodes[i]; try { if (eligible(nd)) keep.push(attach(nd)); else if (map.has(nd)) detach(map.get(nd)); } catch (_) { } }
    hosts = keep; state.hosts = hosts.length;
    var cvs = D.querySelectorAll('canvas.bmn-lgs-rf'), j; for (j = 0; j < cvs.length; j++) { var ci = cvs[j].__it; if (!ci || keep.indexOf(ci) < 0) cvs[j].remove(); }   /* orphans of glass that was re-rendered or removed */
    if (!hosts.length) { if (running) { running = false; state.on = false; if (vcb && rvfcVid && rvfcVid.cancelVideoFrameCallback) { try { rvfcVid.cancelVideoFrameCallback(vcb); } catch (_) { } } vcb = 0; if (raf) { cancelAnimationFrame(raf); raf = 0; } } setWhy('no-glass-over-video'); return; }
    if (!running) start(); else schedule();
  }
  function later(ms) { if (!scanT) scanT = setTimeout(scan, ms || 220); }
  function init() {
    new MutationObserver(function (recs) { for (var i = 0; i < recs.length; i++) { var r = recs[i]; if (r.type !== 'childList') { later(260); return; } var ns = [].slice.call(r.addedNodes).concat([].slice.call(r.removedNodes)); for (var j = 0; j < ns.length; j++) if (!(ns[j].classList && ns[j].classList.contains('bmn-lgs-rf'))) { later(260); return; } } }).observe(D.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'data-view'] });
    D.addEventListener('visibilitychange', function () { later(50); });
    W.addEventListener('resize', function () { geoCache = {}; geoKeys = []; later(120); }); W.addEventListener('orientationchange', function () { later(300); });
    D.addEventListener('play', function () { later(80); }, true); D.addEventListener('loadeddata', function () { later(80); }, true); D.addEventListener('pause', function () { later(80); }, true);
    /* a finger on the screen (swipe between videos, scroll) gets every frame: the ring is not repainted until it lifts */
    var busyT = 0, hold = function () { busy = true; clearTimeout(busyT); }, rel = function () { clearTimeout(busyT); busyT = setTimeout(function () { busy = false; lastDraw = 0; }, 220); };
    D.addEventListener('touchstart', hold, { passive: true, capture: true }); D.addEventListener('touchmove', hold, { passive: true, capture: true });
    D.addEventListener('touchend', rel, { passive: true, capture: true }); D.addEventListener('touchcancel', rel, { passive: true, capture: true });
    D.addEventListener('scroll', function () { hold(); rel(); }, { passive: true, capture: true });
    setInterval(function () { if (!D.hidden && !busy) scan(); }, 900);                   /* feed swipes change the active video without a DOM event we can rely on */
    W.addEventListener('bmn-perf-level', function () { later(30); });
    scan();
    if (debug) { var bd = D.createElement('div'); bd.style.cssText = 'position:fixed;left:6px;bottom:6px;z-index:2147483647;font:10px/1.3 monospace;color:#0f0;background:#000a;padding:3px 5px;border-radius:4px;pointer-events:none'; D.body.appendChild(bd); setInterval(function () { bd.textContent = 'lgsrefract ' + state.why + ' hosts ' + state.hosts + ' drawn ' + state.drawn + ' ' + state.ms.toFixed(1) + 'ms'; }, 500); }
  }
  W.BMNLGSRefract = { _paintRing: paintRing, _geoFor: geoFor, status: function () { return { on: state.on, why: state.why, hosts: state.hosts, drawn: state.drawn, frames: state.frames, lastMs: state.ms, video: state.video }; },
    on: function () { ls(KEY, null); ls(SKEY, null, true); mode = 'on'; later(10); }, off: function () { ls(KEY, 'off'); mode = 'off'; stop('off'); }, rescan: function () { later(10); } };
  if (D.readyState === 'loading') D.addEventListener('DOMContentLoaded', init); else init();
})();
