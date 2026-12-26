/* bmn-refract.js: real refraction for BMN's floating glass (dock, top tabs, message composer, banners).
 *
 * WHAT IT DOES: whatever is BEHIND a glass pill (video, messages, numbers, photos) is bent at the pill's rim like a thick lens, with a faint
 * colour split, on top of the normal blur. It uses an SVG displacement filter (feDisplacementMap) as a backdrop-filter and a displacement map that is
 * drawn for each pill's own size and corner radius. Nothing is copied or redrawn: the browser bends the real pixels.
 *
 * HONEST LIMITS (read this):
 *  - Only Chromium browsers (Chrome / Edge / Android Chrome / Samsung Internet) accept an SVG filter inside backdrop-filter. iPhone Safari and every
 *    other iOS browser (WebKit) do NOT, so on an iPhone this file switches itself off (data-bmn-refract="unsupported") and the existing glass stays as it is.
 *    The separate opt-in WebGL dock lens (bmn-dock-refract.js, ?dockrefract=on) is the only real-refraction path that can run on iOS, and it needs CORS on the video host.
 *  - It is heavier than a plain blur, so it is ON only on capable devices (>= 4 GB memory and >= 6 cores, or desktop) while the performance governor is at level 0,
 *    and is released at once on reduced-transparency, hidden tab or governor level 1/2. ?refract=on forces it, ?refract=off turns it off (remembered).
 *  - Verified only in a Chromium emulator (pixel test). Never run on a real Android phone by me.
 * Reversible: delete the <script> tag (and bmn-refract.css link). */
