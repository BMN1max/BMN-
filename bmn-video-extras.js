/* bmn-video-extras.js - device-side video features for the BMN feed (no database change):
 *   Watch history (+ pause switch), Continue watching (long videos resume where you stopped), Loop control, Saved sounds, the sound sheet.
 * Everything is stored on this device, per account (localStorage 'bmn.vx.v1.<user id>'). Nothing here invents data: it only records what the person watched or saved.
 * Hooks used: 'bmn:feed-active' / 'bmn:feed-leave' events from the feed, window.LGTT (open, closeAll, getSetting, toast). Public API: window.BMNVX. */
(function () {
  'use strict';
  var W = window, D = document, MAXH = 200, LONG = 45, cur = null;
  function uid() { try { return (W.bmnSession && W.bmnSession.user && W.bmnSession.user.id) || 'guest'; } catch (_) { return 'guest'; } }
  function key() { return 'bmn.vx.v1.' + uid(); }
  var mem = null, memKey = '';
  function db() { var k = key(); if (mem && memKey === k) return mem; try { mem = JSON.parse(localStorage.getItem(k) || 'null'); } catch (_) { mem = null; } mem = mem || {}; mem.hist = mem.hist || []; mem.pos = mem.pos || {}; mem.sounds = mem.sounds || []; memKey = k; return mem; }
  function save() { try { localStorage.setItem(key(), JSON.stringify(mem)); } catch (_) { } }
  function base(id) { return String(id || '').split('~')[0]; }
  function lg() { return W.LGTT || null; }
  function setting(k) { try { return !!(lg() && lg().getSetting(k)); } catch (_) { return false; } }
  function toast(t) { try { lg() && lg().toast ? lg().toast(t, 'play') : null; } catch (_) { } }
  function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function mmss(t) { t = Math.max(0, Math.floor(t || 0)); var m = Math.floor(t / 60), s = t % 60; return m + ':' + (s < 10 ? '0' : '') + s; }
  function ago(ts) { var d = (Date.now() - ts) / 1000; if (d < 60) return 'Just now'; if (d < 3600) return Math.floor(d / 60) + ' min ago'; if (d < 86400) return Math.floor(d / 3600) + ' h ago'; var days = Math.floor(d / 86400); return days === 1 ? 'Yesterday' : days < 30 ? days + ' days ago' : new Date(ts).toLocaleDateString(); }

  /* ---------- history + resume ---------- */
  function watched(id) { var d = db(), b = base(id), i; for (i = 0; i < d.hist.length; i++) if (d.hist[i].id === b) return true; return false; }
  function record(c) {
    if (!c || c.counted || setting('pauseHistory')) return; c.counted = true;
    var d = db(), p = c.post, u = c.user || {}, b = c.id, i;
    for (i = d.hist.length - 1; i >= 0; i--) if (d.hist[i].id === b) d.hist.splice(i, 1);
    d.hist.unshift({ id: b, ts: Date.now(), cap: String(p.cap || '').slice(0, 140), name: u.name || '', handle: u.handle || '', src: p.src || '' });
    if (d.hist.length > MAXH) d.hist.length = MAXH; save();
  }
  function savePos(c) {
    if (!c || !c.vid || setting('pauseHistory')) return; var v = c.vid, dur = v.duration, t = v.currentTime, d = db();
    if (!isFinite(dur) || dur < LONG) return;                    /* short videos always start from the beginning */
    if (t < 5 || t > dur - 5) { if (d.pos[c.id]) { delete d.pos[c.id]; save(); } return; }
    d.pos[c.id] = { t: Math.round(t), dur: Math.round(dur), ts: Date.now() }; save();
  }
  function onActive(e) {
    var det = e.detail || {}; if (!det.post || !det.vid) { cur = null; return; }
    var v = det.vid, c = { post: det.post, user: det.user, vid: v, id: base(det.post.id), counted: false, lastSave: 0 };
    cur = c;
    if (!v.__vx) {
      v.__vx = 1;
      v.addEventListener('timeupdate', function () { var k = cur; if (!k || k.vid !== v) return; if (!k.counted && v.currentTime >= 2) record(k); var n = Date.now(); if (n - k.lastSave > 4000) { k.lastSave = n; savePos(k); } });
      v.addEventListener('ended', function () { var k = cur; if (k && k.vid === v) record(k); });
    }
    var p = db().pos[c.id];
    if (p && !setting('pauseHistory')) {
      var go = function () { if (cur !== c || !isFinite(v.duration) || v.duration < LONG) return; if (v.currentTime < 3 && p.t < v.duration - 5) { try { v.currentTime = p.t; toast('Continuing from ' + mmss(p.t)); } catch (_) { } } };
      if (v.readyState >= 1) go(); else v.addEventListener('loadedmetadata', go, { once: true });
    }
  }
  function onLeave(e) { var det = e.detail || {}; if (cur && det.vid === cur.vid) { savePos(cur); } }
  D.addEventListener('bmn:feed-active', onActive); D.addEventListener('bmn:feed-leave', onLeave);
  D.addEventListener('visibilitychange', function () { if (D.hidden && cur) savePos(cur); });

  /* ---------- sheet ---------- */
  var CSS = '.vx-scrim{position:fixed;inset:0;z-index:2147483000;background:rgba(0,0,0,.5);display:flex;align-items:flex-end;justify-content:center;opacity:0;transition:opacity .2s}.vx-scrim.on{opacity:1}' +
    '.vx-sheet{width:min(560px,100%);max-height:84vh;display:flex;flex-direction:column;background:#1c1c20;color:#f5f6fa;border-radius:26px 26px 0 0;padding:8px 0 calc(14px + env(safe-area-inset-bottom));transform:translateY(40px);transition:transform .32s cubic-bezier(.2,1.25,.4,1);font:15px/1.3 -apple-system,system-ui,sans-serif}.vx-scrim.on .vx-sheet{transform:none}' +
    '.vx-grab{width:38px;height:5px;border-radius:3px;background:rgba(255,255,255,.25);margin:2px auto 8px}.vx-h{display:flex;align-items:center;justify-content:space-between;padding:4px 18px 10px}.vx-h b{font-size:19px;font-weight:650}.vx-h button{border:0;background:rgba(120,140,255,.2);color:#9db4ff;font:600 15px system-ui;padding:7px 14px;border-radius:999px}' +
    '.vx-body{overflow:auto;-webkit-overflow-scrolling:touch;padding:0 14px}.vx-sec{font-size:13px;opacity:.6;margin:12px 6px 6px}.vx-card{background:rgba(255,255,255,.06);border-radius:18px;overflow:hidden}' +
    '.vx-row{display:flex;align-items:center;gap:10px;width:100%;text-align:left;border:0;background:none;color:inherit;padding:12px 14px;position:relative;font:inherit}.vx-row+.vx-row::before{content:"";position:absolute;left:14px;right:0;top:0;height:.5px;background:rgba(255,255,255,.14)}.vx-row:active{background:rgba(255,255,255,.07)}' +
    '.vx-t{flex:1;min-width:0}.vx-t strong{display:block;font-weight:550;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.vx-t small{display:block;opacity:.6;font-size:12.5px;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
    '.vx-x{flex:none;border:0;background:rgba(255,255,255,.1);color:inherit;width:30px;height:30px;border-radius:50%;font-size:16px;line-height:1}.vx-bar{height:3px;border-radius:2px;background:rgba(255,255,255,.15);margin-top:6px;overflow:hidden}.vx-bar i{display:block;height:100%;background:#7aa2ff}' +
    '.vx-empty{padding:30px 18px;text-align:center;opacity:.65}.vx-danger{color:#ff6b6b}.vx-act{color:#9db4ff;font-weight:600}' +
    'html[data-bmn-theme="light"] .vx-sheet{background:#fff;color:#111}html[data-bmn-theme="light"] .vx-card{background:#f2f2f7}html[data-bmn-theme="light"] .vx-row+.vx-row::before{background:rgba(60,60,67,.2)}html[data-bmn-theme="light"] .vx-x{background:rgba(60,60,67,.12)}html[data-bmn-theme="light"] .vx-grab{background:rgba(60,60,67,.3)}';
  function css() { if (D.getElementById('vxCss')) return; var s = D.createElement('style'); s.id = 'vxCss'; s.textContent = CSS; D.head.appendChild(s); }
  var open = null;
  function close() { if (!open) return; var o = open; open = null; o.classList.remove('on'); setTimeout(function () { o.remove(); }, 260); }
  function sheet(title, render) {
    css(); close();
    var sc = D.createElement('div'); sc.className = 'vx-scrim'; sc.setAttribute('role', 'dialog'); sc.setAttribute('aria-label', title);
    sc.innerHTML = '<div class="vx-sheet"><div class="vx-grab"></div><div class="vx-h"><b>' + esc(title) + '</b><button type="button" data-vx="close">Done</button></div><div class="vx-body"></div></div>';
    var body = sc.querySelector('.vx-body'); var paint = function () { body.innerHTML = render(); }; paint();
    sc.addEventListener('click', function (e) { if (e.target === sc) return close(); var b = e.target.closest('[data-vx]'); if (!b) return; var a = b.getAttribute('data-vx'); if (a === 'close') return close(); if (sc.__act && sc.__act(a, b.getAttribute('data-id'), paint)) return; });
    D.body.appendChild(sc); open = sc; requestAnimationFrame(function () { sc.classList.add('on'); }); return sc;
  }
  function openPost(id) { close(); try { lg().closeAll(); } catch (_) { } setTimeout(function () { try { lg().open({ post: id }); } catch (_) { } }, 120); }

  function openHistory() {
    var sc = sheet('Watch history', function () {
      var d = db(), cont = [], k; for (k in d.pos) if (d.pos[k]) cont.push({ id: k, p: d.pos[k] });
      cont.sort(function (a, b) { return b.p.ts - a.p.ts; });
      var info = {}; d.hist.forEach(function (h) { info[h.id] = h; });
      var out = '';
      if (setting('pauseHistory')) out += '<div class="vx-sec">Watch history is paused. New videos are not added.</div>';
      if (cont.length) out += '<div class="vx-sec">Continue watching</div><div class="vx-card">' + cont.slice(0, 8).map(function (c) { var h = info[c.id] || {}; return '<button type="button" class="vx-row" data-vx="open" data-id="' + esc(c.id) + '"><span class="vx-t"><strong>' + esc(h.cap || 'Video') + '</strong><small>' + esc(h.name || h.handle || '') + ' · stopped at ' + mmss(c.p.t) + ' of ' + mmss(c.p.dur) + '</small><span class="vx-bar"><i style="width:' + Math.round(100 * c.p.t / c.p.dur) + '%"></i></span></span><span class="vx-act">Resume</span></button>'; }).join('') + '</div>';
      if (!d.hist.length) return out + '<div class="vx-empty">Videos you watch will show up here.</div>';
      out += '<div class="vx-sec">Watched</div><div class="vx-card">' + d.hist.map(function (h) { return '<div class="vx-row"><button type="button" class="vx-row" style="padding:0;flex:1;min-width:0" data-vx="open" data-id="' + esc(h.id) + '"><span class="vx-t"><strong>' + esc(h.cap || 'Video') + '</strong><small>' + esc(h.name || h.handle || 'Creator') + ' · ' + esc(ago(h.ts)) + '</small></span></button><button type="button" class="vx-x" data-vx="rm" data-id="' + esc(h.id) + '" aria-label="Remove from history">×</button></div>'; }).join('') + '</div>' +
        '<div class="vx-card" style="margin-top:14px"><button type="button" class="vx-row vx-danger" data-vx="clear">Clear watch history</button></div>';
      return out;
    });
    sc.__act = function (a, id, paint) {
      var d = db();
      if (a === 'open') { openPost(id); return true; }
      if (a === 'rm') { d.hist = d.hist.filter(function (h) { return h.id !== id; }); delete d.pos[id]; save(); paint(); return true; }
      if (a === 'clear') { d.hist = []; d.pos = {}; save(); paint(); toast('Watch history cleared'); return true; }
    };
  }

  /* ---------- sounds ---------- */
  var aud = null;
  function stopAud() { if (aud) { try { aud.pause(); } catch (_) { } aud = null; } }
  function soundId(p) { return base(p.id); }
  function isSaved(p) { var b = soundId(p); return db().sounds.some(function (s) { return s.id === b; }); }
  function toggleSound(p, u) {
    var d = db(), b = soundId(p), i;
    for (i = 0; i < d.sounds.length; i++) if (d.sounds[i].id === b) { d.sounds.splice(i, 1); save(); toast('Removed from saved sounds'); return false; }
    d.sounds.unshift({ id: b, ts: Date.now(), cap: String(p.cap || '').slice(0, 100), name: (u && u.name) || '', handle: (u && u.handle) || '', src: p.src || '' }); save(); toast('Sound saved'); return true;
  }
  function openSound(p, u, slide) {
    var sc = sheet('Sound', function () {
      var saved = isSaved(p);
      return '<div class="vx-card"><div class="vx-row"><span class="vx-t"><strong>Original sound</strong><small>' + esc((u && (u.name || u.handle)) || 'Creator') + (p.cap ? ' · ' + esc(String(p.cap).slice(0, 60)) : '') + '</small></span></div></div>' +
        '<div class="vx-sec"></div><div class="vx-card"><button type="button" class="vx-row" data-vx="save"><span class="vx-t"><strong>' + (saved ? 'Remove from saved sounds' : 'Save sound') + '</strong><small>' + (saved ? 'It is in your saved sounds' : 'Keep it in Settings → Content → Saved sounds') + '</small></span></button>' +
        '<button type="button" class="vx-row" data-vx="share"><span class="vx-t"><strong>Share sound</strong></span></button></div>';
    });
    sc.__act = function (a, id, paint) {
      if (a === 'save') { toggleSound(p, u); paint(); return true; }
      if (a === 'share') { close(); try { W.BMNShare && W.BMNShare.sound({ id: base(p.id), cap: p.cap, handle: u && u.handle, name: u && u.name, src: p.src }); } catch (_) { } return true; }
    };
  }
  function openSounds() {
    var sc = sheet('Saved sounds', function () {
      var d = db(); if (!d.sounds.length) return '<div class="vx-empty">Tap the sound button on a video, then Save sound.</div>';
      return '<div class="vx-card">' + d.sounds.map(function (s) { return '<div class="vx-row"><button type="button" class="vx-row" style="padding:0;flex:1;min-width:0" data-vx="play" data-id="' + esc(s.id) + '"><span class="vx-t"><strong>' + esc(s.cap || 'Original sound') + '</strong><small>Original sound · ' + esc(s.name || s.handle || 'Creator') + ' · tap to preview</small></span></button><button type="button" class="vx-x" data-vx="open" data-id="' + esc(s.id) + '" aria-label="Open the video" style="font-size:13px">▶</button><button type="button" class="vx-x" data-vx="rm" data-id="' + esc(s.id) + '" aria-label="Remove">×</button></div>'; }).join('') + '</div>';
    });
    var orig = close; sc.__act = function (a, id, paint) {
      var d = db();
      if (a === 'open') { stopAud(); openPost(id); return true; }
      if (a === 'rm') { d.sounds = d.sounds.filter(function (s) { return s.id !== id; }); save(); stopAud(); paint(); return true; }
      if (a === 'play') { var s = d.sounds.filter(function (x) { return x.id === id; })[0]; if (!s || !s.src) return true; if (aud && aud.__id === id) { stopAud(); return true; } stopAud(); try { aud = new Audio(s.src); aud.__id = id; aud.play().catch(function () { }); setTimeout(stopAud, 15000); } catch (_) { } return true; }
    };
  }

  /* ---------- quick menu items (long-press on a video) ---------- */
  function menuItems(slide, p) {
    var v = slide && slide.querySelector ? slide.querySelector('video') : null, u = (cur && cur.id === base(p.id)) ? cur.user : null, items = [];
    if (v) items.push({ label: 'Loop this video · ' + (v.loop ? 'On' : 'Off'), icon: 'repeat', fn: function () { v.loop = !v.loop; toast(v.loop ? 'Looping this video' : 'Plays once, then stops at the end'); } });
    items.push({ label: isSaved(p) ? 'Remove saved sound' : 'Save sound', icon: 'bookmark', fn: function () { toggleSound(p, u); } });
    return items;
  }

  W.BMNVX = { watched: watched, menuItems: menuItems, openSound: openSound, openHistory: openHistory, openSounds: openSounds, _db: db, _close: close };
})();
