/* BMN front page layer — core switch and shared helpers (Dec 2026).
   - Turns the new front-page styles on (html.bmn-front). ?front=classic turns them off on this device, ?front=on back on.
   - Shares small, safe helpers with bmn-discover.js and bmn-settings.js through window.BMNFront.
   No data, no secrets, no network calls in this file. */
(function () {
  'use strict';
  if (window.BMNFront) return;
  var root = document.documentElement, KEY = 'bmn-front-mode';
  function stored() { try { return localStorage.getItem(KEY); } catch (_) { return null; } }
  function store(v) { try { if (v) localStorage.setItem(KEY, v); else localStorage.removeItem(KEY); } catch (_) {} }
  var q = /[?&]front=(classic|on)\b/.exec(location.search);
  if (q) store(q[1] === 'classic' ? 'classic' : null);
  var on = stored() !== 'classic';
  root.classList.toggle('bmn-front', on);

  var esc = function (v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  /* Counts are shown only when they are real numbers. */
  function num(n) {
    if (n === null || n === undefined || n === '' || !isFinite(Number(n))) return '';
    n = Math.max(0, Math.round(Number(n)));
    if (n >= 1e6) return (n / 1e6).toFixed(n >= 1e7 ? 0 : 1).replace(/\.0$/, '') + 'M';
    if (n >= 1e3) return (n / 1e3).toFixed(n >= 1e4 ? 0 : 1).replace(/\.0$/, '') + 'K';
    return String(n);
  }
  function sb() { return window.bmnSupabase && typeof window.bmnSupabase.from === 'function' ? window.bmnSupabase : null; }
  function uid() { return (window.bmnSession && window.bmnSession.user && window.bmnSession.user.id) || null; }
  function toast(m, i) { try { window.LGTT && window.LGTT.toast && window.LGTT.toast(m, i); } catch (_) {} }
  function haptic(k) { try { window.LGTT && window.LGTT.haptic && window.LGTT.haptic(k || 'tap'); } catch (_) {} }
  /* Server-confirmed owner check (public.is_bmn_owner()). Only decides what is SHOWN; every owner action is checked again in the database. */
  var ownerP = null, ownerFor = null;
  function isOwner() {
    var c = sb(), me = uid(); if (!c || !me || typeof c.rpc !== 'function') return Promise.resolve(false);
    if (ownerP && ownerFor === me) return ownerP;
    ownerFor = me;
    ownerP = Promise.resolve(c.rpc('is_bmn_owner')).then(function (r) { var d = r && r.data; return !r.error && (d === true || (d && d.is_bmn_owner === true)); }, function () { return false; });
    return ownerP;
  }
  function whenReady(test, cb, tries) { tries = tries || 0; if (test()) { cb(); return; } if (tries > 120) return; setTimeout(function () { whenReady(test, cb, tries + 1); }, 250); }
  /* Resolve a stored media path (private bucket) to a URL with the site's existing resolver; https/blob/data pass through. */
  function mediaUrl(v) { v = String(v || ''); if (/^(https?:|blob:|data:)/i.test(v)) return Promise.resolve(v); if (!v) return Promise.resolve(''); try { if (typeof window.resolveStorageUrl === 'function') return window.resolveStorageUrl(v).catch(function () { return ''; }); } catch (_) {} return Promise.resolve(''); }

  /* ---------- Edge-to-edge on iPhone ----------
     1) The Liquid Glass Following/For You switch is placed by the glass engine at the original tabs' pixel position, and the
        engine re-measures only on window resize or when the tabs change SIZE. On iPhone the safe-area value often arrives after
        that first measurement (home-screen launch, rotation), which left the switch up inside the Dynamic Island as a dark,
        blurred pill. We watch the safe-area values and ask everything to re-measure when they change. The engine is not modified.
     2) Bottom safe area (home indicator). Root cause of the black strip: index.html forces html, body and #lgtt to #000 !important
        in app mode, in BOTH themes. Wherever BMN's layers do not reach the physical bottom of the screen (iOS home-screen apps can
        report a layout viewport shorter than the screen, and iOS paints the area around the web view from the page's canvas
        colour), that black shows as a strip under the dock. Fix: the canvas takes the colour of the surface that is actually at the
        bottom of the screen (theme page colour, or the dark video stage on the feed), live, on every view/theme/sheet change.
        No extra bar is drawn and the home indicator is untouched.
     3) If iOS reports such a gap, the dock's distance to the bottom is reduced by the gap (CSS var --bf-ios-gap) so it keeps its
        distance from the home indicator. The app is NOT stretched past the viewport any more: if iOS clips there, a stretched app
        cut the bottom of the dock off (the previous attempt, window.__bmnExtra, is withdrawn). */
  if (on) {
    var probe = null, last = '';
    var sizes = function () { if (!probe) return ''; var s = getComputedStyle(probe); return s.paddingTop + '|' + s.paddingBottom; };
    var nudge = function () { try { window.dispatchEvent(new Event('resize')); } catch (_) {} };
    var check = function () { var v = sizes(); if (v && v !== last) { last = v; nudge(); } measureGap(); canvasSoon(); };
    var isStandalone = function () { try { return navigator.standalone === true || matchMedia('(display-mode: standalone)').matches; } catch (_) { return false; } };
    var measureGap = function () {
      try {
        var gap = 0;
        if (root.classList.contains('bmn-ios') && isStandalone() && root.classList.contains('bmn-community-app')) {
          var portrait = innerHeight >= innerWidth, full = portrait ? Math.max(screen.height, screen.width) : Math.min(screen.height, screen.width);
          var vv = window.visualViewport, h = Math.max(innerHeight || 0, vv ? vv.height : 0);
          var g = Math.round(full - h);
          if (g > 2 && g <= 60 && !(vv && vv.height < innerHeight - 80)) gap = g; /* never while the keyboard is open */
        }
        if (window.__bmnFrontGap !== gap) { window.__bmnFrontGap = gap; root.style.setProperty('--bf-ios-gap', gap + 'px'); }
        if (window.__bmnExtraByFront) { window.__bmnExtraByFront = false; window.__bmnExtra = 0; if (window.__bmnFSApply) window.__bmnFSApply(); }
      } catch (_) {}
    };
    /* ---- canvas follows the bottom surface ---- */
    var THEME_BG = { dark: 'rgb(5, 6, 13)', light: 'rgb(243, 245, 251)' };
    var SKIP = { HTML: 1, BODY: 1 };
    var parse = function (c) { var m = /rgba?\(([^)]+)\)/.exec(c || ''); if (!m) return null; var a = m[1].split(',').map(function (x) { return parseFloat(x); }); return { r: a[0], g: a[1], b: a[2], a: a.length > 3 ? a[3] : 1 }; };
    var opaqueAt = function (x, y) {
      var list = document.elementsFromPoint(x, y) || [];
      for (var i = 0; i < list.length; i++) {
        var e = list[i];
        if (SKIP[e.tagName] || e.id === 'lgtt' || e.id === 'bmnSbFill' || e.id === 'bmnEdgeTop' || (e.closest && e.closest('#lgttDock'))) continue;
        var c = parse(getComputedStyle(e).backgroundColor);
        if (c && c.a >= 0.98) return 'rgb(' + Math.round(c.r) + ', ' + Math.round(c.g) + ', ' + Math.round(c.b) + ')';
      }
      return '';
    };
    var applied = '';
    var syncCanvas = function () {
      try {
        var lg = document.getElementById('lgtt');
        var app = root.classList.contains('bmn-community-app') && lg && lg.classList.contains('is-open');
        if (!app) { if (applied) { root.style.removeProperty('background-color'); document.body.style.removeProperty('background-color'); if (lg) lg.style.removeProperty('background-color'); applied = ''; root.removeAttribute('data-bmn-canvas'); } return; }
        var theme = root.getAttribute('data-bmn-theme') === 'light' ? 'light' : 'dark';
        var y = Math.max(0, (innerHeight || 0) - 2), w = innerWidth || 0;
        var c = opaqueAt(2, y) || opaqueAt(w - 2, y) || THEME_BG[theme];
        /* Desktop: the stage is a centred column and the margins beside it keep their original look. */
        var st = document.getElementById('lgttStage'), full = !st || st.getBoundingClientRect().width >= w - 1;
        var key = c + (full ? '|full' : '|column');
        if (key === applied && (root.style.getPropertyValue('background-color') || '')) return;
        applied = key;
        root.style.setProperty('background-color', c, 'important');
        document.body.style.setProperty('background-color', c, 'important');
        if (full) lg.style.setProperty('background-color', c, 'important'); else lg.style.removeProperty('background-color');
        root.setAttribute('data-bmn-canvas', c);
      } catch (_) {}
    };
    var cq = 0;
    var canvasSoon = function () { if (cq) return; cq = requestAnimationFrame(function () { cq = 0; syncCanvas(); setTimeout(syncCanvas, 380); }); };
    var start = function () {
      probe = document.createElement('div'); probe.setAttribute('aria-hidden', 'true');
      probe.style.cssText = 'position:fixed;left:0;top:0;width:0;height:0;visibility:hidden;pointer-events:none;padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px)';
      document.body.appendChild(probe); last = sizes();
      if ('ResizeObserver' in window) new ResizeObserver(check).observe(probe, { box: 'border-box' });
      ['orientationchange', 'pageshow', 'focus', 'resize'].forEach(function (t) { window.addEventListener(t, function () { setTimeout(check, 120); if (t !== 'resize') setTimeout(nudge, 400); }); });
      document.addEventListener('visibilitychange', function () { if (!document.hidden) { setTimeout(nudge, 150); setTimeout(check, 200); } });
      try { matchMedia('(prefers-color-scheme: light)').addEventListener('change', canvasSoon); } catch (_) {}
      /* view, theme, sheet and layer changes */
      new MutationObserver(canvasSoon).observe(root, { attributes: true, attributeFilter: ['class', 'data-bmn-theme'] });
      var watchApp = function () { var lg = document.getElementById('lgtt'); if (!lg) return false; new MutationObserver(canvasSoon).observe(lg, { attributes: true, subtree: true, attributeFilter: ['class', 'hidden', 'data-view', 'open'] }); new MutationObserver(canvasSoon).observe(document.body, { childList: true }); return true; };
      if (!watchApp()) whenReady(function () { return document.getElementById('lgtt'); }, watchApp);
      [300, 1200, 3000].forEach(function (t) { setTimeout(function () { measureGap(); nudge(); canvasSoon(); }, t); });
      /* Backstop: ResizeObserver does not report every safe-area change, so re-check once a second while visible (one style read). */
      setInterval(function () { if (!document.hidden) check(); }, 1000);
    };
    if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
  }

  window.BMNFront = { on: on, esc: esc, num: num, sb: sb, uid: uid, toast: toast, haptic: haptic, isOwner: isOwner, whenReady: whenReady, mediaUrl: mediaUrl, canvas: function () { return root.getAttribute('data-bmn-canvas') || ''; }, version: '1.1.0' };
})();