(function () {
  'use strict';
  var W = window, D = document, H = D.documentElement;
  if (W.BMNRefract) return;
  var KEY = 'bmn-refract', SVGNS = 'http://www.w3.org/2000/svg';
  var SELECTORS = ['#lgtt .lgtt-dock', '#lgtt .lgtt-tabs', '#bmnMsg .bm-composer', '#bmnMsg .bm-bar', '.bmn-banner', '#bmnBanner'];
  var UA = navigator.userAgent || '';
  var iosEngine = /iPhone|iPad|iPod|CriOS|FxiOS|EdgiOS/.test(UA) || (/Macintosh/.test(UA) && navigator.maxTouchPoints > 1);
  var blink = !iosEngine && (/Chrome\/|Chromium\/|SamsungBrowser\//.test(UA) || !!W.chrome);
  function sup() { try { return !!(W.CSS && CSS.supports && (CSS.supports('backdrop-filter', 'url(#a) blur(1px)') || CSS.supports('-webkit-backdrop-filter', 'url(#a) blur(1px)'))); } catch (_) { return false; } }
  var androidUA = /Android/i.test(UA) && !/[?&]glass=full(&|$)/.test(location.search);   /* Liquid Glass is iPhone-only: Android never gets refraction */
  var capable = blink && !androidUA && sup();
  function ls(k, v) { try { if (v === undefined) return localStorage.getItem(k); if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (_) { } return null; }
  try { var m = /[?&]refract=(on|off|auto)/.exec(location.search); if (m) ls(KEY, m[1] === 'auto' ? null : m[1]); } catch (_) { }
  function strong() { var mem = navigator.deviceMemory || 4, cores = navigator.hardwareConcurrency || 4, mobile = /Android|Mobile/.test(UA); return !mobile || (mem >= 4 && cores >= 6); }
  function allowed() {
    if (!capable) return false;
    if (ls(KEY) === 'off') return false;
    if (H.classList.contains('bmn-fx-1') || H.classList.contains('bmn-fx-2')) return false;
    try { if (W.matchMedia('(prefers-reduced-transparency: reduce)').matches) return false; } catch (_) { }
    if (D.hidden) return false;
    return ls(KEY) === 'on' || strong();
  }

  var svg = null, defs = null, items = new WeakMap(), list = [], nextId = 1, running = false, ro = null, mo = null, raf = 0;
  function ensureSvg() {
    if (svg) return;
    svg = D.createElementNS(SVGNS, 'svg'); svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('width', '0'); svg.setAttribute('height', '0');
    svg.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden;pointer-events:none'; defs = D.createElementNS(SVGNS, 'defs'); svg.appendChild(defs);
    (D.body || H).appendChild(svg);
  }

  /* displacement map for a rounded rectangle: R = x shift, G = y shift (128 = none); inside the rim the sample is taken from further towards the centre (magnifying lens) */
  function mapURL(w, h, r, bezel) {
    var c = D.createElement('canvas'); c.width = w; c.height = h; var g = c.getContext('2d'); if (!g) return null;
    var img = g.createImageData(w, h), d = img.data, hw = w / 2, hh = h / 2, i = 0;
    for (var y = 0; y < h; y++) for (var x = 0; x < w; x++, i += 4) {
      var px = x + .5 - hw, py = y + .5 - hh, qx = Math.abs(px) - (hw - r), qy = Math.abs(py) - (hh - r);
      var ox = Math.max(qx, 0), oy = Math.max(qy, 0), outside = Math.sqrt(ox * ox + oy * oy), sdf = outside + Math.min(Math.max(qx, qy), 0) - r, edge = -sdf;
      var dx = 0, dy = 0;
      if (edge >= 0 && edge < bezel) {
        var t = 1 - edge / bezel, mag = t * t * (3 - 2 * t);
        var nx, ny;
        if (qx > 0 && qy > 0) { nx = (px < 0 ? -1 : 1) * ox / (outside || 1); ny = (py < 0 ? -1 : 1) * oy / (outside || 1); }
        else if (qx > qy) { nx = px < 0 ? -1 : 1; ny = 0; } else { nx = 0; ny = py < 0 ? -1 : 1; }
        dx = -nx * mag; dy = -ny * mag;
      }
      d[i] = Math.round(127.5 + 127 * dx); d[i + 1] = Math.round(127.5 + 127 * dy); d[i + 2] = 128; d[i + 3] = 255;
    }
    g.putImageData(img, 0, 0); try { return c.toDataURL('image/png'); } catch (_) { return null; }
  }
  var CH = { r: '1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0', g: '0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0', b: '0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0' };
  function el(n, a) { var e = D.createElementNS(SVGNS, n); for (var k in a) e.setAttribute(k, a[k]); return e; }

  function build(node, it) {
    var r = node.getBoundingClientRect(), w = Math.round(r.width), h = Math.round(r.height);
    if (w < 24 || h < 24) return false;
    if (it.w === w && it.h === h) return true;
    var rad = parseFloat(getComputedStyle(node).borderTopLeftRadius) || 0; rad = Math.max(8, Math.min(rad || h / 2, w / 2, h / 2));
    var lgs = window.BMNLGS && BMNLGS.dispMap ? BMNLGS.dispMap(w, h, rad) : null;     /* Liquid Glass Studio bevel profile (bmn-glass/bmn-lgs.js) */
    var bezel = Math.max(10, Math.min(rad * 0.95, h * 0.42, 34)), url = lgs ? lgs.url : mapURL(w, h, rad, bezel); if (!url) return false;
    var S = lgs ? lgs.scale : Math.round(Math.min(40, Math.max(14, bezel * 1.25))), id = it.id;
    var old = D.getElementById(id); if (old) old.remove();
    var f = el('filter', { id: id, x: '0', y: '0', width: String(w), height: String(h), filterUnits: 'userSpaceOnUse', 'color-interpolation-filters': 'sRGB' });
    f.appendChild(el('feImage', { href: url, x: '0', y: '0', width: String(w), height: String(h), preserveAspectRatio: 'none', result: 'map' }));
    var sc = lgs ? lgs.channels : { r: S * 0.9, g: S, b: S * 1.12 };
    ['r', 'g', 'b'].forEach(function (c) {
      f.appendChild(el('feDisplacementMap', { in: 'SourceGraphic', in2: 'map', scale: String(sc[c]), xChannelSelector: 'R', yChannelSelector: 'G', result: 'd' + c }));
      f.appendChild(el('feColorMatrix', { in: 'd' + c, type: 'matrix', values: CH[c], result: 'c' + c }));
    });
    f.appendChild(el('feBlend', { in: 'cr', in2: 'cg', mode: 'screen', result: 'rg' }));
    f.appendChild(el('feBlend', { in: 'rg', in2: 'cb', mode: 'screen' }));
    defs.appendChild(f);
    node.style.setProperty('--bmn-rf', 'url(#' + id + ')');
    it.w = w; it.h = h; return true;
  }

  /* the glass engine (html.bmn-glass-on) draws the dock itself and the dock deliberately has no CSS backdrop layer: never add a second one on top */
  function owned(node) { return node.id === 'lgttDock' && H.classList.contains('bmn-glass-on'); }
  function attach(node) {
    if (items.has(node) || owned(node)) return;
    var it = { id: 'bmnRf' + (nextId++), w: 0, h: 0, t: 0 }; items.set(node, it); list.push(node);
    if (ro) ro.observe(node);
    refresh(node);
  }
  function refresh(node) {
    var it = items.get(node); if (!it) return;
    if (build(node, it)) node.setAttribute('data-bmn-rf', '1'); else node.removeAttribute('data-bmn-rf');
  }
  function scan() {
    raf = 0; if (!running) return;
    SELECTORS.forEach(function (s) { try { D.querySelectorAll(s).forEach(attach); } catch (_) { } });
    list = list.filter(function (n) { if (n.isConnected) return true; if (ro) ro.unobserve(n); return false; });
  }
  function schedule() { if (!raf && running) raf = (W.requestAnimationFrame || setTimeout)(scan); }

  function start() {
    if (running) return; running = true; ensureSvg();
    H.classList.add('bmn-refract-on'); H.setAttribute('data-bmn-refract', 'blink');
    if (W.ResizeObserver) ro = new ResizeObserver(function (es) { es.forEach(function (e) { var n = e.target, it = items.get(n); if (!it) return; clearTimeout(it.t); it.t = setTimeout(function () { refresh(n); }, 120); }); });
    mo = new MutationObserver(schedule); mo.observe(D.documentElement, { childList: true, subtree: true });
    scan();
  }
  function stop(reason) {
    if (running) {
      running = false; if (mo) { mo.disconnect(); mo = null; } if (ro) { ro.disconnect(); ro = null; }
      list.forEach(function (n) { n.removeAttribute('data-bmn-rf'); n.style.removeProperty('--bmn-rf'); }); list = []; items = new WeakMap();
      if (defs) while (defs.firstChild) defs.removeChild(defs.firstChild);
    }
    H.classList.remove('bmn-refract-on'); H.setAttribute('data-bmn-refract', capable ? 'off' : 'unsupported'); stats.reason = reason || '';
  }
  var stats = { reason: '' };
  /* the engine may mount after we attached: let go of anything it owns */
  function release() { list = list.filter(function (n) { if (!owned(n)) return true; n.removeAttribute('data-bmn-rf'); n.style.removeProperty('--bmn-rf'); if (ro) ro.unobserve(n); items.delete(n); var f = D.getElementById('bmnRf' + 0); return false; }); }
  function sync(why) { var a = allowed(); if (a && !running) start(); else if (a && running) release(); else if (!a && (running || !H.hasAttribute('data-bmn-refract'))) stop(why || (capable ? 'paused' : 'unsupported')); }

  W.BMNRefract = {
    tier: capable ? 'blink' : 'unsupported', active: function () { return running; }, status: function () { return { capable: capable, blink: blink, ios: iosEngine, running: running, surfaces: list.length, reason: stats.reason }; },
    on: function () { ls(KEY, 'on'); sync('on'); }, off: function () { ls(KEY, 'off'); sync('off'); }, auto: function () { ls(KEY, null); sync('auto'); }, rescan: scan
  };
  /* follow the performance governor, tab visibility and reduced-transparency */
  new MutationObserver(function () { sync(); }).observe(H, { attributes: true, attributeFilter: ['class'] });
  W.addEventListener('bmn-perf-level', function () { sync(); }); D.addEventListener('visibilitychange', function () { sync('hidden'); });
  try { W.matchMedia('(prefers-reduced-transparency: reduce)').addEventListener('change', function () { sync(); }); } catch (_) { }
  function boot() { sync(); }
  if (D.readyState === 'loading') D.addEventListener('DOMContentLoaded', boot); else boot();
})();
