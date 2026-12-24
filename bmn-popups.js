/* BMN Spotlight - Pop Up campaigns (frontend).
   1) Members: signed-in members who open BMN as an installed home-screen app may see ONE owner-made popup, chosen and counted by the database
      (public.bmn_popup_claim). The display limit, the 30-minute pause, the schedule and the audience are all enforced in the database; this file only
      draws what the database hands back. Nothing is hardcoded here: no campaigns, no dates, no fake numbers.
   2) Owner: a "Pop Ups" section inside the existing Spotlight manager (bmn-spotlight.js): create, edit, preview, schedule, publish, pause, delete,
      and real analytics. Every owner action is checked again in the database (public.is_bmn_owner()).
   If migration 007_bmn_spotlight_popups has not been applied, the RPCs fail and this file shows nothing and changes nothing.
   No secrets live here. Uses the existing window.bmnSupabase client. */
(function () {
  'use strict';
  if (window.BMNPopups) return;
  var D = document, W = window;
  var esc = function (v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var THEMES = { aurora: ['#1b1f4b', '#5b3fd6', '#ffffff'], sunset: ['#ff6a3d', '#c2185b', '#ffffff'], midnight: ['#0b0d17', '#1c2540', '#ffffff'], gold: ['#f5b942', '#b8741a', '#1a1204'], rose: ['#ff7aa8', '#c13b86', '#ffffff'], ocean: ['#0aa3c2', '#124e9c', '#ffffff'], plain: ['#1d1f27', '#1d1f27', '#ffffff'] };
  var THEME_NAMES = { aurora: 'Aurora', sunset: 'Sunset', midnight: 'Midnight', gold: 'Gold', rose: 'Rose', ocean: 'Ocean', plain: 'Plain dark' };
  var EFFECTS = { none: 'None', balloons: 'Balloons', hearts: 'Hearts', confetti: 'Confetti', glow: 'Glow', shake: 'Gentle shake', cinematic: 'Cinematic light', celebrate: 'Subtle celebration' };
  var OPEN = { rise: 'Rise up', fade: 'Fade in', zoom: 'Zoom in', cinematic: 'Cinematic' }, CLOSE = { fade: 'Fade out', drop: 'Drop away', zoom: 'Shrink away' };
  var reduce = false; try { reduce = matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (_) { }

  function sb() { return W.bmnSupabase && typeof W.bmnSupabase.rpc === 'function' ? W.bmnSupabase : null; }
  function isInstalled() { try { return !!(navigator.standalone === true || (W.matchMedia && (matchMedia('(display-mode: standalone)').matches || matchMedia('(display-mode: fullscreen)').matches || matchMedia('(display-mode: minimal-ui)').matches))); } catch (_) { return false; } }
  function safeHttps(u) { u = String(u || '').trim(); return /^https:\/\/[^\s]+$/.test(u) && u.length <= 500 ? u : ''; }
  function safeDest(u) { u = String(u || '').trim(); if (/^https:\/\/[^\s]+$/.test(u) && u.length <= 500) return u; if (/^\/[^\/\s][^\s]*$/.test(u) && u.length <= 500) return u; return ''; }
  function hex(c, d) { return /^#[0-9a-fA-F]{6}$/.test(String(c || '')) ? c : d; }

  /* ================================================================= the popup itself (members + owner preview) */
  var CSS = '' +
    '#bmnPopup{position:fixed;inset:0;z-index:2147482000;display:flex;align-items:center;justify-content:center;padding:calc(env(safe-area-inset-top,0px) + 20px) 20px calc(env(safe-area-inset-bottom,0px) + 20px);background:rgba(0,0,0,.52);-webkit-backdrop-filter:blur(14px) saturate(1.1);backdrop-filter:blur(14px) saturate(1.1);opacity:0;transition:opacity .35s ease;overscroll-behavior:contain}' +
    '#bmnPopup.on{opacity:1}#bmnPopup.off{opacity:0;transition:opacity .28s ease}' +
    '#bmnPopup .pu-card{position:relative;width:min(380px,100%);max-height:calc(100% - 8px);overflow:auto;border-radius:30px;padding:26px 22px 22px;text-align:center;box-shadow:0 30px 80px rgba(0,0,0,.5),inset 0 1px 0 rgba(255,255,255,.35),inset 0 0 0 .5px rgba(255,255,255,.22);font:15px/1.45 -apple-system,system-ui,"Segoe UI",Roboto,sans-serif;-webkit-overflow-scrolling:touch}' +
    '#bmnPopup .pu-card::before{content:"";position:absolute;inset:0;border-radius:inherit;background:linear-gradient(180deg,rgba(255,255,255,.22),rgba(255,255,255,0) 38%);pointer-events:none}' +
    '#bmnPopup .pu-x{position:absolute;top:10px;right:10px;z-index:3;width:40px;height:40px;border-radius:50%;border:0;background:rgba(0,0,0,.28);color:inherit;font-size:18px;line-height:1;display:flex;align-items:center;justify-content:center;-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px)}' +
    '#bmnPopup .pu-img{display:block;width:100%;max-height:190px;object-fit:cover;border-radius:20px;margin:6px 0 14px;background:rgba(255,255,255,.1)}' +
    '#bmnPopup h2{margin:6px 30px 8px;font-size:23px;line-height:1.2;font-weight:800;letter-spacing:-.01em;overflow-wrap:anywhere}' +
    '#bmnPopup p{margin:0 0 18px;opacity:.92;white-space:pre-wrap;overflow-wrap:anywhere}' +
    '#bmnPopup .pu-go{display:block;width:100%;min-height:50px;border:0;border-radius:999px;font:800 16px/1 inherit;background:#fff;color:#111;box-shadow:0 8px 22px rgba(0,0,0,.28);margin:0 0 10px}' +
    '#bmnPopup .pu-later{background:none;border:0;color:inherit;opacity:.8;font:600 14px/1 inherit;min-height:44px;padding:0 14px}' +
    /* opening / closing animations */
    '#bmnPopup.on.o-rise .pu-card{animation:puRise .55s cubic-bezier(.2,1.1,.3,1) both}#bmnPopup.on.o-fade .pu-card{animation:puFade .5s ease both}#bmnPopup.on.o-zoom .pu-card{animation:puZoom .5s cubic-bezier(.2,1.3,.3,1) both}#bmnPopup.on.o-cinematic .pu-card{animation:puCine .9s cubic-bezier(.16,1,.3,1) both}' +
    '#bmnPopup.off.c-fade .pu-card{animation:puFadeO .28s ease both}#bmnPopup.off.c-drop .pu-card{animation:puDrop .3s ease-in both}#bmnPopup.off.c-zoom .pu-card{animation:puZoomO .28s ease-in both}' +
    '@keyframes puRise{from{opacity:0;transform:translateY(42px) scale(.94)}to{opacity:1;transform:none}}@keyframes puFade{from{opacity:0}to{opacity:1}}@keyframes puZoom{from{opacity:0;transform:scale(.72)}to{opacity:1;transform:none}}' +
    '@keyframes puCine{0%{opacity:0;transform:scale(1.18);filter:blur(14px) brightness(1.8)}60%{opacity:1;filter:blur(0) brightness(1.15)}100%{opacity:1;transform:none;filter:none}}' +
    '@keyframes puFadeO{to{opacity:0}}@keyframes puDrop{to{opacity:0;transform:translateY(60px) scale(.94)}}@keyframes puZoomO{to{opacity:0;transform:scale(.8)}}' +
    /* effects */
    '#bmnPopup .pu-fx{position:absolute;inset:0;overflow:hidden;pointer-events:none;border-radius:inherit}#bmnPopup .pu-fxo{position:fixed;inset:0;overflow:hidden;pointer-events:none;z-index:0}' +
    '#bmnPopup .pu-p{position:absolute;bottom:-60px;left:var(--x);font-size:var(--s);opacity:0;animation:puUp var(--d) ease-in var(--w) infinite}' +
    '#bmnPopup .pu-c{position:absolute;top:-20px;left:var(--x);width:var(--s);height:calc(var(--s)*1.6);background:var(--c);opacity:0;border-radius:2px;animation:puDown var(--d) linear var(--w) infinite}' +
    '@keyframes puUp{0%{opacity:0;transform:translateY(0) rotate(-6deg)}12%{opacity:.95}100%{opacity:0;transform:translateY(-110vh) rotate(8deg)}}@keyframes puDown{0%{opacity:0;transform:translateY(0) rotate(0)}10%{opacity:1}100%{opacity:.9;transform:translateY(110vh) rotate(540deg)}}' +
    '#bmnPopup.fx-glow .pu-card{animation-name:puRise,puGlow;animation-duration:.55s,2.4s;animation-iteration-count:1,infinite;animation-delay:0s,.6s;animation-fill-mode:both,none}' +
    '@keyframes puGlow{0%,100%{box-shadow:0 30px 80px rgba(0,0,0,.5),0 0 0 rgba(255,255,255,0)}50%{box-shadow:0 30px 80px rgba(0,0,0,.5),0 0 60px rgba(255,255,255,.45)}}' +
    '#bmnPopup.fx-shake.on .pu-card{animation:puRise .55s cubic-bezier(.2,1.1,.3,1) both,puShake 4.5s ease-in-out 1.2s infinite}@keyframes puShake{0%,92%,100%{transform:none}94%{transform:rotate(-1.4deg)}96%{transform:rotate(1.4deg)}98%{transform:rotate(-.8deg)}}' +
    '#bmnPopup.fx-cinematic .pu-card::after{content:"";position:absolute;inset:-40%;background:conic-gradient(from 0deg,transparent,rgba(255,255,255,.25),transparent 30%);animation:puSpin 6s linear infinite;pointer-events:none;mix-blend-mode:soft-light}@keyframes puSpin{to{transform:rotate(360deg)}}' +
    '@media (prefers-reduced-motion:reduce){#bmnPopup,#bmnPopup *{animation:none!important;transition:none!important}#bmnPopup .pu-fx,#bmnPopup .pu-fxo{display:none}}';
  var styled = false; function injectCss() { if (styled) return; styled = true; var s = D.createElement('style'); s.id = 'bmn-popup-css'; s.textContent = CSS; D.head.appendChild(s); }

  function particles(kind) {
    if (reduce || kind === 'none' || kind === 'glow' || kind === 'shake' || kind === 'cinematic') return '';
    var out = '', n = kind === 'celebrate' ? 14 : 22, i, glyphs = { balloons: ['🎈', '🎈', '🎈'], hearts: ['❤️', '💖', '💕'], celebrate: ['✨', '⭐', '🎉'] }[kind], cols = ['#ff5d5d', '#f5b942', '#4da3ff', '#3ecf8e', '#ff6fb5', '#a77bff'];
    for (i = 0; i < n; i++) {
      var x = Math.round(Math.random() * 96), d = (kind === 'confetti' ? 3.6 + Math.random() * 2.6 : 5 + Math.random() * 4).toFixed(2), w = (Math.random() * 3.2).toFixed(2);
      if (kind === 'confetti') out += '<i class="pu-c" style="--x:' + x + '%;--s:' + (6 + Math.round(Math.random() * 6)) + 'px;--c:' + cols[i % cols.length] + ';--d:' + d + 's;--w:' + w + 's"></i>';
      else out += '<i class="pu-p" style="--x:' + x + '%;--s:' + (22 + Math.round(Math.random() * 20)) + 'px;--d:' + d + 's;--w:' + w + 's">' + glyphs[i % glyphs.length] + '</i>';
    }
    return out;
  }

  var current = null;
  /* opts: { preview:true } = owner preview (no database calls) */
  function show(p, opts) {
    opts = opts || {}; if (!p || (!opts.preview && D.getElementById('bmnPopup'))) return null;
    if (opts.preview) hide(true);
    injectCss();
    var th = THEMES[p.theme] || THEMES.aurora, from = hex(p.bg_from, th[0]), to = hex(p.bg_to, th[1]), fg = hex(p.text_color, th[2]);
    var img = safeHttps(p.image_url), dest = safeDest(p.cta_url), label = String(p.cta_label || '').trim();
    var host = D.getElementById('lgtt') || D.body;
    var el = D.createElement('div'); el.id = 'bmnPopup'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', String(p.title || 'Announcement'));
    el.className = 'o-' + (OPEN[p.open_anim] ? p.open_anim : 'rise') + ' c-' + (CLOSE[p.close_anim] ? p.close_anim : 'fade') + ' fx-' + (EFFECTS[p.effect] ? p.effect : 'none');
    el.innerHTML = '<div class="pu-fxo">' + particles(p.effect) + '</div><div class="pu-card" style="background:linear-gradient(155deg,' + from + ',' + to + ');color:' + fg + '">' +
      '<button type="button" class="pu-x" aria-label="Close">\u2715</button>' + (img ? '<img class="pu-img" alt="" src="' + esc(img) + '" decoding="async">' : '') +
      '<h2>' + esc(p.title) + '</h2><p>' + esc(p.message) + '</p>' +
      (dest && label ? '<button type="button" class="pu-go">' + esc(label) + '</button>' : '') + '<button type="button" class="pu-later">' + (dest && label ? 'Not now' : 'Close') + '</button></div>';
    host.appendChild(el); void el.offsetWidth; el.classList.add('on');
    var prevFocus = D.activeElement; setTimeout(function () { var b = el.querySelector('.pu-go') || el.querySelector('.pu-x'); try { b && b.focus({ preventScroll: true }); } catch (_) { } }, 60);
    var done = false;
    function close(kind) {
      if (done) return; done = true; el.classList.remove('on'); el.classList.add('off'); D.removeEventListener('keydown', onKey, true);
      setTimeout(function () { el.remove(); try { prevFocus && prevFocus.focus && prevFocus.focus({ preventScroll: true }); } catch (_) { } }, reduce ? 0 : 320);
      if (!opts.preview && kind !== 'cta' && p.id && sb()) { try { sb().rpc('bmn_popup_dismiss', { p_id: p.id }); } catch (_) { } }
      current = null; if (opts.onClose) opts.onClose(kind);
    }
    function onKey(e) { if (e.key === 'Escape') { e.stopPropagation(); close('esc'); } }
    D.addEventListener('keydown', onKey, true);
    el.addEventListener('click', function (e) {
      var t = e.target;
      if (t.closest('.pu-x') || t.closest('.pu-later') || t === el) return close('dismiss');
      if (t.closest('.pu-go')) {
        if (!opts.preview && p.id && sb()) { try { sb().rpc('bmn_popup_cta', { p_id: p.id }); } catch (_) { } }
        close('cta'); if (opts.preview) return;
        if (/^https:/.test(dest)) { try { W.open(dest, '_blank', 'noopener,noreferrer'); } catch (_) { location.href = dest; } } else if (dest) { location.assign(dest); }
      }
    });
    current = { close: close, el: el }; return current;
  }
  function hide(silent) { if (current) { var c = current; current = null; c.el.remove(); } var old = D.getElementById('bmnPopup'); if (old) old.remove(); }

  /* ================================================================= member side: ask the database once the app is ready */
  var asked = false;
  function busy() {
    return !!D.querySelector('#bmnWelcomePopup, #bmn2fa.on, #bmn2fa.open, #bmnSpMgr.open, #lgtt .lgtt-over.is-open, #lgtt .is-open[role="dialog"], #bmnMsg.open, .bmn-sh.open');
  }
  async function maybeShow(tries) {
    if (asked) return; tries = tries || 0;
    var c = sb(), uid = W.bmnSession && W.bmnSession.user && W.bmnSession.user.id;
    if (!c || !uid || !isInstalled()) { if (tries < 60 && (!c || !uid) && isInstalled()) setTimeout(function () { maybeShow(tries + 1); }, 1500); return; }   // browser visitors and logged-out visitors never reach the database call
    if (D.hidden) { setTimeout(function () { maybeShow(tries + 1); }, 2000); return; }
    if (!W.__bmnFeedSettled && tries < 12) { setTimeout(function () { maybeShow(tries + 1); }, 1500); return; }   // wait until the app has finished loading
    if (busy() && tries < 40) { setTimeout(function () { maybeShow(tries + 1); }, 2000); return; }              // never on top of login, onboarding, another sheet
    asked = true;
    try {
      var r = await c.rpc('bmn_popup_claim', { p_standalone: true });
      var p = r && !r.error && r.data && r.data.popup; if (!p || !p.id) return;
      if (busy()) { var ping = 0, iv = setInterval(function () { if (!busy() || ++ping > 30) { clearInterval(iv); show(p); } }, 1500); return; }   // the database already counted it; wait for a clear screen
      show(p);
    } catch (_) { /* migration not applied yet or offline: show nothing */ }
  }

  /* ================================================================= owner side (inside the Spotlight manager) */
  var items = [], editing = null, host = null, msg = null;
  function body() { return host && host.body(); }
  function rpc(name, args) { var c = sb(); if (!c) return Promise.reject(new Error('Not connected. Reload the app.')); return c.rpc(name, args || {}).then(function (r) { if (r.error) throw new Error(r.error.message || 'Request failed'); return r.data; }); }
  function msgHtml() { return msg ? '<div class="' + (msg.k === 'err' ? 'sp-err' : 'sp-ok') + '" role="status">' + esc(msg.t) + '</div>' : ''; }
  function when(iso) { if (!iso) return ''; var d = new Date(iso); return isNaN(d) ? '' : d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }); }
  function toLocal(iso) { if (!iso) return ''; var d = new Date(iso); if (isNaN(d)) return ''; var p = function (n) { return (n < 10 ? '0' : '') + n; }; return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'T' + p(d.getHours()) + ':' + p(d.getMinutes()); }
  function fromLocal(v) { if (!v) return null; var d = new Date(v); return isNaN(d) ? undefined : d.toISOString(); }
  function opt(map, cur) { return Object.keys(map).map(function (k) { return '<option value="' + k + '"' + (k === cur ? ' selected' : '') + '>' + esc(map[k]) + '</option>'; }).join(''); }
  function setTitle(t) { var el = host && host.title(); if (el) el.textContent = t; }

  async function list() {
    setTitle('Pop Ups'); body().innerHTML = '<div class="sp-empty">Loading…</div>';
    try { items = await rpc('bmn_popup_owner_list'); if (!Array.isArray(items)) items = []; renderList(); }
    catch (e) { body().innerHTML = '<div class="sp-acts" style="margin-bottom:12px"><button type="button" data-pu="exit">Back to Spotlight</button></div><div class="sp-err">' + esc(/does not exist|schema cache|Could not find/i.test(e.message) ? 'Pop Ups are not installed in the database yet. Apply migration 007_bmn_spotlight_popups first.' : e.message) + '</div>'; }
  }
  function renderList() {
    var h = '<div class="sp-acts" style="margin-bottom:12px"><button type="button" data-pu="exit">Back to Spotlight</button><button type="button" class="pri" data-pu="new">New Pop Up</button></div>' + msgHtml() +
      '<div class="sp-hint">Pop Ups appear only to signed-in members who open BMN as an installed home-screen app, never to new registrations, logged-out visitors or normal browser tabs. One popup at a time, highest priority first, and never more than the display limit you set for each member.</div>';
    if (!items.length) h += '<div class="sp-empty">No Pop Ups yet. Nothing is shown to anyone until you create one and publish it.</div>';
    items.forEach(function (it) {
      var win = (it.starts_at || it.ends_at) ? (when(it.starts_at) || 'now') + ' → ' + (when(it.ends_at) || 'no end') : 'No schedule (shown while published)';
      h += '<div class="sp-row" data-id="' + esc(it.id) + '"><div><b>' + esc(it.title) + '</b><span class="sp-st st-' + esc(it.state) + '">' + esc(it.state) + '</span></div>' +
        '<div class="sp-meta">' + esc(win) + ' · up to ' + esc(it.max_shows) + ' time' + (it.max_shows == 1 ? '' : 's') + ' per member · priority ' + esc(it.priority) + '</div>' +
        '<div class="sp-meta"><b>' + esc(it.impressions) + '</b> impressions · <b>' + esc(it.unique_members) + '</b> members reached · <b>' + esc(it.dismissals) + '</b> dismissals · <b>' + esc(it.cta_clicks) + '</b> button clicks</div>' +
        '<div class="sp-acts"><button type="button" data-pu="preview" data-id="' + esc(it.id) + '">Preview</button><button type="button" data-pu="edit" data-id="' + esc(it.id) + '">Edit</button>' +
        (it.status !== 'published' ? '<button type="button" class="pri" data-pu="status" data-s="published" data-id="' + esc(it.id) + '">Publish</button>' : '<button type="button" data-pu="status" data-s="paused" data-id="' + esc(it.id) + '">Pause</button>') +
        (it.status === 'published' ? '<button type="button" data-pu="status" data-s="draft" data-id="' + esc(it.id) + '">Unpublish</button>' : '') +
        '<button type="button" class="dng" data-pu="delete" data-id="' + esc(it.id) + '">Delete</button></div></div>';
    });
    body().innerHTML = h;
  }
  function v(id) { var el = D.getElementById(id); return el ? el.value : ''; }
  function renderForm(it) {
    editing = it || null; var x = it || { theme: 'aurora', effect: 'confetti', open_anim: 'rise', close_anim: 'fade', max_shows: 1, priority: 0 };
    var preset = [1, 2, 3].indexOf(Number(x.max_shows)) >= 0 ? String(x.max_shows) : 'custom';
    setTitle(it ? 'Edit Pop Up' : 'New Pop Up');
    body().innerHTML = msgHtml() +
      '<label for="puTitle">Title (required, max 80)</label><input type="text" id="puTitle" maxlength="80" value="' + esc(x.title || '') + '">' +
      '<label for="puMsg">Message (required, max 500)</label><textarea id="puMsg" maxlength="500" rows="4" style="width:100%">' + esc(x.message || '') + '</textarea>' +
      '<label for="puImg">Picture (optional): https:// link to an image</label><input type="text" id="puImg" maxlength="500" inputmode="url" autocapitalize="off" autocorrect="off" value="' + esc(x.image_url || '') + '">' +
      '<label for="puCta">Button text (optional, max 24; needs a destination)</label><input type="text" id="puCta" maxlength="24" value="' + esc(x.cta_label || '') + '">' +
      '<label for="puUrl">Button destination: https://… or an in-app path like /discover</label><input type="text" id="puUrl" maxlength="500" inputmode="url" autocapitalize="off" autocorrect="off" value="' + esc(x.cta_url || '') + '">' +
      '<label for="puTheme">Visual theme</label><select id="puTheme">' + opt(THEME_NAMES, x.theme) + '</select>' +
      '<label class="sp-chk"><input type="checkbox" id="puCustom"' + (x.bg_from || x.bg_to || x.text_color ? ' checked' : '') + '> Use my own colours instead of the theme</label>' +
      '<div id="puColors" style="display:' + (x.bg_from || x.bg_to || x.text_color ? 'grid' : 'none') + ';grid-template-columns:repeat(3,1fr);gap:10px"><div><label for="puC1">Gradient start</label><input type="color" id="puC1" value="' + esc(hex(x.bg_from, (THEMES[x.theme] || THEMES.aurora)[0])) + '"></div><div><label for="puC2">Gradient end</label><input type="color" id="puC2" value="' + esc(hex(x.bg_to, (THEMES[x.theme] || THEMES.aurora)[1])) + '"></div><div><label for="puC3">Text</label><input type="color" id="puC3" value="' + esc(hex(x.text_color, (THEMES[x.theme] || THEMES.aurora)[2])) + '"></div></div>' +
      '<label for="puFx">Effect</label><select id="puFx">' + opt(EFFECTS, x.effect) + '</select>' +
      '<label for="puOpen">Opening animation</label><select id="puOpen">' + opt(OPEN, x.open_anim) + '</select>' +
      '<label for="puClose">Closing animation</label><select id="puClose">' + opt(CLOSE, x.close_anim) + '</select>' +
      '<label for="puLimit">How many times each member may see it</label><select id="puLimit"><option value="1"' + (preset === '1' ? ' selected' : '') + '>Once</option><option value="2"' + (preset === '2' ? ' selected' : '') + '>Twice</option><option value="3"' + (preset === '3' ? ' selected' : '') + '>Three times</option><option value="custom"' + (preset === 'custom' ? ' selected' : '') + '>Custom number…</option></select>' +
      '<input type="number" id="puLimitN" min="1" max="50" step="1" value="' + esc(x.max_shows || 1) + '" style="display:' + (preset === 'custom' ? 'block' : 'none') + ';margin-top:8px" aria-label="Custom maximum number of showings">' +
      '<label for="puStart">Starts (optional, your local time)</label><input type="datetime-local" id="puStart" value="' + esc(toLocal(x.starts_at)) + '">' +
      '<label for="puEnd">Expires (optional, your local time)</label><input type="datetime-local" id="puEnd" value="' + esc(toLocal(x.ends_at)) + '">' +
      '<label for="puPri">Priority (-100 to 100, higher shows first)</label><input type="number" id="puPri" min="-100" max="100" step="1" value="' + esc(x.priority || 0) + '">' +
      '<div class="sp-hint">Saving keeps the current publish state. New Pop Ups start as drafts and are invisible to members until you press Publish. Members who have already seen a Pop Up are counted on the server, so editing it later does not reset anyone\u2019s count.</div>' +
      '<div class="sp-acts" style="margin-top:16px"><button type="button" data-pu="prev-form">Preview</button><button type="button" class="pri" data-pu="save" id="puSave">Save</button><button type="button" data-pu="back">Cancel</button></div>';
    var sel = D.getElementById('puLimit'), n = D.getElementById('puLimitN'), cb = D.getElementById('puCustom'), cols = D.getElementById('puColors');
    sel.addEventListener('change', function () { n.style.display = sel.value === 'custom' ? 'block' : 'none'; });
    cb.addEventListener('change', function () { cols.style.display = cb.checked ? 'grid' : 'none'; });
    var t = D.getElementById('puTitle'); if (t) t.focus();
  }
  function collect() {
    var title = v('puTitle').trim(), message = v('puMsg').trim(); if (!title) throw new Error('A title is required.'); if (!message) throw new Error('A message is required.');
    var img = v('puImg').trim(); if (img && !safeHttps(img)) throw new Error('The picture must be an https:// link to an image.');
    var cta = v('puCta').trim(), url = v('puUrl').trim();
    if (url && !safeDest(url)) throw new Error('The destination must start with https:// or be an in-app path starting with a single "/".');
    if (cta && !url) throw new Error('A button needs a destination. Add one, or clear the button text.'); if (url && !cta) throw new Error('A destination needs button text.');
    var s = fromLocal(v('puStart')), e = fromLocal(v('puEnd')); if (s === undefined || e === undefined) throw new Error('One of the dates is not valid.');
    if (s && e && Date.parse(e) <= Date.parse(s)) throw new Error('The expiry must be after the start.');
    var lim = v('puLimit') === 'custom' ? parseInt(v('puLimitN'), 10) : parseInt(v('puLimit'), 10); if (isNaN(lim) || lim < 1 || lim > 50) throw new Error('The display limit must be between 1 and 50.');
    var pr = parseInt(v('puPri') || '0', 10); if (isNaN(pr) || pr < -100 || pr > 100) throw new Error('Priority must be between -100 and 100.');
    var own = D.getElementById('puCustom').checked;
    return { title: title, message: message, image_url: img || null, cta_label: cta || null, cta_url: url || null, theme: v('puTheme'), bg_from: own ? v('puC1') : null, bg_to: own ? v('puC2') : null, text_color: own ? v('puC3') : null,
      effect: v('puFx'), open_anim: v('puOpen'), close_anim: v('puClose'), max_shows: lim, starts_at: s, ends_at: e, priority: pr };
  }
  async function onClick(ev) {
    var b = ev.target.closest && ev.target.closest('[data-pu]'); if (!b || !host || !D.getElementById('bmnSpMgr') || !D.getElementById('bmnSpMgr').contains(b)) return;
    ev.stopPropagation();
    var a = b.getAttribute('data-pu'), id = b.getAttribute('data-id');
    if (a === 'exit') { msg = null; return host.back(); }
    if (a === 'back') { msg = null; return list(); }
    if (a === 'new') { msg = null; return renderForm(null); }
    if (a === 'edit') { msg = null; return renderForm(items.filter(function (x) { return x.id === id; })[0]); }
    if (a === 'preview') { var it0 = items.filter(function (x) { return x.id === id; })[0]; return it0 && show(it0, { preview: true }); }
    if (a === 'prev-form') { try { var d = collect(); return show(d, { preview: true }); } catch (e) { msg = { k: 'err', t: e.message }; var keep = looseForm(); renderForm(keep); return; } }
    b.disabled = true;
    try {
      if (a === 'save') { var data = collect(); var saved = await rpc('bmn_popup_owner_save', { p_id: editing ? editing.id : null, p_data: data }); msg = { k: 'ok', t: 'Saved' + (saved && saved.status === 'draft' ? ' as a draft. Press Publish when you are ready.' : '.') }; return list(); }
      if (a === 'status') { await rpc('bmn_popup_owner_set_status', { p_id: id, p_status: b.getAttribute('data-s') }); msg = { k: 'ok', t: 'Updated.' }; return list(); }
      if (a === 'delete') {
        var it = items.filter(function (x) { return x.id === id; })[0];
        if (!confirm('Delete "' + (it ? it.title : 'this Pop Up') + '" permanently? Its member counts are deleted with it. The audit log keeps a record.')) { b.disabled = false; return; }
        await rpc('bmn_popup_owner_delete', { p_id: id }); msg = { k: 'ok', t: 'Deleted.' }; return list();
      }
    } catch (e) { msg = { k: 'err', t: e.message }; b.disabled = false; if (a === 'save') renderForm(looseForm()); else renderList(); }
  }
  function looseForm() { var o = Object.assign({}, editing || {}); try { o.title = v('puTitle'); o.message = v('puMsg'); o.image_url = v('puImg'); o.cta_label = v('puCta'); o.cta_url = v('puUrl'); o.theme = v('puTheme'); o.effect = v('puFx'); o.open_anim = v('puOpen'); o.close_anim = v('puClose'); o.max_shows = v('puLimit') === 'custom' ? parseInt(v('puLimitN'), 10) || 1 : parseInt(v('puLimit'), 10); o.priority = parseInt(v('puPri'), 10) || 0; o.starts_at = fromLocal(v('puStart')) || null; o.ends_at = fromLocal(v('puEnd')) || null; } catch (_) { } return o; }
  D.addEventListener('click', onClick, true);

  W.BMNPopups = {
    /* called by the Spotlight manager's "Pop Ups" button; host = { body(), title(), back() } */
    manage: function (h) { host = h; msg = null; list(); },
    show: show, hide: hide, check: function () { asked = false; return maybeShow(0); },
    _isInstalled: isInstalled, _busy: busy
  };

  function start() {
    var n = 0, iv = setInterval(function () { n++; if (sb() && W.bmnSession && W.bmnSession.user) { clearInterval(iv); setTimeout(function () { maybeShow(0); }, 2500); } else if (n > 120) clearInterval(iv); }, 1000);
  }
  if (D.readyState === 'loading') D.addEventListener('DOMContentLoaded', start); else start();
})();
