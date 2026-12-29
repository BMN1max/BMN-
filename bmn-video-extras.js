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
  function db() { var k = key(); if (mem && memKey === k) return mem; try { mem = JSON.parse(localStorage.getItem(k) || 'null'); } catch (_) { mem = null; } mem = mem || {}; mem.hist = mem.hist || []; mem.pos = mem.pos || {}; mem.sounds = mem.sounds || []; mem.cols = mem.cols || []; mem.tune = mem.tune || { more: [], less: [] }; memKey = k; return mem; }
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
  var CSS = /* the site hides every direct child of body except #lgtt while the community app is open, so this sheet needs its own exemption (the :not(#x) parts raise specificity) */ 'html.bmn-community-app body>.vx-scrim:not(#vx1):not(#vx2){display:flex!important;visibility:visible!important;pointer-events:auto!important}' +
    '.vx-scrim{position:fixed;inset:0;z-index:2147483000;background:rgba(0,0,0,.5);display:flex;align-items:flex-end;justify-content:center;opacity:0;transition:opacity .2s}.vx-scrim.on{opacity:1}' +
    '.vx-sheet{width:min(560px,100%);max-height:84vh;display:flex;flex-direction:column;background:#1c1c20;color:#f5f6fa;border-radius:26px 26px 0 0;padding:8px 0 calc(14px + env(safe-area-inset-bottom));transform:translateY(40px);transition:transform .32s cubic-bezier(.2,1.25,.4,1);font:15px/1.3 -apple-system,system-ui,sans-serif}.vx-scrim.on .vx-sheet{transform:none}' +
    '.vx-grab{width:38px;height:5px;border-radius:3px;background:rgba(255,255,255,.25);margin:2px auto 8px}.vx-h{display:flex;align-items:center;justify-content:space-between;padding:4px 18px 10px}.vx-h b{font-size:19px;font-weight:650}.vx-h button{border:0;background:rgba(120,140,255,.2);color:#9db4ff;font:600 15px system-ui;padding:7px 14px;border-radius:999px}' +
    '.vx-body{overflow:auto;-webkit-overflow-scrolling:touch;padding:0 14px}.vx-sec{font-size:13px;opacity:.6;margin:12px 6px 6px}.vx-card{background:rgba(255,255,255,.06);border-radius:18px;overflow:hidden}' +
    '.vx-row{display:flex;align-items:center;gap:10px;width:100%;text-align:left;border:0;background:none;color:inherit;padding:12px 14px;position:relative;font:inherit}.vx-row+.vx-row::before{content:"";position:absolute;left:14px;right:0;top:0;height:.5px;background:rgba(255,255,255,.14)}.vx-row:active{background:rgba(255,255,255,.07)}' +
    '.vx-t{flex:1;min-width:0}.vx-t strong{display:block;font-weight:550;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.vx-t small{display:block;opacity:.6;font-size:12.5px;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
    '.vx-x{flex:none;border:0;background:rgba(255,255,255,.1);color:inherit;width:30px;height:30px;border-radius:50%;font-size:16px;line-height:1}.vx-bar{height:3px;border-radius:2px;background:rgba(255,255,255,.15);margin-top:6px;overflow:hidden}.vx-bar i{display:block;height:100%;background:#7aa2ff}' +

    '.vx-in{flex:1;min-width:0;border:1px solid rgba(255,255,255,.18);background:rgba(255,255,255,.06);color:inherit;border-radius:12px;padding:10px 12px;font:inherit;font-size:16px}.vx-btns{display:flex;gap:8px;padding:10px 14px}.vx-btns button{flex:1;border:0;border-radius:12px;padding:11px 8px;font:inherit;font-weight:600;background:rgba(122,162,255,.22);color:#c9d8ff}html[data-bmn-theme="light"] .vx-in{border-color:rgba(60,60,67,.25);background:#fff}html[data-bmn-theme="light"] .vx-btns button{color:#1a4fd6}' +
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


  /* ---------- chapters: timestamps written in the caption, e.g. "0:00 Intro" ---------- */
  function parseChapters(text) {
    var out = [], seen = {};
    String(text || '').split(/\r?\n/).forEach(function (ln) {
      var m = /^\s*(?:[-\u2022*]\s*)?(?:(\d{1,2}):)?(\d{1,2}):(\d{2})\s*(?:[-\u2013\u2014:\u00b7.)]\s*)?(.{1,60})$/.exec(ln);
      if (!m) return;
      if (+m[3] > 59 || (m[1] && +m[2] > 59)) return;
      var t = (m[1] ? +m[1] * 3600 : 0) + (+m[2]) * 60 + (+m[3]), title = m[4].trim();
      if (!title || seen[t]) return; seen[t] = 1; out.push({ t: t, title: title });
    });
    out.sort(function (a, b) { return a.t - b.t; });
    return out.length >= 2 ? out : [];
  }
  function openChapters(slide, p) {
    var v = slide && slide.querySelector ? slide.querySelector('video') : null, all = parseChapters(p && p.cap);
    if (!v || !all.length) return;
    var dur = isFinite(v.duration) ? v.duration : 0, list = all.filter(function (c) { return !dur || c.t < dur; });
    var sc = sheet('Chapters', function () {
      var now = v.currentTime || 0, curI = -1; list.forEach(function (c, i) { if (c.t <= now + 0.3) curI = i; });
      return '<div class="vx-card">' + list.map(function (c, i) { return '<button type="button" class="vx-row" data-vx="seek" data-id="' + i + '"><span class="vx-t"><strong' + (i === curI ? ' class="vx-act"' : '') + '>' + esc(c.title) + '</strong><small>' + mmss(c.t) + (i === curI ? ' \u00b7 playing now' : '') + '</small></span></button>'; }).join('') + '</div>';
    });
    sc.__act = function (a, id) {
      if (a !== 'seek') return;
      var c = list[+id]; if (!c) return true;
      try { v.currentTime = c.t; var pr = v.play(); if (pr && pr.catch) pr.catch(function () { }); } catch (_) { }
      close(); return true;
    };
  }

  /* ---------- playlists + series (need the V1 tables; hidden until they exist) ---------- */
  function me() { return (W.bmnSession && W.bmnSession.user && W.bmnSession.user.id) || ''; }
  function lists() {
    if (listsP) return listsP;
    var c = sbc(); if (!c) return Promise.resolve(false);
    listsP = Promise.resolve(c.from('playlists').select('id').limit(1)).then(function (r) { return !!(r && !r.error); }, function () { return false; })
      .then(function (ok) { if (ok) return Promise.resolve(sbc().from('playlist_items').select('post_id').limit(1)).then(function (r) { return !!(r && !r.error); }, function () { return false; }); return false; });
    listsP.then(function (ok) { listsOk = !!ok; if (!ok) listsP = null; });
    return listsP;
  }
  function known(k) { return k === 'lists' ? listsOk : k === 'pub' ? pubOk : false; }
  function errText(r) { return (r && r.error && (r.error.message || r.error.code)) || 'Try again.'; }
  function myLists() {
    var c = sbc(), id = me(); if (!c || !id) return Promise.resolve([]);
    return Promise.resolve(c.from('playlists').select('id,title,kind,visibility,created_at').eq('owner_id', id).order('created_at', { ascending: false })).then(function (r) {
      var rows = (r && r.data) || []; if (!rows.length) return [];
      return Promise.resolve(c.from('playlist_items').select('playlist_id,post_id,position').in('playlist_id', rows.map(function (x) { return x.id; }))).then(function (ir) {
        var n = {}; ((ir && ir.data) || []).forEach(function (it) { n[it.playlist_id] = (n[it.playlist_id] || 0) + 1; });
        rows.forEach(function (x) { x.n = n[x.id] || 0; }); return rows;
      });
    });
  }
  function addToList(listId, postId) {
    var c = sbc();
    return Promise.resolve(c.from('playlist_items').select('post_id,position').eq('playlist_id', listId)).then(function (r) {
      var rows = (r && r.data) || [], top = 0, i;
      for (i = 0; i < rows.length; i++) { if (rows[i].post_id === postId) return { error: { code: '23505' } }; top = Math.max(top, Number(rows[i].position) || 0); }
      return c.from('playlist_items').insert({ playlist_id: listId, post_id: postId, position: top + 1 });
    }).then(function (r) { if (r && r.error) { if (r.error.code === '23505') return 'dup'; throw new Error(errText(r)); } return 'ok'; });
  }
  function openAddTo(slide, p) {
    var b = base(p.id), own = p.u === 'bmn', rowsCache = [];
    var sc = sheet('Add to playlist or series', function () { return '<div class="vx-empty">Loading\u2026</div>'; });
    var body = sc.querySelector('.vx-body');
    function paint() {
      var shown = rowsCache.filter(function (x) { return x.kind === 'playlist' || own; });
      body.innerHTML = (shown.length ? '<div class="vx-card">' + shown.map(function (x) { return '<button type="button" class="vx-row" data-vx="add" data-id="' + esc(x.id) + '"><span class="vx-t"><strong>' + esc(x.title) + '</strong><small>' + (x.kind === 'series' ? 'Series' : 'Playlist') + ' \u00b7 ' + x.n + (x.n === 1 ? ' video' : ' videos') + '</small></span></button>'; }).join('') + '</div>' : '<div class="vx-empty">You have no ' + (own ? 'playlists or series' : 'playlists') + ' yet. Make one below.</div>') +
        '<div class="vx-sec">New</div><div class="vx-card"><div class="vx-row"><input class="vx-in" data-vx-name maxlength="80" placeholder="Name" aria-label="Name"></div></div><div class="vx-btns"><button type="button" data-vx="mk-playlist">New playlist</button>' + (own ? '<button type="button" data-vx="mk-series">New series</button>' : '') + '</div>' + (own ? '' : '<div class="vx-sec">Series can only hold your own videos.</div>');
    }
    myLists().then(function (rows) { rowsCache = rows; paint(); }, function () { body.innerHTML = '<div class="vx-empty">Could not load your lists. Check your connection.</div>'; });
    sc.__act = function (a, id) {
      if (a === 'add') { addToList(id, b).then(function (s) { toast(s === 'dup' ? 'Already in this list' : 'Added'); close(); }, function (e) { toast('Could not add: ' + e.message); }); return true; }
      if (a === 'mk-playlist' || a === 'mk-series') {
        var inp = sc.querySelector('[data-vx-name]'), name = inp ? inp.value.trim() : ''; if (!name) { toast('Give it a name first'); return true; }
        var kind = a === 'mk-series' ? 'series' : 'playlist';
        Promise.resolve(sbc().from('playlists').insert({ owner_id: me(), title: name.slice(0, 80), kind: kind }).select().single()).then(function (r) {
          if (!r || r.error || !r.data) throw new Error(errText(r));
          return addToList(r.data.id, b);
        }).then(function () { toast((kind === 'series' ? 'Series' : 'Playlist') + ' created'); close(); }, function (e) { toast('Could not create: ' + e.message); });
        return true;
      }
    };
  }
  function openLists() {
    var rowsCache = null;
    var sc = sheet('Playlists and series', function () { return '<div class="vx-empty">Loading\u2026</div>'; });
    var body = sc.querySelector('.vx-body');
    function paint() {
      if (!rowsCache.length) { body.innerHTML = '<div class="vx-empty">Press and hold a video, then choose Add to playlist or series.</div>'; return; }
      body.innerHTML = '<div class="vx-card">' + rowsCache.map(function (x) { return '<button type="button" class="vx-row" data-vx="list" data-id="' + esc(x.id) + '"><span class="vx-t"><strong>' + esc(x.title) + '</strong><small>' + (x.kind === 'series' ? 'Series' : 'Playlist') + ' \u00b7 ' + x.n + (x.n === 1 ? ' video' : ' videos') + '</small></span></button>'; }).join('') + '</div>';
    }
    myLists().then(function (rows) { rowsCache = rows; paint(); }, function () { body.innerHTML = '<div class="vx-empty">Could not load your lists. Check your connection.</div>'; });
    sc.__act = function (a, id) { if (a === 'list') { openList(id); return true; } };
  }
  function openList(listId) {
    var c = sbc(), info = null, items = [], caps = {};
    var sc = sheet('Playlist', function () { return '<div class="vx-empty">Loading\u2026</div>'; });
    var body = sc.querySelector('.vx-body'), head = sc.querySelector('.vx-h b');
    function paint() {
      if (!info) { body.innerHTML = '<div class="vx-empty">This list could not be opened.</div>'; return; }
      var ser = info.kind === 'series'; head.textContent = info.title;
      body.innerHTML = '<div class="vx-card"><button type="button" class="vx-row" data-vx="back"><span class="vx-t"><strong>\u2039 All playlists and series</strong></span></button></div>' +
        (items.length ? '<div class="vx-sec">' + (ser ? 'Episodes in order' : 'Videos') + '</div><div class="vx-card">' + items.map(function (it, i) { return '<div class="vx-row"><button type="button" class="vx-row" style="padding:0;flex:1;min-width:0" data-vx="open" data-id="' + esc(it.post_id) + '"><span class="vx-t"><strong>' + (ser ? 'Episode ' + (i + 1) : (i + 1) + '.') + ' \u00b7 ' + esc(caps[it.post_id] || 'Video') + '</strong></span></button><button type="button" class="vx-x" data-vx="rm" data-id="' + esc(it.post_id) + '" aria-label="Remove">\u00d7</button></div>'; }).join('') + '</div>' : '<div class="vx-empty">Nothing here yet.</div>') +
        '<div class="vx-card" style="margin-top:14px"><button type="button" class="vx-row vx-danger" data-vx="del">Delete this ' + (ser ? 'series' : 'playlist') + '</button></div>';
    }
    Promise.resolve(c.from('playlists').select('id,title,kind').eq('id', listId).maybeSingle()).then(function (r) {
      info = r && r.data; if (!info) return;
      return Promise.resolve(c.from('playlist_items').select('post_id,position').eq('playlist_id', listId).order('position', { ascending: true })).then(function (ir) {
        items = (ir && ir.data) || []; if (!items.length) return;
        return Promise.resolve(c.from('posts').select('id,caption,title').in('id', items.map(function (x) { return x.post_id; }))).then(function (pr) { ((pr && pr.data) || []).forEach(function (x) { caps[x.id] = String(x.caption || x.title || '').slice(0, 70); }); });
      });
    }).then(paint, function () { body.innerHTML = '<div class="vx-empty">Could not load this list. Check your connection.</div>'; });
    sc.__act = function (a, id) {
      if (a === 'back') { openLists(); return true; }
      if (a === 'open') { openPost(id); return true; }
      if (a === 'rm') { Promise.resolve(c.from('playlist_items').delete().eq('playlist_id', listId).eq('post_id', id)).then(function (r) { if (r && r.error) throw new Error(errText(r)); items = items.filter(function (x) { return x.post_id !== id; }); paint(); }, function (e) { toast('Could not remove: ' + e.message); }); return true; }
      if (a === 'del') { if (!W.confirm('Delete this list? The videos stay on BMN.')) return true; Promise.resolve(c.from('playlists').delete().eq('id', listId)).then(function (r) { if (r && r.error) throw new Error(errText(r)); toast('Deleted'); openLists(); }, function (e) { toast('Could not delete: ' + e.message); }); return true; }
    };
  }
  setTimeout(function () { lists(); schema(); }, 3500);

  /* ---------- Tune your feed: plain-language "more of / less of" (device-side, used by the For You ranking) ---------- */
  var LESS_RX = /\b(fewer|less|no more|stop showing|stop|don'?t show|do not show|don'?t want|do not want|hide|without|not interested in|sick of|tired of|avoid|remove|skip)\b/;
  var MORE_RX = /\b(more|show me|i want|i like|i love|i'?m into|add|prefer|give me|looking for|into)\b/;
  var CUT_RX = /\b(fewer|less|no more|stop showing|stop|don'?t show|do not show|don'?t want|do not want|hide|without|not interested in|sick of|tired of|avoid|remove|skip|more|show me|i want|i like|i love|i'?m into|add|prefer|give me|looking for|into|of|videos?|posts?|content|please|to see|see|the|a|an|some|about|stuff|things|lots|really|in my feed|my feed|from|me|i|with|on)\b/g;
  function stem(w) { w = String(w || '').toLowerCase().replace(/[^a-z0-9\u00c0-\uffff]/g, ''); return w.length > 4 && /s$/.test(w) && !/ss$/.test(w) ? w.slice(0, -1) : w; }
  function toks(s, raw) { return String(s || '').toLowerCase().replace(/#/g, ' ').split(/[^a-z0-9\u00c0-\uffff]+/).map(raw ? function (w) { return w; } : stem).filter(function (w) { return w.length > 1; }); }
  /* "Show me more Nigerian comedy and fewer football videos" -> { more: ['nigerian comedy'], less: ['football'] } */
  function parseTune(text) {
    var out = { more: [], less: [] }, last = 'more';
    String(text || '').toLowerCase().replace(/\u2019/g, "'").split(/[,;.\n]+|\s+and\s+|\s+but\s+|\s+then\s+/).forEach(function (cl) {
      cl = cl.trim(); if (!cl) return;
      var pol = LESS_RX.test(cl) ? 'less' : MORE_RX.test(cl) ? 'more' : last; last = pol;
      var phrase = toks(cl.replace(CUT_RX, ' '), true).join(' ').trim();
      if (phrase.length < 2 || phrase.length > 40) return;
      if (out[pol].indexOf(phrase) < 0) out[pol].push(phrase);
    });
    return out;
  }
  function tuneData() { var d = db(); d.tune = d.tune || { more: [], less: [] }; d.tune.more = d.tune.more || []; d.tune.less = d.tune.less || []; return d.tune; }
  function addTune(text) {
    var t = tuneData(), r = parseTune(text), n = 0;
    ['more', 'less'].forEach(function (k) {
      var o = k === 'more' ? 'less' : 'more';
      r[k].forEach(function (ph) { t[o] = t[o].filter(function (x) { return x !== ph; }); if (t[k].indexOf(ph) < 0) { t[k].unshift(ph); n++; } });
      if (t[k].length > 12) t[k].length = 12;
    });
    if (n) save(); return n;
  }
  function wordHit(t, words) {
    var i, w; for (i = 0; i < words.length; i++) { w = words[i]; if (w === t) return true; if (t.length >= 5 && w.length >= 5 && (w.indexOf(t) === 0 || t.indexOf(w) === 0)) return true; }
    return false;
  }
  /* how much this video fits what the person asked for: positive = more, negative = less; 0 when nothing matches or nothing was asked */
  function tuneScore(p, u) {
    var t = tuneData(); if (!t.more.length && !t.less.length) return 0;
    var words = toks([p && p.cap, p && p.title, p && p.music, u && u.name, u && u.handle].join(' ')); if (!words.length) return 0;
    function ratio(ph) { var ts = toks(ph), hit = 0; ts.forEach(function (x) { if (wordHit(x, words)) hit++; }); return ts.length ? hit / ts.length : 0; }
    var s = 0; t.more.forEach(function (ph) { s += 0.35 * ratio(ph); }); t.less.forEach(function (ph) { s -= 0.9 * ratio(ph); });
    return Math.max(-1.2, Math.min(0.8, s));
  }
  function tuned() { try { D.dispatchEvent(new CustomEvent('bmn:feed-tuned')); } catch (_) { } }
  function openTune() {
    var sc = sheet('Tune your feed', function () {
      var t = tuneData(), chip = function (k, ph) { return '<span class="vx-row" style="display:inline-flex;width:auto;margin:4px 6px 4px 0;padding:6px 8px 6px 12px;border-radius:16px;background:rgba(255,255,255,.1)"><span class="vx-t">' + esc(ph) + '</span><button type="button" class="vx-x" style="width:24px;height:24px;font-size:14px" data-vx="rm-' + k + '" data-id="' + esc(ph) + '" aria-label="Remove ' + esc(ph) + '">\u00d7</button></span>'; };
      return '<div class="vx-sec">Tell BMN what you want in For You, in your own words.</div><div class="vx-card"><div class="vx-row"><input class="vx-in" data-vx-tune maxlength="140" placeholder="More Nigerian comedy, fewer football videos" aria-label="What do you want to see"></div></div>' +
        '<div class="vx-btns"><button type="button" data-vx="tune-add">Apply</button></div>' +
        '<div class="vx-sec">More of</div>' + (t.more.length ? '<div style="padding:0 6px">' + t.more.map(function (x) { return chip('more', x); }).join('') + '</div>' : '<div class="vx-sec" style="margin-top:0">Nothing yet</div>') +
        '<div class="vx-sec">Less of</div>' + (t.less.length ? '<div style="padding:0 6px">' + t.less.map(function (x) { return chip('less', x); }).join('') + '</div>' : '<div class="vx-sec" style="margin-top:0">Nothing yet</div>') +
        '<div class="vx-sec">It matches words in video captions and creator names. It only changes the order of For You on this device.</div>' +
        ((t.more.length || t.less.length) ? '<div class="vx-card" style="margin-top:14px"><button type="button" class="vx-row vx-danger" data-vx="tune-reset">Reset my feed</button></div>' : '');
    });
    sc.__act = function (a, id, paint) {
      var t = tuneData();
      if (a === 'tune-add') { var inp = sc.querySelector('[data-vx-tune]'), v = inp ? inp.value.trim() : ''; if (!v) { toast('Type what you want to see more or less of'); return true; } var n = addTune(v); if (!n) { toast('I could not find a topic in that. Try: more cooking, fewer news'); return true; } paint(); toast('Feed updated'); tuned(); return true; }
      if (a === 'rm-more' || a === 'rm-less') { var k = a.slice(3); t[k] = t[k].filter(function (x) { return x !== id; }); save(); paint(); tuned(); return true; }
      if (a === 'tune-reset') { t.more = []; t.less = []; save(); paint(); toast('Feed reset'); tuned(); return true; }
    };
  }

  /* ---------- Collections: your own named groups of videos (kept on this device) ---------- */
  function cols() { var d = db(); d.cols = d.cols || []; return d.cols; }
  function colOf(id) { return cols().filter(function (c) { return c.id === id; })[0]; }
  function inCol(c, b) { return c.items.some(function (x) { return x.id === b; }); }
  function newCol(title) { var c = { id: 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), title: String(title).slice(0, 60), ts: Date.now(), items: [] }; cols().unshift(c); if (cols().length > 40) cols().length = 40; save(); return c; }
  function addItem(c, p, u) { var b = base(p.id); if (inCol(c, b)) return false; c.items.unshift({ id: b, ts: Date.now(), cap: String(p.cap || '').slice(0, 100), name: (u && (u.name || u.handle)) || '' }); save(); return true; }
  function openAddCol(p, u) {
    var b = base(p.id);
    var sc = sheet('Save to collection', function () {
      var all = cols();
      return (all.length ? '<div class="vx-card">' + all.map(function (c) { var on = inCol(c, b); return '<button type="button" class="vx-row" data-vx="tog" data-id="' + esc(c.id) + '"><span class="vx-t"><strong>' + esc(c.title) + '</strong><small>' + c.items.length + (c.items.length === 1 ? ' video' : ' videos') + '</small></span><span class="vx-act">' + (on ? 'Saved \u2713' : 'Save') + '</span></button>'; }).join('') + '</div>' : '<div class="vx-empty">You have no collections yet. Make one below.</div>') +
        '<div class="vx-sec">New collection</div><div class="vx-card"><div class="vx-row"><input class="vx-in" data-vx-name maxlength="60" placeholder="Name" aria-label="Collection name"></div></div><div class="vx-btns"><button type="button" data-vx="mk">Create and save</button></div><div class="vx-sec">Collections are kept on this device.</div>';
    });
    sc.__act = function (a, id, paint) {
      if (a === 'tog') { var c = colOf(id); if (!c) return true; if (inCol(c, b)) { c.items = c.items.filter(function (x) { return x.id !== b; }); save(); toast('Removed from ' + c.title); } else { addItem(c, p, u); toast('Saved to ' + c.title); } paint(); return true; }
      if (a === 'mk') { var inp = sc.querySelector('[data-vx-name]'), name = inp ? inp.value.trim() : ''; if (!name) { toast('Give it a name first'); return true; } var c2 = newCol(name); addItem(c2, p, u); toast('Saved to ' + c2.title); paint(); return true; }
    };
  }
  function openCols() {
    var sc = sheet('Collections', function () {
      var all = cols();
      return (all.length ? '<div class="vx-card">' + all.map(function (c) { return '<button type="button" class="vx-row" data-vx="col" data-id="' + esc(c.id) + '"><span class="vx-t"><strong>' + esc(c.title) + '</strong><small>' + c.items.length + (c.items.length === 1 ? ' video' : ' videos') + '</small></span></button>'; }).join('') + '</div>' : '<div class="vx-empty">Press and hold a video, then choose Save to collection.</div>') +
        '<div class="vx-sec">New collection</div><div class="vx-card"><div class="vx-row"><input class="vx-in" data-vx-name maxlength="60" placeholder="Name" aria-label="Collection name"></div></div><div class="vx-btns"><button type="button" data-vx="mk">Create</button></div><div class="vx-sec">Collections are kept on this device.</div>';
    });
    sc.__act = function (a, id, paint) {
      if (a === 'col') { openCol(id); return true; }
      if (a === 'mk') { var inp = sc.querySelector('[data-vx-name]'), name = inp ? inp.value.trim() : ''; if (!name) { toast('Give it a name first'); return true; } newCol(name); paint(); return true; }
    };
  }
  function openCol(id) {
    var sc = sheet('Collection', function () {
      var c = colOf(id); if (!c) return '<div class="vx-empty">This collection is gone.</div>';
      return '<div class="vx-card"><button type="button" class="vx-row" data-vx="back"><span class="vx-t"><strong>\u2039 All collections</strong></span></button></div><div class="vx-sec">' + esc(c.title) + '</div>' +
        (c.items.length ? '<div class="vx-card">' + c.items.map(function (it) { return '<div class="vx-row"><button type="button" class="vx-row" style="padding:0;flex:1;min-width:0" data-vx="open" data-id="' + esc(it.id) + '"><span class="vx-t"><strong>' + esc(it.cap || 'Video') + '</strong><small>' + esc(it.name) + '</small></span></button><button type="button" class="vx-x" data-vx="rm" data-id="' + esc(it.id) + '" aria-label="Remove">\u00d7</button></div>'; }).join('') + '</div>' : '<div class="vx-empty">Empty. Press and hold a video, then choose Save to collection.</div>') +
        '<div class="vx-card" style="margin-top:14px"><button type="button" class="vx-row vx-danger" data-vx="del">Delete this collection</button></div>';
    });
    sc.__act = function (a, vid, paint) {
      var c = colOf(id);
      if (a === 'back') { openCols(); return true; }
      if (a === 'open') { openPost(vid); return true; }
      if (a === 'rm' && c) { c.items = c.items.filter(function (x) { return x.id !== vid; }); save(); paint(); return true; }
      if (a === 'del' && c) { if (!W.confirm('Delete this collection? The videos stay on BMN.')) return true; var all = cols(), i = all.indexOf(c); if (i >= 0) all.splice(i, 1); save(); toast('Deleted'); openCols(); return true; }
    };
  }

  /* ---------- quick menu items (long-press on a video) ---------- */
  function menuItems(slide, p) {
    var v = slide && slide.querySelector ? slide.querySelector('video') : null, u = (cur && cur.id === base(p.id)) ? cur.user : null, items = [];
    if (v) items.push({ label: 'Loop this video · ' + (v.loop ? 'On' : 'Off'), icon: 'repeat', fn: function () { v.loop = !v.loop; toast(v.loop ? 'Looping this video' : 'Plays once, then stops at the end'); } });
    if (v && parseChapters(p.cap).length) items.push({ label: 'Chapters \u00b7 ' + parseChapters(p.cap).length, icon: 'play', fn: function () { openChapters(slide, p); } });
    if (listsOk && me()) items.push({ label: 'Add to playlist or series', icon: 'bookmark', fn: function () { openAddTo(slide, p); } });
    if (me()) items.push({ label: 'Save to collection', icon: 'bookmark', fn: function () { openAddCol(p, u); } });
    items.push({ label: isSaved(p) ? 'Remove saved sound' : 'Save sound', icon: 'bookmark', fn: function () { toggleSound(p, u); } });
    return items;
  }


  /* ---------- publishing options: schema probe, visibility, due-post publisher ---------- */
  var schemaP = null, pubOk = false, listsOk = false, listsP = null;
  function sbc() { return W.bmnSupabase || null; }
  /* true only when the database really has posts.publish_at and posts.trial (the V1 migration was applied); never guessed */
  function schema() {
    if (schemaP) return schemaP;
    var c = sbc(); if (!c) return Promise.resolve(false);   /* not cached: the client may appear later */
    schemaP = Promise.resolve(c.from('posts').select('publish_at,trial').limit(1)).then(function (r) { return !!(r && !r.error); }, function () { return false; });
    schemaP.then(function (ok) { pubOk = !!ok; if (!ok) schemaP = null; });  /* retry next time if it was a network blip or not migrated yet */
    return schemaP;
  }
  /* scheduled posts never show in the feed; a trial post is shown to its owner and to roughly 1 in 10 viewers, stable per viewer */
  function hash(str) { var h = 2166136261; for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  function visible(p) {
    if (!p) return false;
    if (p._st === 'scheduled') return false;
    if (p._trial && p.u !== 'bmn') { var me = (W.bmnSession && W.bmnSession.user && W.bmnSession.user.id) || 'anon'; return hash(String(p.id) + '|' + me) % 10 === 0; }
    return true;
  }
  /* flips posts whose time has come (server function; harmless when it is not installed) */
  var lastDue = 0;
  function publishDue() {
    var c = sbc(); if (!c || !W.bmnSession || Date.now() - lastDue < 30000) return Promise.resolve(0);
    lastDue = Date.now();
    return schema().then(function (ok) { if (!ok) return 0; return Promise.resolve(c.rpc('bmn_publish_due_posts')).then(function (r) { return r && !r.error ? Number(r.data || 0) : 0; }, function () { return 0; }); });
  }
  W.addEventListener('online', function () { publishDue(); });
  document.addEventListener('visibilitychange', function () { if (!document.hidden) publishDue(); });
  setTimeout(function () { publishDue().then(function (n) { if (n > 0 && W.loadCommunityPosts) { try { W.loadCommunityPosts(); } catch (_) {} } }); }, 4000);

  W.BMNVX = { _reset: function () { schemaP = null; listsP = null; pubOk = false; listsOk = false; }, known: known, lists: lists, parseChapters: parseChapters, openLists: openLists, openChapters: openChapters, schema: schema, visible: visible, publishDue: publishDue, watched: watched, menuItems: menuItems, openSound: openSound, openHistory: openHistory, openSounds: openSounds, openTune: openTune, openCols: openCols, parseTune: parseTune, tuneScore: tuneScore, addTune: addTune, _db: db, _close: close };
})();
