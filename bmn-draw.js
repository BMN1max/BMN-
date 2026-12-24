/* BMN press "draw": a soft pool of light is drawn outward from the exact touch point of a button and fades, instead of the button only wobbling.
   Pure decoration: no handlers are stopped, the element only gets one short-lived child. Respects Reduce Motion. */
(function () {
  'use strict';
  if (window.__bmnDraw) return; window.__bmnDraw = 1;
  var D = document, RM = false; try { RM = matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (_) { }
  if (RM) return;
  var SEL = '#lgtt .lgtt-btn, #lgtt .lgtt-pill, #lgtt .lgtt-iconbtn, #lgtt .lgtt-set-row, #lgtt .lgtt-opts button, #lgtt .lgtt-seg button, #lgtt .lgtt-dk-plus .lgtt-plus-pill, #bmnMsg .bm-send, #bmnMsg .bm-iconbtn, .bmn-plk-save';
  D.addEventListener('pointerdown', function (e) {
    if (e.button > 0 || !e.target.closest) return;
    var b = e.target.closest(SEL); if (!b || b.disabled || b.closest('[data-nodraw]')) return;
    var r = b.getBoundingClientRect(); if (r.width < 24 || r.height < 24 || r.width > 520) return;   /* only controls, not big cards */
    var cs = getComputedStyle(b); if (cs.position === 'static') b.style.position = 'relative';
    var old = b.querySelector(':scope > .bmn-ink'); if (old) old.remove();
    var i = D.createElement('i'); i.className = 'bmn-ink'; i.setAttribute('aria-hidden', 'true');
    var x = e.clientX - r.left, y = e.clientY - r.top, far = Math.max(Math.hypot(x, y), Math.hypot(r.width - x, y), Math.hypot(x, r.height - y), Math.hypot(r.width - x, r.height - y));
    i.style.cssText = 'left:' + x + 'px;top:' + y + 'px;--s:' + (far * 2.1) + 'px';
    b.appendChild(i);
    var done = function () { i.classList.add('out'); setTimeout(function () { i.remove(); }, 420); D.removeEventListener('pointerup', done, true); D.removeEventListener('pointercancel', done, true); };
    D.addEventListener('pointerup', done, true); D.addEventListener('pointercancel', done, true);
    setTimeout(done, 1600);
  }, { passive: true, capture: true });
})();
