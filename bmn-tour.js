/* bmn-tour.js: guided tours ("coach marks") for BMN.
 * - A first-run welcome tour (spotlight + arrow card) that walks through the feed buttons (like, comment, save, repost, share/download) and the dock.
 * - One-time tips that appear the first time someone reaches the Board, Settings, the editor, the camera, a chat, the share sheet or their profile.
 * - Everything is skippable, remembered on this device (localStorage "bmn-tour-v1"), translated through BMNI18n, reduced-motion aware, and replayable from
 *   Settings > Help > "Show the app guide again".
 * The tour never changes app data. A step whose target is not on screen is skipped, never faked.
 * API: window.BMNTour = { start(), tip(id), replay(), reset(), seen(), active(), steps, tips } */
(function () {
  'use strict';
  var W = window, D = document;
  if (W.BMNTour) return;
  var KEY = 'bmn-tour-v1';
  function load() { try { return JSON.parse(W.localStorage.getItem(KEY)) || {}; } catch (_) { return {}; } }
  function save() { try { W.localStorage.setItem(KEY, JSON.stringify(st)); } catch (_) { } }
  var st = load(); st.tips = st.tips || {};
  function tr(s) { try { return W.BMNI18n ? W.BMNI18n.t(s) : s; } catch (_) { return s; } }
  function q(sel, root) { try { return (root || D).querySelector(sel); } catch (_) { return null; } }
  function vis(el) {
    if (!el || !el.isConnected) return false;
    var r = el.getBoundingClientRect(); if (r.width < 2 || r.height < 2) return false;
    if (r.bottom < 0 || r.right < 0 || r.top > W.innerHeight || r.left > W.innerWidth) return false;
    var cs = W.getComputedStyle(el); return cs.visibility !== 'hidden' && cs.display !== 'none';
  }
  function calm() { try { return W.matchMedia('(prefers-reduced-motion: reduce)').matches || (D.body && D.body.classList.contains('low-power')); } catch (_) { return false; } }

  /* ---------- the steps (English source text; translated by BMNI18n at render time) ---------- */
  function act(name) { return q('#lgtt .lgtt-slide.is-active [data-act="' + name + '"]'); }
  function rail() { var b = act('like'); return b && (b.closest('.lgtt-side') || b.parentElement); }
  var WELCOME = [
    { id: 'hi', kind: 'hero', title: 'Welcome to BMN', text: 'A quick tour of the main things. It takes under a minute and you can skip it any time.' },
    { id: 'swipe', kind: 'swipe', title: 'Swipe up for the next video', text: 'Videos play one at a time. Swipe down to go back to the one before.' },
    { id: 'rail', title: 'Like, comment, save', text: 'Use the buttons on the right. Tap the heart to like, the bubble to read and write comments, and the bookmark to save for later.', target: rail },
    { id: 'repost', title: 'Repost to your profile', text: 'Tap Repost to show someone else’s video on your own profile. Tap it again to remove it.', target: function () { return act('repost'); } },
    { id: 'share', title: 'Share and download', text: 'The share button sends a video to friends or other apps. Inside it you can also download the video, copy its link or tap Not interested.', target: function () { return act('share'); } },
    { id: 'discover', title: 'Discover', text: 'Search people, hashtags and Spotlight events here.', target: '#lgtt .lgtt-dock [data-dock="discover"]' },
    { id: 'create', title: 'Create', text: 'Tap + to record or upload a video, then trim, add text, filters and sound in the editor.', target: '#lgtt .lgtt-dock [data-dock="create"]' },
    { id: 'inbox', title: 'Inbox', text: 'Messages, group chats and notifications are in your inbox.', target: '#lgtt .lgtt-dock [data-dock="inbox"]' },
    { id: 'profile', title: 'Profile', text: 'Your videos, followers and likes. Tap the menu to open Settings.', target: '#lgtt .lgtt-dock [data-dock="profile"]' },
    { id: 'settings', kind: 'hero', title: 'Settings', text: 'Language, theme, privacy and notifications are all here. You can replay this tour from Settings at any time.' }
  ];
  function lastMsg() { var a = D.querySelectorAll('.bm-msg'); for (var i = a.length - 1; i >= 0; i--) if (vis(a[i])) return a[i]; return null; }
  /* one-time tips: when() says the page is on screen, target is the thing to point at */
  var TIPS = [
    { id: 'board', title: 'BMN Board', raw: true, text: 'Follow conversations, and tap the pen to write your own post.', when: '#bmnBoard:not([hidden]) #bdFab', target: '#bmnBoard #bdFab' },
    { id: 'settings', title: 'Settings', text: 'Open an area to change it. Tap Language to switch the whole app to your language.', when: '#lgttSettings[aria-hidden="false"] [data-area="appearance"]', target: '#lgttSettings [data-area="appearance"]' },
    { id: 'studio', title: 'Edit your video', text: 'The preview is on top. Use the bar at the bottom for Edit, Filters, Text, Audio and Tools, then tap Next.', when: '#bmnStudio .st-tabs', target: '#bmnStudio .st-tabs' },
    { id: 'camera', title: 'Zoom and modes', text: 'Tap the 1× chip to open the zoom dial. Swipe the mode row for Slo-mo, 15s, 60s, Photo and Portrait.', when: '#bmnCam .bmn-cam-zoom button', target: '#bmnCam .bmn-cam-zoom' },
    { id: 'thread', title: 'Press and hold', text: 'Press and hold a message to reply, react, copy or delete it.', when: lastMsg, target: lastMsg },
    { id: 'share', title: 'Download and repost', text: 'Download saves the video on your phone. Repost shows it on your profile.', when: '#lgttShare[aria-hidden="false"] [data-sa="download"]', target: '#lgttShare [data-sa="download"]' },
    { id: 'myprofile', title: 'Your profile', text: 'Edit your photo, cover and bio here. Followers, following and likes are shown to everyone.', when: '#lgtt .lgtt-view[data-v="profile"]:not([hidden]) #lgttProfHead', target: '#lgttProfHead' }
  ];

  /* ---------- UI ---------- */
  var root, spot, card, arrow, cur = null, idx = 0, steps = [], onEnd = null, prevFocus = null, placeT = 0;
  var css = D.createElement('style'); css.id = 'bmnTourCss';
  css.textContent =
    '#bmnTour{position:fixed;inset:0;z-index:2147483100;touch-action:none;-webkit-tap-highlight-color:transparent;overscroll-behavior:contain;font-family:inherit}'
    + '#bmnTour .bt-spot{position:fixed;left:50%;top:44%;width:0;height:0;border-radius:18px;box-shadow:0 0 0 200vmax rgba(4,6,14,.66);pointer-events:none;transition:left .34s cubic-bezier(.22,1,.36,1),top .34s cubic-bezier(.22,1,.36,1),width .34s cubic-bezier(.22,1,.36,1),height .34s cubic-bezier(.22,1,.36,1),border-radius .34s}'
    + '#bmnTour .bt-spot.ring{outline:2px solid rgba(255,255,255,.85);outline-offset:0}'
    + '#bmnTour .bt-card{position:fixed;left:0;top:0;width:min(340px,calc(100vw - 32px));box-sizing:border-box;padding:16px 16px 14px;border-radius:22px;color:#f4f6fb;background:rgba(24,27,38,.78);-webkit-backdrop-filter:blur(22px) saturate(1.7);backdrop-filter:blur(22px) saturate(1.7);border:1px solid rgba(255,255,255,.16);box-shadow:0 18px 50px rgba(0,0,0,.45);opacity:0;transform:translate3d(0,8px,0) scale(.96);transition:opacity .26s ease,transform .34s cubic-bezier(.22,1,.36,1);will-change:transform,opacity}'
    + '#bmnTour .bt-card.in{opacity:1;transform:none}'
    + 'html.bmn-fx-2 #bmnTour .bt-card{-webkit-backdrop-filter:none;backdrop-filter:none;background:rgba(24,27,38,.96)}'
    + 'html[data-bmn-theme="light"] #bmnTour .bt-card{color:#14161c;background:rgba(255,255,255,.84);border-color:rgba(0,0,0,.08)}'
    + 'html[data-bmn-theme="light"].bmn-fx-2 #bmnTour .bt-card{background:#fff}'
    + '#bmnTour .bt-arrow{position:absolute;width:16px;height:16px;border-radius:4px;transform:rotate(45deg);background:inherit;border:inherit;border-right-color:transparent;border-bottom-color:transparent;-webkit-backdrop-filter:inherit;backdrop-filter:inherit}'
    + '#bmnTour .bt-card[data-side="bottom"] .bt-arrow{top:-9px}#bmnTour .bt-card[data-side="top"] .bt-arrow{bottom:-9px;transform:rotate(225deg)}'
    + '#bmnTour .bt-card[data-side="left"] .bt-arrow{right:-9px;transform:rotate(135deg)}#bmnTour .bt-card[data-side="right"] .bt-arrow{left:-9px;transform:rotate(-45deg)}'
    + '#bmnTour .bt-card[data-side="none"] .bt-arrow{display:none}'
    + '#bmnTour .bt-k{display:inline-block;font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;opacity:.6;margin-bottom:4px}'
    + '#bmnTour h3{margin:0 0 6px;font-size:18px;line-height:1.2;font-weight:750}'
    + '#bmnTour p{margin:0 0 14px;font-size:14.5px;line-height:1.42;opacity:.88}'
    + '#bmnTour .bt-row{display:flex;align-items:center;gap:8px}'
    + '#bmnTour .bt-dots{display:flex;gap:5px;flex:1;min-width:0;flex-wrap:wrap}#bmnTour .bt-dots i{width:6px;height:6px;border-radius:50%;background:currentColor;opacity:.28;transition:opacity .2s,transform .2s}#bmnTour .bt-dots i.on{opacity:1;transform:scale(1.25)}'
    + '#bmnTour button{font:inherit;border:0;border-radius:999px;min-height:40px;padding:0 16px;cursor:pointer;color:inherit;background:rgba(128,128,128,.22);font-weight:650;font-size:14px;-webkit-tap-highlight-color:transparent}'
    + '#bmnTour button.bt-next{background:#58aaff;color:#04111f}#bmnTour button.bt-skip{background:transparent;padding:0 8px;opacity:.7}'
    + '#bmnTour button:active{filter:brightness(.88)}#bmnTour button:focus-visible{outline:2px solid #fff;outline-offset:2px}'
    + '#bmnTour .bt-swipe{position:relative;height:64px;margin:2px 0 10px;border-radius:14px;background:rgba(128,128,128,.14);overflow:hidden}'
    + '#bmnTour .bt-swipe i{position:absolute;left:50%;bottom:8px;width:26px;height:26px;margin-left:-13px;border-radius:50%;background:#fff;opacity:.9;animation:btSwipe 1.6s cubic-bezier(.4,0,.2,1) infinite}'
    + '@keyframes btSwipe{0%{transform:translateY(0);opacity:0}15%{opacity:.95}70%{transform:translateY(-38px);opacity:.95}100%{transform:translateY(-38px);opacity:0}}'
    + '@media (prefers-reduced-motion:reduce){#bmnTour .bt-spot,#bmnTour .bt-card,#bmnTour .bt-dots i{transition:none}#bmnTour .bt-swipe i{animation:none;transform:translateY(-18px)}}'
    + '#bmnTour.calm .bt-spot,#bmnTour.calm .bt-card{transition:none}#bmnTour.calm .bt-swipe i{animation:none;transform:translateY(-18px)}';
  (D.head || D.documentElement).appendChild(css);

  function build() {
    if (root) return;
    root = D.createElement('div'); root.id = 'bmnTour'; root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true'); root.setAttribute('data-no-i18n', '1');
    root.innerHTML = '<div class="bt-spot"></div><div class="bt-card" data-side="none"><i class="bt-arrow"></i><div class="bt-body"></div></div>';
    spot = root.firstChild; card = spot.nextSibling; arrow = card.firstChild;
    root.addEventListener('click', function (e) {
      var b = e.target.closest && e.target.closest('button[data-t]'); if (!b) return;
      var a = b.getAttribute('data-t'); if (a === 'next') go(idx + 1, 1); else if (a === 'back') go(idx - 1, -1); else finish(true);
    });
    ['touchmove', 'wheel'].forEach(function (n) { root.addEventListener(n, function (e) { e.preventDefault(); }, { passive: false }); });
  }
  function onKey(e) {
    if (!cur) return;
    if (e.key === 'Escape') { e.preventDefault(); finish(true); } else if (e.key === 'ArrowRight') go(idx + 1, 1); else if (e.key === 'ArrowLeft') go(idx - 1, -1);
  }
  function resolve(t) { try { return typeof t === 'function' ? t() : (typeof t === 'string' ? q(t) : t); } catch (_) { return null; } }
  function render(s, n, total) {
    var body = card.querySelector('.bt-body');
    var dots = ''; for (var i = 0; i < total; i++) dots += '<i' + (i === n ? ' class="on"' : '') + '></i>';
    var last = n === total - 1, first = n === 0;
    body.innerHTML = (total > 1 ? '' : '<span class="bt-k">' + esc(tr('Tip')) + '</span><br>')
      + '<h3>' + esc(s.raw ? s.title : tr(s.title)) + '</h3>'
      + (s.kind === 'swipe' ? '<div class="bt-swipe" aria-hidden="true"><i></i></div>' : '')
      + '<p>' + esc(tr(s.text)) + '</p>'
      + '<div class="bt-row">' + (total > 1 ? '<div class="bt-dots" aria-hidden="true">' + dots + '</div>' : '<div class="bt-dots"></div>')
      + (total > 1 && !last ? '<button type="button" class="bt-skip" data-t="skip">' + esc(tr('Skip')) + '</button>' : '')
      + (!first && total > 1 ? '<button type="button" data-t="back">' + esc(tr('Back')) + '</button>' : '')
      + '<button type="button" class="bt-next" data-t="' + (last ? 'skip' : 'next') + '">' + esc(tr(last ? (total > 1 ? 'Done' : 'Got it') : 'Next')) + '</button></div>';
    root.setAttribute('aria-label', s.raw ? s.title : tr(s.title));
  }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }

  /* put the spotlight on the target and the card on the side with room (below, above, left, right), arrow pointing at the target */
  function place() {
    if (!root || !cur) return;
    var vw = W.innerWidth, vh = W.innerHeight, s = cur, el = s._el;
    var cw = card.offsetWidth, ch = card.offsetHeight, m = 12, side = 'none', cx, cy, ax = 0, ay = 0;
    if (el && vis(el)) {
      var r = el.getBoundingClientRect(), pad = 8, L = r.left - pad, T = r.top - pad, Wd = r.width + pad * 2, Ht = r.height + pad * 2;
      spot.style.cssText = 'left:' + L + 'px;top:' + T + 'px;width:' + Wd + 'px;height:' + Ht + 'px;border-radius:' + Math.min(24, Math.max(14, Math.min(Wd, Ht) / 2)) + 'px';
      var below = vh - (T + Ht) - m, above = T - m, leftS = L - m, rightS = vw - (L + Wd) - m;
      if (below >= ch + 16) side = 'bottom'; else if (above >= ch + 16) side = 'top'; else if (leftS >= cw + 16) side = 'left'; else if (rightS >= cw + 16) side = 'right';
      var mx = L + Wd / 2, my = T + Ht / 2;
      if (side === 'bottom') { cy = T + Ht + 14; cx = mx - cw / 2; }
      else if (side === 'top') { cy = T - ch - 14; cx = mx - cw / 2; }
      else if (side === 'left') { cx = L - cw - 14; cy = my - ch / 2; }
      else if (side === 'right') { cx = L + Wd + 14; cy = my - ch / 2; }
      else { cx = (vw - cw) / 2; cy = Math.max(m, vh - ch - 96); }
      cx = Math.max(16, Math.min(vw - cw - 16, cx)); cy = Math.max(m + 6, Math.min(vh - ch - m, cy));
      if (side === 'bottom' || side === 'top') ax = Math.max(18, Math.min(cw - 34, mx - cx - 8));
      if (side === 'left' || side === 'right') ay = Math.max(18, Math.min(ch - 34, my - cy - 8));
    } else {
      spot.style.cssText = 'left:' + vw / 2 + 'px;top:' + vh * 0.46 + 'px;width:0;height:0';
      cx = (vw - cw) / 2; cy = Math.max(m, (vh - ch) / 2 - 20);
    }
    card.setAttribute('data-side', side);
    arrow.style.left = (side === 'bottom' || side === 'top') ? ax + 'px' : ''; arrow.style.top = (side === 'left' || side === 'right') ? ay + 'px' : '';
    card.style.left = Math.round(cx) + 'px'; card.style.top = Math.round(cy) + 'px';
  }
  function go(n, dir) {
    if (!cur && !steps.length) return;
    dir = dir || 1;
    while (n >= 0 && n < steps.length) {
      var s = steps[n], el = s.target ? resolve(s.target) : null;
      if (!s.target || vis(el)) { s._el = el; break; }   // a step whose target is not on screen is skipped, never faked
      n += dir;
    }
    if (n < 0) n = 0;
    if (n >= steps.length) { finish(false); return; }
    idx = n; cur = steps[n];
    card.classList.remove('in'); void card.offsetWidth;
    render(cur, idx, steps.length); place();
    root.classList.toggle('calm', calm());
    (W.requestAnimationFrame || setTimeout)(function () { place(); card.classList.add('in'); var nb = card.querySelector('.bt-next'); try { nb && nb.focus({ preventScroll: true }); } catch (_) { } });
  }
  function begin(list, done) {
    if (cur || !list.length) return false;
    build(); steps = list.map(function (s) { return Object.assign({}, s); }); onEnd = done || null;
    prevFocus = D.activeElement; D.documentElement.appendChild(root); cur = steps[0];
    W.addEventListener('resize', onResize); W.addEventListener('orientationchange', onResize); D.addEventListener('keydown', onKey, true);
    go(0, 1);
    return true;
  }
  function onResize() { clearTimeout(placeT); placeT = setTimeout(function () { if (cur) { var el = cur.target ? resolve(cur.target) : null; cur._el = el; place(); } }, 80); }
  function finish(skipped) {
    if (!root) return;
    var fn = onEnd; onEnd = null; cur = null; steps = [];
    card.classList.remove('in'); spot.style.cssText = 'left:50%;top:46%;width:0;height:0';
    W.removeEventListener('resize', onResize); W.removeEventListener('orientationchange', onResize); D.removeEventListener('keydown', onKey, true);
    var r = root; setTimeout(function () { try { r.remove(); } catch (_) { } }, calm() ? 0 : 240);
    try { prevFocus && prevFocus.focus && prevFocus.focus({ preventScroll: true }); } catch (_) { }
    if (fn) try { fn(!!skipped); } catch (_) { }
  }
  W.addEventListener('bmn:lang', function () { if (cur) { render(cur, idx, steps.length); place(); } });

  /* ---------- when things appear ---------- */
  function splashUp() { var h = D.documentElement; if (h.classList.contains('bmn-starting')) return true; var s = D.getElementById('bmnSplash'); if (!s) return false; var cs = W.getComputedStyle(s); return cs.display !== 'none' && cs.visibility !== 'hidden' && parseFloat(cs.opacity || '1') > 0.05; }
  function modalUp() {
    var m = D.querySelectorAll('[aria-modal="true"]');
    for (var i = 0; i < m.length; i++) { var id = m[i].id; if (id === 'lgtt' || id === 'bmnTour' || id === 'bmnLangSheet') continue; if (vis(m[i])) return true; }
    return !!q('[data-layer][aria-hidden="false"]');
  }
  function feedReady() {
    var l = D.getElementById('lgtt'); if (!l || l.hidden || !vis(l)) return false;
    if (!q('#lgtt .lgtt-view[data-v="feed"]:not([hidden])')) return false;
    return vis(q('#lgtt .lgtt-slide.is-active [data-act="like"]'));
  }
  var stable = 0, lastTipAt = 0, whenN = {};
  function tick() {
    if (D.hidden || cur) { stable = 0; return; }
    if (splashUp()) { stable = 0; return; }
    if (!st.welcome) {
      if (feedReady() && !modalUp() && !q('#bmnStudio,#bmnCam,#bmnBoard:not([hidden])')) { stable++; if (stable >= 2) { stable = 0; start(); } } else stable = 0;
      return;   // tips wait until the welcome tour is done or skipped
    }
    if (Date.now() - lastTipAt < 5000) return;
    for (var i = 0; i < TIPS.length; i++) {
      var t = TIPS[i]; if (st.tips[t.id]) continue;
      var el = resolve(t.when);
      if (el && vis(el)) { whenN[t.id] = (whenN[t.id] || 0) + 1; if (whenN[t.id] >= 2) { showTip(t.id); return; } } else whenN[t.id] = 0;
    }
    if (TIPS.every(function (t) { return st.tips[t.id]; })) stopPoll();
  }
  var pollT = 0;
  function startPoll() { if (!pollT) pollT = setInterval(tick, 900); }
  function stopPoll() { if (pollT) { clearInterval(pollT); pollT = 0; } }

  function start() { return begin(WELCOME, function () { st.welcome = Date.now(); save(); startPoll(); }); }
  function showTip(id) {
    var t = TIPS.filter(function (x) { return x.id === id; })[0]; if (!t || cur) return false;
    var ok = begin([Object.assign({}, t)], function () { lastTipAt = Date.now(); });
    if (ok) { st.tips[id] = Date.now(); save(); }
    return ok;
  }
  function closeOverlays() { try { W.LGTT && W.LGTT.closeAll && W.LGTT.closeAll(); } catch (_) { } try { W.BMNBoard && W.BMNBoard.close && W.BMNBoard.close(); } catch (_) { } }
  function replay() {
    st = { tips: {} }; save(); whenN = {}; lastTipAt = 0; closeOverlays();
    try { W.LGTT && W.LGTT.setView && W.LGTT.setView('feed'); } catch (_) { }
    var tries = 0; (function wait() { if (cur) return; if (feedReady() && !modalUp()) { start(); return; } if (++tries < 30) setTimeout(wait, 250); })();
  }
  function reset() { st = { tips: {} }; save(); startPoll(); }
  W.BMNTour = {
    start: start, tip: showTip, replay: replay, reset: reset, active: function () { return !!cur; },
    seen: function () { return JSON.parse(JSON.stringify(st)); }, steps: WELCOME.map(function (s) { return s.id; }), tips: TIPS.map(function (t) { return t.id; })
  };
  function boot() { startPoll(); }
  if (D.readyState === 'loading') D.addEventListener('DOMContentLoaded', boot); else boot();
})();
