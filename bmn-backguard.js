/* BMN back guard: the iPhone edge swipe (and the Android back gesture / browser Back button) steps back INSIDE the app instead of leaving or reloading it.
 *
 * Why: opening a chat, the Board, Reads, a story or a sheet adds no browser-history entry of its own, so a swipe back went to the previous
 * history entry = the whole website loaded again. Here one extra "guard" entry always sits on top of the app's own entry. A swipe back pops
 * only that guard: this file then closes ONE level (chat -> chat list -> inbox, Reads page -> Reads, a story, a sheet, a tab -> Home feed)
 * and puts the guard back. At the very top of the app, in Community, the swipe does nothing (the page is not left or reloaded).
 *
 * Nothing here draws anything. It only routes Back to the "one level back" code each layer already has:
 *   window.bmnBackStep (camera, uploader, Create, AI Companion, Board, Messages), __bmnReadsStepBack, __bmnStoriesStepBack, LGTT.back().
 * Entries owned by other layers ({bmnStudio}, {bmnCam}, {bmnCV}, {lgtt}) are left alone. */
(function () {
  'use strict';
  var W = window, D = document;
  if (W.BMNBack) return;
  var OWN = ['bmnStudio', 'bmnCam', 'bmnCV', 'lgtt'];
  var armed = false, swallow = 0, last = 0;

  function isGuard(s) { return !!(s && s.bmnGuard); }
  function isLayer(s) { if (!s || typeof s !== 'object') return false; for (var i = 0; i < OWN.length; i++) if (s[OWN[i]]) return true; return false; }
  function standalone() { try { return !!(W.matchMedia && (W.matchMedia('(display-mode: standalone)').matches || W.matchMedia('(display-mode: fullscreen)').matches)) || W.navigator.standalone === true; } catch (_) { return false; } }
  function inCommunity() { var h = D.documentElement; return !!(h && h.classList.contains('bmn-community-app')) || standalone(); }

  /* put the guard on top (only when the top entry is neither the guard nor another layer's entry) */
  function arm() {
    try {
      var s = W.history.state;
      if (isGuard(s) || isLayer(s)) { armed = true; return; }
      W.history.pushState({ bmnGuard: 1 }, '', W.location.href);
      armed = true;
    } catch (_) {}
  }

  /* one level back: first thing that closes wins. true when something closed */
  function step() {
    var fns = [
      function () { return typeof W.__bmnNewYearStepBack === 'function' && W.__bmnNewYearStepBack(); },
      function () { return typeof W.bmnBackStep === 'function' && W.bmnBackStep(); },
      function () { return typeof W.__bmnReadsStepBack === 'function' && W.__bmnReadsStepBack(); },
      function () { return typeof W.__bmnStoriesStepBack === 'function' && W.__bmnStoriesStepBack(); },
      function () { return !!(W.LGTT && typeof W.LGTT.back === 'function' && W.LGTT.back()); }
    ];
    for (var i = 0; i < fns.length; i++) { try { if (fns[i]()) return true; } catch (_) {} }
    return false;
  }

  function onPop(e) {
    if (swallow) { swallow--; return; }
    var s = e.state;
    if (isGuard(s) || isLayer(s)) return;        /* the guard itself, or an entry another layer owns */
    if (!armed) return;
    /* the swipe popped our guard and landed on the app's own entry */
    e.stopImmediatePropagation();
    armed = false; last = Date.now();
    var did = step();
    if (did || inCommunity()) { arm(); return; }  /* stay in the app; the guard is back for the next swipe */
    /* nothing to close and this is the plain website page: let the browser leave normally */
  }
  W.addEventListener('popstate', onPop, true);

  /* the app rewrites the top entry when it changes tab/hash (#home, #inbox ...): keep the guard flag on it so it is still our guard */
  try {
    var rs = W.history.replaceState;
    W.history.replaceState = function (st, t, u) {
      try { if (isGuard(W.history.state) && !isGuard(st) && !isLayer(st)) st = Object.assign({}, (st && typeof st === 'object') ? st : {}, { bmnGuard: 1 }); } catch (_) {}
      return rs.call(this, st, t, u);
    };
  } catch (_) {}

  /* a guard pushed without a touch can be skipped by some browsers: make sure it is on top after the first touch too */
  function touch() { if (Date.now() - last < 250) return; try { var s = W.history.state; if (!isGuard(s) && !isLayer(s)) arm(); } catch (_) {} }
  D.addEventListener('pointerdown', touch, { capture: true, passive: true });
  D.addEventListener('touchstart', touch, { capture: true, passive: true });

  function boot() { setTimeout(arm, 600); }
  if (D.readyState === 'complete') boot(); else W.addEventListener('load', boot);
  /* coming back from the background / bfcache: the entry may be gone */
  W.addEventListener('pageshow', function (e) { if (e && e.persisted) setTimeout(arm, 200); });

  /* true when this popstate is ours to handle (a swipe that popped the guard): the older handlers in index.html step aside so one swipe closes exactly one level */
  function claim(e) { var s = e && e.state; return !swallow && armed && !isGuard(s) && !isLayer(s); }
  W.BMNBack = { arm: arm, claim: claim, step: step, _state: function () { return { armed: armed, state: W.history.state, length: W.history.length }; } };
})();
