/* bmn-media-guard.js: the site behaves like a social-media feed, not a music player.
 *  1. Only ONE video plays at a time, everywhere (Reels, profile grids, Discover, Board, Messages, previews). The video that starts last wins.
 *  2. A video that scrolls out of view or hides (tab hidden, app backgrounded) is paused.
 *  3. Videos are marked "not a remote / not a media-player item": no AirPlay / Cast / picture-in-picture prompts, no transport buttons,
 *     and the Media Session (lock screen, Control Center, Dynamic Island, Android media notification) is cleared on every play:
 *     no title, no artwork, no play / pause / seek / track buttons, playbackState "none".
 *  HONEST LIMIT: a browser decides on its own whether a page with audible video gets an entry in the system "Now Playing" area; a web page
 *  cannot switch that off completely. This removes everything a page can control (metadata, buttons, remote playback) and stops playback the
 *  moment the page is hidden, so the entry does not linger. Only a real iPhone / Android phone can show the final lock-screen result.
 *  The camera preview and the Creator Studio use their own pipelines (several decoders at once) and are left alone. */
(function () {
  'use strict';
  var W = window, D = document;
  if (W.BMNMedia) return;
  var stats = { paused: 0, scrubs: 0, locked: 0, offscreen: 0, hidden: 0 };
  var OWN = '#bmnStudio,#bmnCam,.bmn-cam-prev,#bmnOverlayPreviewV17,#lgttCreate,#bmnCV20';
  var ACTIONS = ['play', 'pause', 'stop', 'seekbackward', 'seekforward', 'seekto', 'previoustrack', 'nexttrack', 'skipad'];

  function own(v) { try { return !v || !!v.srcObject || !v.isConnected || !!(v.closest && v.closest(OWN)); } catch (_) { return true; } }

  /* mark a video as a plain in-page clip */
  function lock(v) {
    if (!v || v.__bmnLocked) return; v.__bmnLocked = true; stats.locked++;
    try { v.disableRemotePlayback = true; } catch (_) { }
    try { v.disablePictureInPicture = true; } catch (_) { }
    try { v.setAttribute('x-webkit-airplay', 'deny'); v.setAttribute('disableremoteplayback', ''); v.setAttribute('disablepictureinpicture', ''); v.setAttribute('controlslist', 'nodownload noremoteplayback nofullscreen'); v.setAttribute('playsinline', ''); v.setAttribute('webkit-playsinline', ''); } catch (_) { }
  }

  /* wipe whatever the browser built the system media card from */
  function scrub() {
    var ms = null; try { ms = navigator.mediaSession; } catch (_) { }
    if (!ms) return;
    try { ms.metadata = null; } catch (_) { }
    for (var i = 0; i < ACTIONS.length; i++) { try { ms.setActionHandler(ACTIONS[i], null); } catch (_) { } }
    try { ms.playbackState = 'none'; } catch (_) { }
    stats.scrubs++;
  }

  function playing() { var out = []; D.querySelectorAll('video').forEach(function (v) { if (!v.paused && !v.ended && !own(v)) out.push(v); }); return out; }
  function pauseAll(except) { var n = 0; playing().forEach(function (v) { if (v !== except) { try { v.pause(); n++; stats.paused++; } catch (_) { } } }); return n; }

  /* out-of-view videos stop (grids, board, discover tiles); watched only while playing */
  var io = ('IntersectionObserver' in W) ? new IntersectionObserver(function (es) {
    es.forEach(function (e) { var v = e.target; if (!v.paused && e.intersectionRatio < .12) { try { v.pause(); stats.offscreen++; } catch (_) { } } });
  }, { threshold: [0, .12, .5] }) : null;
  function watch(v) { if (io && !v.__bmnWatch) { v.__bmnWatch = 1; try { io.observe(v); } catch (_) { } } }

  D.addEventListener('play', function (e) {
    var v = e.target; if (!v || v.tagName !== 'VIDEO') return;
    if (own(v)) { scrub(); return; }
    lock(v); scrub();
    pauseAll(v);          // the one that just started wins; every other video stops
    watch(v);
  }, true);
  D.addEventListener('playing', function (e) { var v = e.target; if (v && v.tagName === 'VIDEO' && !own(v)) scrub(); }, true);   // browsers rebuild the card on the first frame: clear it again

  /* mark every video as soon as it exists, so nothing is offered before it plays */
  function mark(root) { try { (root || D).querySelectorAll('video').forEach(function (v) { if (!own(v)) lock(v); }); } catch (_) { } }
  var raf = 0;
  if (W.MutationObserver) new MutationObserver(function () { if (raf) return; raf = requestAnimationFrame(function () { raf = 0; mark(); }); }).observe(D.documentElement, { childList: true, subtree: true });
  mark();

  /* leaving the page / locking the phone / switching app: stop at once */
  function away() { var n = pauseAll(null); if (n) stats.hidden += n; scrub(); }
  D.addEventListener('visibilitychange', function () { if (D.hidden) away(); });
  W.addEventListener('pagehide', away);

  /* Media Session is also rebuilt when the title changes: keep it empty (cheap, only while a video is actually playing) */
  var t = setInterval(function () { if (D.hidden) return; if (playing().length) scrub(); }, 4000);
  W.addEventListener('pagehide', function () { clearInterval(t); });

  W.BMNMedia = { stats: stats, playing: playing, pauseAll: pauseAll, scrub: scrub, lock: lock };
})();
