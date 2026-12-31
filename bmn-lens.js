/* BMN Lens (bmn-lens.js): the Board's floating dock now behaves like the community dock.
 *
 * - A normal tap slides the glass lens to the tapped section with the existing spring.
 * - Press and HOLD (about 0.17 s without moving): the lens swells beyond the bar. Slide your finger and the lens follows it;
 *   the icon and label under the lens are magnified (a lens bending what is beneath it). Release on a section to go there.
 * - A quick swipe or a scroll that starts on the dock does nothing special.
 * It only adds classes and two CSS variables (--dx, --k on the nav) and clicks the section you release on, so the Board's own
 * navigation code is untouched. The community dock and the top Following/For You tabs are drawn by the glass engine, which already
 * does this (hold, grow, follow, mirror zoom): they are not touched here.
 * Magnification is a DOM effect (works everywhere); it is not real bending of the page behind the dock (WebKit cannot do that).
 * Reversible: delete the <script> tag.  Kill switch: ?lens=off (remembered; ?lens=on re-enables).
 */
(function () {
  'use strict';
  if (window.BMNLens) return;
  var D = document, KEY = 'bmn-lens';
  function ls(k, v) { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (_) {} return null; }
  var q = /[?&]lens=(on|off)(&|$)/.exec(location.search); if (q) ls(KEY, q[1]);
  if (ls(KEY) === 'off') { window.BMNLens = { off: true }; return; }

  var HOLD_MS = 170, MOVE_PX = 8, SEL = '#bmnBoard .bd-nav, #bmnBoard .bd-tabs', ITEM = '[data-nav],[data-mode]', K_HELD = 1.34;
  var spring = 'cubic-bezier(.34,1.56,.64,1)';
  var css = D.createElement('style');
  css.textContent =
    'html body #bmnBoard .bd-nav{touch-action:none}' +
    'html body #bmnBoard .bd-nav .bd-lens{transform:translateX(calc(var(--i,0) * 100% + var(--dx,0px))) scale(var(--lx,1),var(--ly,1));transition:transform .55s ' + spring + ',opacity .25s,box-shadow .3s,background .3s}' +
    'html body #bmnBoard .bd-nav.is-held{--lx:1.14;--ly:1.2}' +
    'html body #bmnBoard .bd-nav.is-held .bd-lens{box-shadow:inset 0 1px 0 rgba(255,255,255,.75),inset 0 -8px 18px rgba(120,160,255,.28),0 14px 30px -8px rgba(90,160,255,.8);background:linear-gradient(150deg,rgba(150,210,255,.5),rgba(200,160,255,.4))}' +
    'html body #bmnBoard .bd-nav.is-drag .bd-lens{transition:transform .06s linear,opacity .25s,box-shadow .3s,background .3s}' +
    'html body #bmnBoard .bd-nav button svg,html body #bmnBoard .bd-nav button span{transform-origin:50% 60%;scale:var(--bk,1);transition:scale .35s ' + spring + ',transform .45s ' + spring + ',color .3s}' +
    'html body #bmnBoard .bd-nav.is-drag button svg,html body #bmnBoard .bd-nav.is-drag button span{transition:scale .08s linear,transform .45s ' + spring + ',color .3s}' +
    'html body #bmnBoard .bd-tabs{touch-action:none;position:absolute}' +
    'html body #bmnBoard .bd-tabs .bd-lens{position:absolute;top:5px;bottom:5px;left:4px;width:calc((100% - 8px) / 3);border-radius:999px;pointer-events:none;z-index:0;background:rgba(80,120,255,.34);box-shadow:inset 0 0 0 .5px rgba(255,255,255,.5),inset 0 1px 0 rgba(255,255,255,.6),0 3px 10px rgba(30,60,160,.25);transform:translateX(calc(var(--i,0) * 100% + var(--dx,0px))) scale(var(--lx,1),var(--ly,1));transition:transform .55s ' + spring + ',box-shadow .3s,background .3s}' +
    'html body #bmnBoard .bd-tabs button{position:relative;z-index:1}' +
    'html.bmn-glass-on.bmn-glass-on.bmn-glass-on body #bmnBoard .bd-tabs button.on{background:transparent!important;box-shadow:none!important}' +
    'html body #bmnBoard .bd-tabs.is-held{--lx:1.1;--ly:1.28}' +
    'html body #bmnBoard .bd-tabs.is-held .bd-lens{background:rgba(150,190,255,.30);box-shadow:inset 0 0 0 .6px rgba(255,255,255,.85),inset 0 1px 0 rgba(255,255,255,.9),0 12px 26px -8px rgba(60,120,255,.7)}' +
    'html body #bmnBoard .bd-tabs.is-drag .bd-lens{transition:transform .06s linear,box-shadow .3s,background .3s}' +
    'html body #bmnBoard .bd-tabs button span{transform-origin:50% 60%;scale:var(--bk,1);transition:scale .35s ' + spring + '}' +
    '@media (prefers-reduced-motion:reduce){html body #bmnBoard .bd-nav .bd-lens,html body #bmnBoard .bd-nav button svg,html body #bmnBoard .bd-nav button span{transition:none!important}}';
  D.head.appendChild(css);
  /* Look: the Board lens is the same neutral glass as the For You dock and top tabs (clear, white rim, soft highlight), no solid blue pill. Shape and movement are unchanged. */
  var look = D.createElement('style');
  look.textContent =
    /* ONE lens only: the selected button itself must never paint its own blue pill or rim (it appeared instantly under the destination while the lens was still sliding = two pills) */
    'html.bmn-glass-on.bmn-glass-on.bmn-glass-on.bmn-glass-on.bmn-glass-on body #bmnBoard .bd-nav button.on,html.bmn-glass-on.bmn-glass-on.bmn-glass-on.bmn-glass-on.bmn-glass-on body #bmnBoard .bd-tabs button.on,html.bmn-glass-on.bmn-glass-on.bmn-glass-on.bmn-glass-on.bmn-glass-on body #bmnBoard .bd-nav button.on.bmn-ctl,html.bmn-glass-on.bmn-glass-on.bmn-glass-on.bmn-glass-on.bmn-glass-on body #bmnBoard .bd-tabs button.on.bmn-ctl,html html body #bmnBoard .bd-nav button.on,html html body #bmnBoard .bd-tabs button.on{background:transparent!important;background-image:none!important;box-shadow:none!important;border-color:transparent!important;-webkit-backdrop-filter:none!important;backdrop-filter:none!important}' +
    /* no stuck focus ring on touch screens */
    '@media (hover:none){html body #bmnBoard button:focus-visible,html body #bmnBoard a:focus-visible{outline:none!important}}' +
    'html body #bmnBoard .bd-nav .bd-lens,html body #bmnBoard .bd-tabs .bd-lens{background:linear-gradient(180deg,rgba(255,255,255,.2),rgba(255,255,255,.07));box-shadow:inset 0 0 0 .6px rgba(255,255,255,.38),inset 0 1px 0 rgba(255,255,255,.55),inset 0 -10px 18px -8px rgba(255,255,255,.08),0 6px 16px -8px rgba(0,0,0,.65);-webkit-backdrop-filter:none;backdrop-filter:none}' +
    'html.bmn-glass-on.bmn-glass-on.bmn-glass-on.bmn-glass-on body #bmnBoard .bd-nav button.on.bmn-ctl,html.bmn-glass-on.bmn-glass-on.bmn-glass-on.bmn-glass-on body #bmnBoard .bd-tabs button.on.bmn-ctl{background:transparent!important;background-image:none!important;box-shadow:none!important;border-color:transparent!important;-webkit-backdrop-filter:none!important;backdrop-filter:none!important}' +
    'html body #bmnBoard .bd-nav.is-held .bd-lens,html body #bmnBoard .bd-tabs.is-held .bd-lens{background:linear-gradient(180deg,rgba(255,255,255,.34),rgba(255,255,255,.14));box-shadow:inset 0 0 0 .7px rgba(255,255,255,.7),inset 0 1px 0 rgba(255,255,255,.85),inset 0 -12px 22px -8px rgba(255,255,255,.18),0 16px 30px -10px rgba(0,0,0,.7)}' +
    'html body #bmnBoard[data-bd-theme="light"] .bd-nav .bd-lens,html body #bmnBoard[data-bd-theme="light"] .bd-tabs .bd-lens{background:linear-gradient(180deg,rgba(255,255,255,.85),rgba(255,255,255,.45));box-shadow:inset 0 0 0 .6px rgba(255,255,255,.95),inset 0 1px 0 #fff,0 4px 14px -6px rgba(0,0,0,.3),0 0 0 .5px rgba(0,0,0,.08)}' +
    'html body #bmnBoard[data-bd-theme="light"] .bd-nav.is-held .bd-lens,html body #bmnBoard[data-bd-theme="light"] .bd-tabs.is-held .bd-lens{background:linear-gradient(180deg,#fff,rgba(255,255,255,.7));box-shadow:inset 0 0 0 .7px #fff,0 14px 28px -10px rgba(0,0,0,.35),0 0 0 .5px rgba(0,0,0,.1)}';
  D.head.appendChild(look);

  var drag = null, bypass = false, swallowUntil = 0;
  function btns(nav) { return nav.querySelectorAll(ITEM); }
  function idxAt(nav, x) {
    var b = btns(nav), best = 0, bd = 1e9;
    for (var i = 0; i < b.length; i++) { var r = b[i].getBoundingClientRect(), d = Math.abs(x - (r.left + r.width / 2)); if (d < bd) { bd = d; best = i; } }
    return best;
  }
  function haptic() { try { if (window.LGTT && window.LGTT.haptic) window.LGTT.haptic('light'); else if (navigator.vibrate) navigator.vibrate(8); } catch (_) {} }
  function magnify(nav, lensCenterX, on) {
    var b = btns(nav);
    for (var i = 0; i < b.length; i++) {
      var r = b[i].getBoundingClientRect(), d = Math.abs(lensCenterX - (r.left + r.width / 2)) / r.width;   /* 0 = exactly under the lens */
      var f = on ? Math.max(0, 1 - d) : 0;
      b[i].style.setProperty('--bk', String(1 + (K_HELD - 1) * f));
      var s = b[i].querySelectorAll('svg,span'); for (var j = 0; j < s.length; j++) s[j].style.setProperty('--bk', String(1 + (K_HELD - 1) * f));
    }
  }
  function clearMag(nav) { var b = btns(nav); for (var i = 0; i < b.length; i++) { b[i].style.removeProperty('--bk'); var s = b[i].querySelectorAll('svg,span'); for (var j = 0; j < s.length; j++) s[j].style.removeProperty('--bk'); } }
  function activeIdx(nav) { var b = btns(nav); for (var i = 0; i < b.length; i++) if (b[i].classList.contains('on')) return i; return -1; }

  function down(e) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    var nav = e.target.closest && e.target.closest(SEL); if (!nav || !e.target.closest(ITEM)) return;
    drag = { nav: nav, id: e.pointerId, x: e.clientX, y: e.clientY, held: false, idx: idxAt(nav, e.clientX), t: setTimeout(function () {
      if (!drag || drag.nav !== nav) return;
      drag.held = true; nav.classList.add('is-held'); haptic();
      try { nav.setPointerCapture(drag.id); } catch (_) {}
      place(drag.x);
    }, HOLD_MS) };
  }
  function place(x) {   /* lens centre follows the finger inside the bar */
    var nav = drag.nav, b = btns(nav), n = b.length, nr = nav.getBoundingClientRect(), pad = 6, cell = (nr.width - 2 * pad) / n;
    var ai = activeIdx(nav); if (ai < 0) ai = 0;
    var cx = Math.max(nr.left + pad + cell / 2, Math.min(nr.right - pad - cell / 2, x));
    var home = nr.left + pad + cell * (ai + 0.5);
    nav.style.setProperty('--dx', (cx - home).toFixed(1) + 'px'); nav.classList.add('is-drag');
    magnify(nav, cx, true);
    var i = idxAt(nav, cx); if (i !== drag.idx) { drag.idx = i; haptic(); }
  }
  function move(e) {
    if (!drag || e.pointerId !== drag.id) return;
    if (!drag.held) { if (Math.abs(e.clientX - drag.x) > MOVE_PX || Math.abs(e.clientY - drag.y) > MOVE_PX) { clearTimeout(drag.t); drag = null; } return; }
    place(e.clientX);
  }
  function up(e) {
    if (!drag || e.pointerId !== drag.id) return;
    var d = drag; drag = null; clearTimeout(d.t);
    if (!d.held) return;
    var nav = d.nav; nav.classList.remove('is-held', 'is-drag'); nav.style.removeProperty('--dx'); clearMag(nav);
    try { nav.releasePointerCapture(d.id); } catch (_) {}
    swallowUntil = Date.now() + 350;                     /* the click the browser sends after a hold must not navigate twice */
    var b = btns(nav), t = b[d.idx];
    if (t && e.type !== 'pointercancel' && d.idx !== activeIdx(nav)) { bypass = true; try { t.click(); } finally { bypass = false; } }
  }
  D.addEventListener('pointerdown', down, true);
  D.addEventListener('pointermove', move, true);
  D.addEventListener('pointerup', up, true);
  D.addEventListener('pointercancel', up, true);
  D.addEventListener('click', function (e) {
    if (bypass || Date.now() > swallowUntil) return;
    if (e.target.closest && e.target.closest(SEL)) { e.stopPropagation(); e.preventDefault(); }
  }, true);

  window.BMNLens = { _hold: HOLD_MS };
})();
