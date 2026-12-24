/* BMN media picker guard. People can add photos, videos and (in messages) voice notes - never "files".
   1) Every file picker that accepts media is narrowed to exactly image/* + video/*. Extra file-type tokens such as ".mov,.mp4" make iPhone
      show the Files browser first; plain image/* + video/* makes it open the Photos library (Android 13+ opens its photo picker).
   2) Whatever still gets through (a renamed document, a PDF picked from Files) is refused before any BMN code sees it.
   iOS always draws its own picker sheet; a web page cannot remove the system's "Choose Files" entry, only refuse what it returns. */
(function () {
  'use strict';
  if (window.__bmnMediaPick) return; window.__bmnMediaPick = 1;
  var EXT = /\.(jpe?g|png|webp|gif|heic|heif|avif|bmp|mp4|m4v|mov|webm|3gp|3g2|mkv|avi)$/i;
  function mediaOk(f) { var t = String(f && f.type || '').toLowerCase(); if (/^(image|video)\//.test(t)) return true; return !t && EXT.test(String(f && f.name || '')); }
  function toast(m) { try { if (window.LGTT && window.LGTT.toast) return window.LGTT.toast(m, 'info'); } catch (_) {} try { var s = document.getElementById('bmnCommunityStatus'); if (s) s.textContent = m; } catch (_) {} }
  function narrow(i) {
    if (!i || i.type !== 'file') return;
    var a = String(i.getAttribute('accept') || ''); if (!a || !/(image|video)\//i.test(a)) return;
    if (/audio\//i.test(a)) return;                                   /* sound pickers keep their own rule */
    if (i.hasAttribute('capture')) return;                            /* camera shortcuts open the camera, not a picker */
    var want = /image\//i.test(a) && /video\//i.test(a) ? 'image/*,video/*' : /video\//i.test(a) ? 'video/*' : 'image/*';
    if (a !== want) i.setAttribute('accept', want);
  }
  function scan(root) { try { (root.querySelectorAll ? root.querySelectorAll('input[type=file]') : []).forEach(narrow); if (root.matches && root.matches('input[type=file]')) narrow(root); } catch (_) {} }
  scan(document);
  new MutationObserver(function (ms) { ms.forEach(function (m) { m.addedNodes && m.addedNodes.forEach(function (n) { if (n.nodeType === 1) scan(n); }); if (m.type === 'attributes') narrow(m.target); }); })
    .observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['accept'] });
  /* capture phase: runs before any handler that reads input.files */
  document.addEventListener('change', function (e) {
    var i = e.target; if (!i || i.type !== 'file' || !i.files || !i.files.length) return;
    if (i.closest && i.closest('#bmnStudio')) return;                /* Studio filters per file and says which ones it skipped */
    var a = String(i.getAttribute('accept') || ''); if (!/(image|video)\//i.test(a) || /audio\//i.test(a)) return;
    var bad = Array.prototype.some.call(i.files, function (f) { return !mediaOk(f); });
    if (bad) { e.stopImmediatePropagation(); e.stopPropagation(); try { i.value = ''; } catch (_) {} toast('Only photos and videos can be added. Documents and other files aren’t allowed.'); }
  }, true);
  window.bmnIsMediaFile = mediaOk;
})();
