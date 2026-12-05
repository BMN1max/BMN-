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
     2) Home-screen app on iPhone: the app must fill the whole physical screen. If iOS reports a viewport shorter than the screen
        (a known standalone quirk), the difference is handed to the existing full-screen sizing (window.__bmnExtra). */
  if (on) {
    var probe = null, last = '';
    var sizes = function () { if (!probe) return ''; var s = getComputedStyle(probe); return s.paddingTop + '|' + s.paddingBottom; };
    var nudge = function () { try { window.dispatchEvent(new Event('resize')); } catch (_) {} };
    var check = function () { var v = sizes(); if (v && v !== last) { last = v; nudge(); } fitStandalone(); };
    var fitStandalone = function () {
      try {
        var ios = root.classList.contains('bmn-ios'), standalone = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
        if (!ios || !standalone || !root.classList.contains('bmn-community-app')) return;
        var portrait = innerHeight >= innerWidth, full = portrait ? Math.max(screen.height, screen.width) : Math.min(screen.height, screen.width);
        var vv = window.visualViewport, h = Math.max(innerHeight || 0, vv ? vv.height : 0);
        var gap = Math.round(full - h), extra = gap > 2 && gap < 120 && !(vv && vv.height < innerHeight - 80) ? gap : 0; /* never while the keyboard is open */
        if ((window.__bmnExtra || 0) !== extra) { window.__bmnExtra = extra; if (window.__bmnFSApply) window.__bmnFSApply(); }
      } catch (_) {}
    };
    var start = function () {
      probe = document.createElement('div'); probe.setAttribute('aria-hidden', 'true');
      probe.style.cssText = 'position:fixed;left:0;top:0;width:0;height:0;visibility:hidden;pointer-events:none;padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px)';
      document.body.appendChild(probe); last = sizes();
      if ('ResizeObserver' in window) new ResizeObserver(check).observe(probe, { box: 'border-box' });
      ['orientationchange', 'pageshow', 'focus'].forEach(function (t) { window.addEventListener(t, function () { setTimeout(check, 120); setTimeout(nudge, 400); }); });
      document.addEventListener('visibilitychange', function () { if (!document.hidden) setTimeout(nudge, 150); });
      [300, 1200, 3000].forEach(function (t) { setTimeout(function () { fitStandalone(); nudge(); }, t); });
      /* Backstop: ResizeObserver does not report every safe-area change, so re-check once a second while visible (one style read). */
      setInterval(function () { if (!document.hidden) check(); }, 1000);
    };
    if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
  }

  window.BMNFront = { on: on, esc: esc, num: num, sb: sb, uid: uid, toast: toast, haptic: haptic, isOwner: isOwner, whenReady: whenReady, mediaUrl: mediaUrl, version: '1.0.0' };
})();
