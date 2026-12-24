/* BMN version. The ONE place you change for a new release is /version.json ("version": "18.2" ...). This script reads it (never from the cache),
   shows it in Settings -> About BMN, and "Check for updates" asks the service worker for the newest build. If the file can't be read (offline), the
   last version seen on this device, or the number below, is shown. Nothing here talks to a server other than your own site. */
(function () {
  'use strict';
  if (window.BMNVersion) return;
  var FALLBACK = '18.1', KEY = 'bmn-version-info';
  var info = { version: FALLBACK, released: '', notes: [] };
  try { var c = JSON.parse(localStorage.getItem(KEY) || 'null'); if (c && c.version) info = c; } catch (_) {}
  window.BMN_VERSION = info.version;
  function paint() {
    window.BMN_VERSION = info.version;
    try { document.documentElement.setAttribute('data-bmn-version', info.version); } catch (_) {}
    var v = document.querySelector('.lgtt-set-row[data-link="about"] .lgtt-set-val');
    if (v && v.firstChild && v.firstChild.nodeType === 3) v.firstChild.nodeValue = 'v' + info.version;
  }
  function load() {
    return fetch('/version.json?t=' + Date.now(), { cache: 'no-store', credentials: 'omit' }).then(function (r) { if (!r.ok) throw 0; return r.json(); }).then(function (j) {
      if (!j || !j.version) return info;
      info = { version: String(j.version), released: String(j.released || ''), notes: Array.isArray(j.notes) ? j.notes.slice(0, 12).map(String) : [] };
      try { localStorage.setItem(KEY, JSON.stringify(info)); } catch (_) {}
      paint(); return info;
    }).catch(function () { return info; });
  }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function about() {
    load().then(function () {
      var notes = info.notes.length ? '<p style="margin:10px 0 4px"><b>What’s new</b></p><ul style="margin:0 0 6px 18px;padding:0;text-align:left;font-size:14px;line-height:1.45">' + info.notes.map(function (n) { return '<li>' + esc(n) + '</li>'; }).join('') + '</ul>' : '';
      var html = '<h2>BMN Community</h2><p>Version <b>' + esc(info.version) + '</b>' + (info.released ? ' · ' + esc(info.released) : '') + '</p>' + notes +
        '<div class="row"><button class="pri" data-upd type="button">Check for updates</button><button data-close type="button">Close</button></div><p id="bmnVerNote" class="bmn-note" style="min-height:18px"></p>';
      if (!window.bmnSheet) { try { window.LGTT && window.LGTT.toast && window.LGTT.toast('BMN Community v' + info.version); } catch (_) {} return; }
      window.bmnSheet(html, function (box) {
        var n = box.querySelector('#bmnVerNote'), b = box.querySelector('[data-upd]');
        b.addEventListener('click', function () {
          n.textContent = 'Checking…'; b.disabled = true;
          load().then(function (i) {
            var wasVer = window.__bmnShownVer || info.version;
            try { if (navigator.serviceWorker && navigator.serviceWorker.controller) navigator.serviceWorker.controller.postMessage({ type: 'bmn-check', force: true }); } catch (_) {}
            setTimeout(function () { b.disabled = false; n.textContent = window.__bmnUpdateReady ? 'A new version is ready. Tap the update bar to apply it.' : 'You are up to date (version ' + i.version + ').'; }, 1500);
          });
        });
      });
    });
  }
  window.BMNVersion = { get: function () { return info; }, load: load, about: about, paint: paint };
  load();
  document.addEventListener('click', function (e) { var t = e.target && e.target.closest && e.target.closest('.lgtt-set-row[data-link="about"]'); if (t) { e.preventDefault(); e.stopPropagation(); about(); } }, true);
  new MutationObserver(function () { paint(); }).observe(document.documentElement, { childList: true, subtree: true });
})();
