/* bmn-feed-fit.js - every feed video keeps its own shape.
 * 9:16 (and anything about as tall) fills the screen; a 1:1, 4:5, 3:4 or 16:9 video is shown in that shape, centred, with the dark page behind it
 * (object-fit: contain) instead of being stretched / cropped to full screen. Works on the <video> itself, so it needs no change to the feed code. */
(function () {
  'use strict';
  if (window.__bmnFeedFit) return; window.__bmnFeedFit = true;
  var D = document, TALL = 0.62;            /* width / height at or below this = "tall" video, fills the screen */
  var st = D.createElement('style');
  st.textContent = 'html:not(.bmn-fit-off) #lgtt video.lgtt-vid.bmn-fit,html:not(.bmn-fit-off) #lgttFeed video.lgtt-vid.bmn-fit{object-fit:contain!important;background-color:#06080f!important}';
  (D.head || D.documentElement).appendChild(st);
  function apply(v) {
    try {
      if (!v || !v.classList || !v.classList.contains('lgtt-vid')) return;
      var w = v.videoWidth, h = v.videoHeight; if (!w || !h) return;
      var wide = (w / h) > TALL;
      v.classList.toggle('bmn-fit', wide);
      v.setAttribute('data-ar', (w / h).toFixed(3));
    } catch (_) { }
  }
  ['loadedmetadata', 'loadeddata', 'resize', 'playing', 'canplay'].forEach(function (ev) {
    D.addEventListener(ev, function (e) { apply(e.target); }, true);
  });
  /* videos that already have metadata when this script runs */
  function sweep() { var vs = D.querySelectorAll('video.lgtt-vid'), i; for (i = 0; i < vs.length; i++) apply(vs[i]); }
  if (D.readyState !== 'loading') sweep(); else D.addEventListener('DOMContentLoaded', sweep);
  window.BMNFeedFit = { apply: apply, sweep: sweep, tall: TALL };
})();
