/* bmn-media-guard.js: the site behaves like a social-media feed, not a music player.
 *  1. Only ONE video plays at a time, everywhere (Reels, profile grids, Discover, Board, Messages, previews). The video that starts last wins.
 *  2. A video that scrolls out of view or hides (tab hidden, app backgrounded) is paused.
 *  3. Videos are marked "not a remote / not a media-player item": no AirPlay / Cast / picture-in-picture prompts, no transport buttons,
 *     and the Media Session (lock screen, Control Center, Dynamic Island, Android media notification) is cleared on every play:
 *     no title, no artwork, no play / pause / seek / track buttons, playbackState "none".
 *  4. iPhone (Safari 16.4+): the page's audio session is declared "ambient", the class iOS uses for in-app sounds rather than for a music
 *     or video player. That is what keeps videos out of the Lock Screen, Control Center and Dynamic Island. TRADE-OFF: ambient audio
 *     follows the Ring/Silent switch and mixes with music from other apps. "Play sound in Silent Mode" (Settings) switches back to
 *     iOS's automatic session, which plays through the switch but lets iOS show the player again. While the camera or microphone is in
 *     use the session is "play-and-record", then it returns to the chosen one.
 *  Other browsers have no audio session API: there, metadata and buttons are removed and playback stops when the page is hidden.
 *  Only a real iPhone / Android phone can show the final lock-screen result.
 *  The camera preview and the Creator Studio use their own pipelines (several decoders at once) and are left alone. */
(function () {
  'use strict';
  var W = window, D = document;
  if (W.BMNMedia) return;
  var stats = { paused: 0, scrubs: 0, locked: 0, offscreen: 0, hidden: 0 };
  var OWN = '#bmnStudio,#bmnCam,.bmn-cam-prev,#bmnOverlayPreviewV17,#lgttCreate,#bmnCV20';
  var ACTIONS = ['play', 'pause', 'stop', 'seekbackward', 'seekforward', 'seekto', 'previoustrack', 'nexttrack', 'skipad'];

  function own(v) { try { return !v || !!v.srcObject || !v.isConnected || !!(v.closest && v.closest(OWN)); } catch (_) { return true; } }

  /* ---- iPhone audio session ------------------------------------------------------------------------------------------------ */
  var SOUND_KEY = 'bmn-sound-silent';
  var live = [];   // camera / microphone tracks still running
  function silentSound() { try { return localStorage.getItem(SOUND_KEY) === '1'; } catch (_) { return false; } }
  function session() {
    var a = null; try { a = navigator.audioSession; } catch (_) { }
    if (!a) return '';
    live = live.filter(function (t) { return t.readyState !== 'ended'; });
    var want = live.length ? 'play-and-record' : (silentSound() ? 'auto' : 'ambient');
    try { if (a.type !== want) a.type = want; } catch (_) { }
    return want;
  }
  function setSilentSound(on) { try { localStorage.setItem(SOUND_KEY, on ? '1' : '0'); } catch (_) { } return session(); }
  (function () {
    var md = null; try { md = navigator.mediaDevices; } catch (_) { }
    if (!md || !md.getUserMedia || md.__bmnSession) return;
    var real = md.getUserMedia.bind(md);
    var pause = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
    var setType = function (t) { var a = null; try { a = navigator.audioSession; } catch (_) { } if (a) { try { a.type = t; } catch (_) { } } return !!a; };
    var wrap = function (stream) {
      stream.getTracks().forEach(function (t) {
        live.push(t);
        var stop = t.stop.bind(t);
        t.stop = function () { stop(); session(); };                  // stop() fires no event, so watch it here
        t.addEventListener('ended', function () { session(); });
      });
      return stream;
    };
    /* An ambient iPhone audio session cannot open the microphone. Switching it is not instant, so asking for the microphone straight
       away could fail with a "not found" style error even though the phone has a microphone (this showed up as "No microphone found").
       Switch, give iOS a moment, ask; if it still fails for any reason other than the person saying no, hand the session back to iOS
       ('auto'), wait a little longer and ask again, then once more with the plainest audio request. The real error is passed on. */
    md.getUserMedia = async function (c) {
      var wantsAudio = !!(c && c.audio), hasSession = setType('play-and-record'), err = null, i, plans;
      if (hasSession && wantsAudio) await pause(140);
      plans = [{ c: c, type: 'play-and-record', wait: 0 }];
      if (wantsAudio && hasSession) {
        plans.push({ c: c, type: 'auto', wait: 320 });
        plans.push({ c: Object.assign({}, c, { audio: true }), type: 'auto', wait: 480 });
      }
      for (i = 0; i < plans.length; i++) {
        try {
          if (i) { setType(plans[i].type); await pause(plans[i].wait); }
          return wrap(await real(plans[i].c));
        } catch (e) {
          err = e;
          var n = e && e.name;
          if (n === 'NotAllowedError' || n === 'SecurityError' || n === 'TypeError') break;      // a real "no": do not ask again
        }
      }
      session();
      throw err;
    };
    md.__bmnSession = true;
  })();
  session();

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

  /* mark every video as soon as it starts loading, so nothing is offered before it plays.
     (Media events do not bubble but do pass the capture phase, so this needs no watching of page changes.) */
  function mark() { try { D.querySelectorAll('video').forEach(function (v) { if (!own(v)) lock(v); }); } catch (_) { } }
  D.addEventListener('loadstart', function (e) { var v = e.target; if (v && v.tagName === 'VIDEO' && !own(v)) lock(v); }, true);
  mark();
  /* feed slides are built without a src, so no loadstart yet: watch ONLY the feed track (a few nodes, debounced), never the whole document */
  (function watchTrack() {
    var n = 0, mt = 0;
    function arm() {
      var tr = D.getElementById('lgttTrack');
      if (!tr) { if (++n < 40) setTimeout(arm, 500); return; }
      try { new MutationObserver(function () { if (mt) return; mt = setTimeout(function () { mt = 0; mark(); }, 200); }).observe(tr, { childList: true, subtree: true }); } catch (_) { }
      mark();
    }
    arm();
  })();

  /* leaving the page / locking the phone / switching app: stop at once */
  function away() { var n = pauseAll(null); if (n) stats.hidden += n; scrub(); }
  D.addEventListener('visibilitychange', function () { if (D.hidden) away(); });
  W.addEventListener('pagehide', away);

  /* Media Session is also rebuilt when the title changes: keep it empty (cheap, only while a video is actually playing) */
  var t = setInterval(function () { if (D.hidden) return; if (playing().length) scrub(); }, 4000);
  W.addEventListener('pagehide', function () { clearInterval(t); });

  W.BMNMedia = { stats: stats, playing: playing, pauseAll: pauseAll, scrub: scrub, lock: lock, session: session, silentSound: silentSound, setSilentSound: setSilentSound };
})();
