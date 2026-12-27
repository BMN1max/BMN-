/* bmn-lgs-apply.js - puts the exact Liquid Glass Studio rim light (bmn-lgs.js) on BMN's glass pieces.
 *
 * It does NOT add a second glass: it only replaces the picture the engine already uses for its rim (--lg-rim) with the studio's own
 * fresnel + glare + dark-edge rim, drawn once per size with 2D canvas (so it works on iPhone Safari too) and cached.
 * On Chromium engines that accept an SVG filter inside backdrop-filter (desktop Chrome/Edge, not iPhone) it also replaces the engine's
 * bend of the background by the studio's bevel profile with its red/green/blue split.
 * Switch off:  ?lgs=off  (remembered)  /  ?lgs=on.  Delete the two <script>/<link> lines to remove it completely. */
(function () {
  'use strict';
  var W = window, D = document, H = D.documentElement, L = W.BMNLGS;
  if (!L || W.BMNLGSApply) return;
  if (W.__bmnFlat || H.classList.contains('bmn-glass-flat')) return;     /* Android: no Liquid Glass at all */
  var KEY = 'bmn-lgs', SVGNS = 'http://www.w3.org/2000/svg', UA = navigator.userAgent || '';
  function ls(k, v) { try { if (v === undefined) return localStorage.getItem(k); if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (_) { } return null; }
  try { var m = /[?&]lgs=(on|off)/.exec(location.search); if (m) ls(KEY, m[1] === 'on' ? null : 'off'); } catch (_) { }
  var off = ls(KEY) === 'off';
  var ios = /iPhone|iPad|iPod|CriOS|FxiOS|EdgiOS/.test(UA) || (/Macintosh/.test(UA) && navigator.maxTouchPoints > 1);
  var blink = !ios && (/Chrome\/|Chromium\/|SamsungBrowser\//.test(UA) || !!W.chrome);
  var bend = blink && (function () { try { return !!(W.CSS && CSS.supports && (CSS.supports('backdrop-filter', 'url(#a) blur(1px)') || CSS.supports('-webkit-backdrop-filter', 'url(#a) blur(1px)'))); } catch (_) { return false; } })();
  var DPR = Math.min(3, Math.max(1, W.devicePixelRatio || 1));
  var items = new WeakMap(), list = [], ro = null, mo = null, timer = 0, svg = null, defs = null, fid = 1, filters = {};

  function ensureSvg() { if (svg) return; svg = D.createElementNS(SVGNS, 'svg'); svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('width', '0'); svg.setAttribute('height', '0'); svg.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden;pointer-events:none'; defs = D.createElementNS(SVGNS, 'defs'); svg.appendChild(defs); (D.body || H).appendChild(svg); }
  function el(n, a) { var e = D.createElementNS(SVGNS, n); for (var k in a) e.setAttribute(k, a[k]); return e; }
  var CH = { r: '1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0', g: '0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0', b: '0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0' };
  /* SVG filter with the studio's bevel profile: the three colour channels are bent by 1.14 / 1 / 0.86 of the same amount */
  function filterFor(w, h, r) {
    var key = w + 'x' + h + 'r' + r; if (filters[key]) return filters[key];
    ensureSvg(); var mp = L.dispMap(w, h, r); if (!mp) return null; var id = 'bmnLgs' + (fid++);
    var f = el('filter', { id: id, x: '0', y: '0', width: String(w), height: String(h), filterUnits: 'userSpaceOnUse', 'color-interpolation-filters': 'sRGB' });
    f.appendChild(el('feImage', { href: mp.url, x: '0', y: '0', width: String(w), height: String(h), preserveAspectRatio: 'none', result: 'map' }));
    ['r', 'g', 'b'].forEach(function (c) {
      f.appendChild(el('feDisplacementMap', { in: 'SourceGraphic', in2: 'map', scale: String(mp.channels[c]), xChannelSelector: 'R', yChannelSelector: 'G', result: 'd' + c }));
      f.appendChild(el('feColorMatrix', { in: 'd' + c, type: 'matrix', values: CH[c], result: 'c' + c }));
    });
    f.appendChild(el('feBlend', { in: 'cr', in2: 'cg', mode: 'screen', result: 'rg' })); f.appendChild(el('feBlend', { in: 'rg', in2: 'cb', mode: 'screen' }));
    defs.appendChild(f); var v = 'url(#' + id + ')'; filters[key] = v;
    var ks = Object.keys(filters); if (ks.length > 40) { var k0 = ks[0], fe = D.getElementById(filters[k0].slice(5, -1)); if (fe) fe.remove(); delete filters[k0]; }
    return v;
  }
  /* the studio's dark edge matters on light pages (a white rim does not show on white), so light tone gets a stronger one */
  function toneOf(node) { var t = node.getAttribute && node.getAttribute('data-bmn-tone'); if (t === 'light' || t === 'dark') return t; return H.getAttribute('data-bmn-theme') === 'light' ? 'light' : 'dark'; }
  function optsFor(tone) { return { darkFactor: 0 }; }      /* no dark edge on any glass (it read as a black outline) */
  function radiusOf(node, w, h) { var r = parseFloat(getComputedStyle(node).borderTopLeftRadius) || 0; if (r <= 0 || r > Math.min(w, h) / 2) r = Math.min(w, h) / 2; return Math.max(6, Math.min(r, Math.min(w, h) / 2)); }
  function apply(node) {
    var w = Math.round(node.offsetWidth), h = Math.round(node.offsetHeight); if (w < 24 || h < 24 || w > 900 || h > 1400) return false;
    var it = items.get(node); if (it && it.w === w && it.h === h && !(bend && node.hasAttribute('data-lg-refract') && !node.style.getPropertyValue('--bmn-lgs-filter'))) return true;
    var r = Math.round(radiusOf(node, w, h) * 2) / 2, s = DPR; while (w * h * s * s > 650000 && s > 1) s -= .5; s = Math.max(1, s);
    var tone = toneOf(node), url = L.rimURL(w, h, r, s, optsFor(tone), [w, h, r, s, tone, 'nd'].join('|')); if (!url) return false;
    node.style.setProperty('--bmn-lgs-rim', 'url(' + url + ')'); node.setAttribute('data-bmn-lgs', '1');
    if (bend && node.hasAttribute('data-lg-refract')) { var fv = filterFor(w, h, r); if (fv) node.style.setProperty('--bmn-lgs-filter', fv); }
    if (it && bend && node.hasAttribute('data-lg-refract') && !node.style.getPropertyValue('--bmn-lgs-filter')) { var f2 = filterFor(w, h, r); if (f2) node.style.setProperty('--bmn-lgs-filter', f2); }
    if (!it) { items.set(node, it = { w: 0, h: 0, t: 0 }); list.push(node); if (ro) ro.observe(node); }
    it.w = w; it.h = h; return true;
  }
  /* lite tier (Android): no engine, so the rim goes on a thin overlay element inside each floating glass piece */
  var LITE = '#lgttDock,#lgttTabs,.lgtt-btn.lgtt-round,.bmn-banner,#bmnBanner,#bmnMsg .bm-composer,#bmnMsg .bm-bar';
  function applyLite(node) {
    var w = Math.round(node.offsetWidth), h = Math.round(node.offsetHeight); if (w < 24 || h < 24 || w > 900) return;
    var it = items.get(node); if (it && it.w === w && it.h === h) return;
    var r = Math.round(radiusOf(node, w, h) * 2) / 2, s = DPR; while (w * h * s * s > 650000 && s > 1) s -= .5; s = Math.max(1, s);
    var tone = toneOf(node), url = L.rimURL(w, h, r, s, optsFor(tone), [w, h, r, s, tone, 'nd'].join('|')); if (!url) return;
    var i = node.querySelector(':scope>.bmn-lgs-rim'); if (!i) { i = D.createElement('i'); i.className = 'bmn-lgs-rim'; i.setAttribute('aria-hidden', 'true'); node.insertBefore(i, node.firstChild); }
    if (getComputedStyle(node).position === 'static') node.style.position = 'relative';      /* never change a piece that is already positioned (fixed / absolute) */
    node.style.setProperty('--bmn-lgs-rim', 'url(' + url + ')'); node.setAttribute('data-bmn-lgs', 'lite');
    if (!it) { items.set(node, it = { w: 0, h: 0, t: 0 }); list.push(node); if (ro) ro.observe(node); } it.w = w; it.h = h;
  }
  function scan() {
    timer = 0; if (off) return;
    if (H.classList.contains('bmn-glass-lite')) { D.querySelectorAll(LITE).forEach(function (n) { try { applyLite(n); } catch (_) { } }); list = list.filter(function (n) { return n.isConnected; }); return; }
    if (!H.classList.contains('bmn-glass-on')) return;
    var nodes = D.querySelectorAll(bend ? '.lg-glass:not([data-bmn-lgs]),.lg-glass[data-lg-refract]:not([style*="--bmn-lgs-filter"])' : '.lg-glass:not([data-bmn-lgs])');
    for (var i = 0; i < nodes.length; i++) { try { apply(nodes[i]); } catch (_) { } }
    list = list.filter(function (n) { if (n.isConnected) return true; if (ro) ro.unobserve(n); return false; });
  }
  function schedule() { if (!timer && !off) timer = setTimeout(scan, 160); }
  function start() {
    if (W.ResizeObserver) ro = new ResizeObserver(function (es) { es.forEach(function (e) { var n = e.target, it = items.get(n); if (!it) return; clearTimeout(it.t); it.t = setTimeout(function () { try { if (n.getAttribute('data-bmn-lgs') === 'lite') applyLite(n); else apply(n); } catch (_) { } }, 140); }); });
    mo = new MutationObserver(schedule); mo.observe(D.documentElement, { childList: true, subtree: true });
    new MutationObserver(schedule).observe(H, { attributes: true, attributeFilter: ['class'] });
    scan(); setTimeout(scan, 900); setTimeout(scan, 2600);
    H.setAttribute('data-bmn-lgs-mode', bend ? 'rim+bend' : 'rim');
  }
  W.BMNLGSApply = { on: function () { ls(KEY, null); off = false; schedule(); }, off: function () { ls(KEY, 'off'); off = true; list.forEach(function (n) { n.removeAttribute('data-bmn-lgs'); n.style.removeProperty('--bmn-lgs-rim'); n.style.removeProperty('--bmn-lgs-filter'); }); H.removeAttribute('data-bmn-lgs-mode'); }, rescan: scan, filterFor: filterFor,
    status: function () { return { off: off, bend: bend, surfaces: list.length }; } };
  if (off) return;
  if (D.readyState === 'loading') D.addEventListener('DOMContentLoaded', start); else start();
})();
