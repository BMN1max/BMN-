/* BMN top blur (iPhone / iPad glass tier only): content that slides up under the top edge of a page melts into a soft progressive blur,
 * like the iOS status bar zone. One fixed, touch-through strip; it shows on every page (Profile, Friends, Spotlight, Messages and chats,
 * Board, Reads, Settings...) and hides on the full-screen video feed, the camera/studio and the story viewer, where the picture must stay sharp.
 * Android keeps the flat lightweight look (no backdrop blur). Pure presentation: no data, no routes. */
(function () {
  'use strict';
  var W = window, D = document;
  if (W.BMNTopBlur) return;
  var el = null, on = false, timer = 0;

  var CSS = '#bmnTopBlur{position:fixed;left:0;right:0;top:0;height:calc(env(safe-area-inset-top,0px) + 16px);z-index:2147483300;pointer-events:none;display:none;contain:strict}'
    + '#bmnTopBlur.on{display:block}'
    + '#bmnTopBlur i{position:absolute;left:0;right:0;top:0;display:block}'
    /* three layers, strongest at the very top, each fading out sooner: reads as ONE smooth progressive blur, not a hard band */
    + '#bmnTopBlur i:nth-child(1){height:100%;-webkit-backdrop-filter:blur(2px);backdrop-filter:blur(2px);-webkit-mask-image:linear-gradient(to bottom,#000 0,rgba(0,0,0,.55) 60%,transparent 100%);mask-image:linear-gradient(to bottom,#000 0,rgba(0,0,0,.55) 60%,transparent 100%)}'
    + '#bmnTopBlur i:nth-child(2){height:72%;-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px);-webkit-mask-image:linear-gradient(to bottom,#000 0,rgba(0,0,0,.6) 55%,transparent 100%);mask-image:linear-gradient(to bottom,#000 0,rgba(0,0,0,.6) 55%,transparent 100%)}'
    + '#bmnTopBlur i:nth-child(3){height:calc(env(safe-area-inset-top,0px) + 2px);-webkit-backdrop-filter:blur(14px);backdrop-filter:blur(14px);-webkit-mask-image:linear-gradient(to bottom,#000 0,#000 55%,transparent 100%);mask-image:linear-gradient(to bottom,#000 0,#000 55%,transparent 100%)}'
    + 'html[data-bmn-theme="light"] #bmnTopBlur::after,#bmnTopBlur::after{content:"";position:absolute;inset:0;background:linear-gradient(to bottom,rgba(8,9,12,.34),transparent);opacity:.9}'
    + 'html[data-bmn-theme="light"] #bmnTopBlur::after{background:linear-gradient(to bottom,rgba(255,255,255,.4),transparent)}';

  function tier() { var h = D.documentElement; return h.getAttribute('data-bmn-glass-tier') === 'ios'; }
  function shown(e) { if (!e) return false; var c = W.getComputedStyle(e); if (c.display === 'none' || c.visibility === 'hidden') return false; var r = e.getBoundingClientRect(); return r.width > 40 && r.height > 40 && r.right > 0 && r.left < W.innerWidth; }
  function wanted() {
    if (!tier()) return false;
    var b = D.body;
    /* media must stay sharp */
    var sv = D.getElementById('bmsView'); if (sv && shown(sv)) return false;
    if (D.querySelector('.bmn-cam-open, body.bmn-studio-open, #bmnCam.on, #bmnCV20.on')) return false;
    if (b.classList.contains('bmn-real-inbox-open')) return true;
    var bd = D.getElementById('bmnBoard'); if (bd && shown(bd)) return true;
    var rd = D.getElementById('rdView'); if (rd && rd.classList.contains('on')) return true;
    var st = D.getElementById('lgttStage'); if (st && st.dataset.view && st.dataset.view !== 'feed') return true;
    var sb = D.getElementById('lgttSetBody'); if (sb && shown(sb)) return true;
    return false;
  }
  function ensure() {
    if (el) return el;
    var s = D.createElement('style'); s.id = 'bmnTopBlurCss'; s.textContent = CSS; D.head.appendChild(s);
    el = D.createElement('div'); el.id = 'bmnTopBlur'; el.setAttribute('aria-hidden', 'true'); el.innerHTML = '<i></i><i></i><i></i>';
    (D.getElementById('lgtt') || D.body).appendChild(el); return el;   /* inside #lgtt: in Community the site hides every other body-level element */
  }
  function tick() {
    var w = false; try { w = wanted(); } catch (_) {}
    if (w === on && el) return;
    if (w) ensure();
    if (!el) return;
    on = w; el.classList.toggle('on', w);
  }
  function kick() { clearTimeout(timer); timer = setTimeout(tick, 60); }
  function boot() {
    tick();
    try { new MutationObserver(kick).observe(D.body, { attributes: true, attributeFilter: ['class'], childList: true, subtree: false }); } catch (_) {}
    try { var st = D.getElementById('lgttStage'); if (st) new MutationObserver(kick).observe(st, { attributes: true, attributeFilter: ['data-view', 'class'] }); } catch (_) {}
    W.addEventListener('popstate', kick); W.addEventListener('resize', kick);
    ['click', 'touchend', 'transitionend', 'animationend'].forEach(function (t) { D.addEventListener(t, kick, { capture: true, passive: true }); });
    setInterval(tick, 700);   /* sheets/overlays that toggle only their own classes */
  }
  if (D.readyState === 'loading') D.addEventListener('DOMContentLoaded', boot); else boot();
  W.BMNTopBlur = { tick: tick, wanted: wanted };
})();
