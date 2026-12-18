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
     2) Bottom of the screen on the installed iPhone app. ROOT CAUSE: iOS lays out a home-screen app with the black-translucent
        status bar one status bar SHORT (innerHeight 797 on an 844pt screen) while the document is no taller than that viewport,
        and index.html pins html and body to height:100% (overflow hidden), so the document never is. Every BMN layer (app shell,
        stage, feed, Profile, Messages, Spotlight) ends at that short edge and the last 47pt of the screen shows no page at all.
        Fix (iOS home-screen app only): the document itself is made as tall as the physical screen (min-height on html and body),
        which is what makes WebKit give the app the full screen. If a device still reports the short viewport, the app shell and
        stage are extended to the physical bottom as well (window.__bmnExtra, used by bmn-fullscreen-js), while the dock stays at
        the same physical position inside the reported viewport (--bf-ios-gap / --bf-ios-lift), so it can never be cut off.
        The canvas colour sync below stays as a fallback only (it used to be hard-coded #000 in both themes).
     3) Nothing is drawn over the home indicator; no extra bar is added. */
  if (on) {
    var probe = null, last = '';
    var sizes = function () { if (!probe) return ''; var s = getComputedStyle(probe); return s.paddingTop + '|' + s.paddingBottom; };
    var nudge = function () { try { window.dispatchEvent(new Event('resize')); } catch (_) {} };
    var check = function () { var v = sizes(); if (v && v !== last) { last = v; nudge(); } measureGap(); canvasSoon(); };
    var isStandalone = function () { try { return navigator.standalone === true || matchMedia('(display-mode: standalone)').matches; } catch (_) { return false; } };
    var lab = function () { try { var l = JSON.parse(localStorage.getItem('bmn-lab') || '{}') || {}; return !!(l.ext47 || l.ext34 || l.lvh); } catch (_) { return false; } };
    var VP = { full: 0, gap: 0, stretched: false };
    var reloaded = function () { try { var n = performance.getEntriesByType('navigation')[0]; return !!(n && n.type === 'reload'); } catch (_) { return false; } };
    /* Ask WebKit to measure the screen again (once per page load) by re-applying the viewport meta. */
    var refitted = false;
    var refit = function () {
      if (refitted) return; refitted = true;
      setTimeout(function () {
        var m = document.querySelector('meta[name="viewport"]'); if (!m || !(window.__bmnFrontGap > 0)) return;
        var a = document.activeElement; if (a && /^(INPUT|TEXTAREA)$/.test(a.tagName)) return;
        var full = m.getAttribute('content') || '';
        m.setAttribute('content', full.replace(/,?\s*viewport-fit=cover/, ''));
        requestAnimationFrame(function () { m.setAttribute('content', full); setTimeout(function () { nudge(); measureGap(); }, 120); });
      }, 900);
    };
    var measureGap = function () {
      try {
        var gap = 0, full = 0, ios = root.classList.contains('bmn-ios') && isStandalone() && root.classList.contains('bmn-community-app');
        var vv = window.visualViewport, h = Math.max(innerHeight || 0, vv ? vv.height : 0);
        var kb = !!(vv && vv.height < innerHeight - 80); /* keyboard open: leave everything as it is */
        if (ios && !kb) {
          var portrait = innerHeight >= innerWidth;
          full = portrait ? Math.max(screen.height, screen.width) : Math.min(screen.height, screen.width);
          if (!(full >= h && full - h <= 120)) full = 0; /* screen values that make no sense for this window: do nothing */
        }
        /* a) the document reaches the bottom of the screen */
        var b = document.body;
        if (full) { if (VP.full !== full) { root.style.setProperty('min-height', full + 'px', 'important'); if (b) b.style.setProperty('min-height', full + 'px', 'important'); } }
        else if (VP.full && !kb) { root.style.removeProperty('min-height'); if (b) b.style.removeProperty('min-height'); }
        if (!kb) VP.full = full;
        if (VP.full) { var g = Math.round(VP.full - h); if (g > 2 && g <= 120) gap = g; }
        /* b) still short: extend the shell to the physical bottom, keep the dock where it is */
        /* only when iOS reports the home-indicator inset, so bars that pad themselves with it stay clear of the indicator */
        var sb = probe ? parseFloat(getComputedStyle(probe).paddingBottom) || 0 : 0;
        /* After a reload iOS can report the short viewport AND a zero inset for a while, which left the strip at the bottom.
           Remember the last real inset and use it only in that case (reload + short viewport). */
        try {
          if (sb > 0) sessionStorage.setItem('bmn-sab', String(sb));
          else if (gap > 0 && reloaded()) sb = parseFloat(sessionStorage.getItem('bmn-sab')) || 0;
        } catch (_) {}
        if (gap > 0) refit();
        var stretch = gap > 0 && sb > 0 && !lab() && root.getBoundingClientRect().height >= h + gap - 1;
        var lift = stretch ? gap : 0;
        if (window.__bmnFrontGap !== gap || VP.stretched !== stretch) {
          window.__bmnFrontGap = gap; VP.gap = gap; VP.stretched = stretch;
          root.style.setProperty('--bf-ios-gap', gap + 'px'); root.style.setProperty('--bf-ios-lift', lift + 'px');
          root.classList.toggle('bf-vp-extended', stretch);
          if (stretch) { window.__bmnExtraByFront = true; window.__bmnExtra = gap; }
          else if (window.__bmnExtraByFront) { window.__bmnExtraByFront = false; window.__bmnExtra = 0; }
          if (window.__bmnFSApply) window.__bmnFSApply();
          nudge();
        } else if (stretch && window.__bmnExtra !== gap && !lab()) { window.__bmnExtra = gap; if (window.__bmnFSApply) window.__bmnFSApply(); }
        /* the taller document must never scroll the app (only the keyboard may move it) */
        if (VP.full && !kb && (window.scrollY || root.scrollTop)) { try { window.scrollTo(0, 0); } catch (_) {} }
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
      window.addEventListener('scroll', function () { if (VP.full && (window.scrollY || root.scrollTop)) setTimeout(measureGap, 60); }, { passive: true });
      if (window.visualViewport) window.visualViewport.addEventListener('resize', function () { setTimeout(measureGap, 30); });
      ['orientationchange', 'pageshow', 'focus', 'resize'].forEach(function (t) { window.addEventListener(t, function () { measureGap(); setTimeout(check, 120); if (t !== 'resize') setTimeout(nudge, 400); }); });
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

  window.BMNFront = { on: on, esc: esc, num: num, sb: sb, uid: uid, toast: toast, haptic: haptic, isOwner: isOwner, whenReady: whenReady, mediaUrl: mediaUrl, canvas: function () { return root.getAttribute('data-bmn-canvas') || ''; }, viewport: function () { if (!VP) return null; return { inner: innerHeight, screen: VP.full, gap: VP.gap, extended: VP.stretched, doc: Math.round(root.getBoundingClientRect().height) }; }, version: '1.2.0' };
})();
