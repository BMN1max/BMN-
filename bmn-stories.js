/* BMN Stories: 24-hour photo / video / text stories on the real tables that already exist in Supabase (bmn_stories, bmn_story_views).
 *  - Your own story: a "Your story" bubble at the top of the Inbox with a + to add one, and a ring on your own profile picture.
 *  - Other people's stories appear in their bubbles (gradient ring = new, grey = seen) and on their profile picture. You can watch and like them; you can never post to someone else's story.
 *  - Viewer: segmented progress, tap right/left, hold to pause, swipe down to close, sound on videos, "Seen by" for your own.
 *  - Likes use public.bmn_story_likes (proposed migration; until it is applied the heart is simply not shown). Nothing else needs a database change.
 * Real data only: no demo stories. Everything the member sees is filtered by the database's own row-level security. */
(function () {
  'use strict';
  if (window.BMNStories) return;
  var W = window, D = document, MAX_VIDEO_S = 60, IMG_MS = 5000, CAP = 150;
  var sb = function () { return W.bmnSupabase || null; };
  var meId = function () { return (W.bmnSession && W.bmnSession.user && W.bmnSession.user.id) || null; };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var toast = function (m, i) { try { W.LGTT && W.LGTT.toast && W.LGTT.toast(m, i || 'info'); } catch (_) {} };
  var reduce = function () { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (_) { return false; } };
  var BG = { sunset: 'linear-gradient(160deg,#ff9a3c,#ff2d78 60%,#7d2cff)', ocean: 'linear-gradient(160deg,#00c6ff,#0072ff 55%,#4b2cff)', forest: 'linear-gradient(160deg,#42e695,#3bb2b8 60%,#1b4d8f)', berry: 'linear-gradient(160deg,#ff5ea8,#b01fff 60%,#3a1fff)', night: 'linear-gradient(160deg,#1b2735,#090a0f)', gold: 'linear-gradient(160deg,#f7971e,#ffd200 55%,#ff6a00)' };
  var S = { items: [], users: [], prof: {}, seen: {}, likes: {}, likeCount: {}, blocked: {}, loaded: false, loading: null, caps: { stories: null, likes: null }, at: 0 };

  var isMissing = function (e) { var c = e && (e.code || e.status), m = String(e && e.message || ''); return c === '42P01' || c === 'PGRST205' || c === 404 || /does not exist|schema cache|could not find the (table|function)/i.test(m); };
  var ago = function (t) { var m = Math.max(0, (Date.now() - new Date(t).getTime()) / 60000); if (m < 1) return 'now'; if (m < 60) return Math.floor(m) + 'm'; return Math.floor(m / 60) + 'h'; };
  var initials = function (p) { var n = String(p && (p.display_name || p.username) || '?').trim(); return (n[0] || '?').toUpperCase(); };
  var nameOf = function (id) { var p = S.prof[id]; return id === meId() ? 'Your story' : (p && (p.display_name || p.username)) || 'Someone'; };
  async function url(ref) { try { if (W.resolveStorageUrl) return await W.resolveStorageUrl(ref); } catch (_) {} return /^(https?:|data:|blob:)/.test(ref) ? ref : ''; }

  /* ---------------------------------------------------------------- data */
  async function load(force) {
    var c = sb(), me = meId(); if (!c || !me) { S.items = []; S.users = []; S.loaded = false; return; }
    if (S.loading) return S.loading; if (!force && S.loaded && Date.now() - S.at < 20000) return;
    S.loading = (async function () {
      try {
        var r = await c.from('bmn_stories').select('id,user_id,kind,media_ref,text_body,background,caption,audience,created_at,expires_at').gt('expires_at', new Date().toISOString()).order('created_at', { ascending: true }).limit(400);
        if (r.error) { if (isMissing(r.error)) S.caps.stories = false; throw r.error; }
        S.caps.stories = true;
        try { var b = await c.from('user_blocks').select('target_id').eq('user_id', me).eq('kind', 'block'); S.blocked = {}; (b.data || []).forEach(function (x) { S.blocked[x.target_id] = 1; }); } catch (_) {}
        S.items = (r.data || []).filter(function (s) { return !S.blocked[s.user_id]; });
        var ids = S.items.map(function (s) { return s.id; }), uids = Array.from(new Set(S.items.map(function (s) { return s.user_id; }).concat([me])));
        var jobs = [c.from('profiles').select('id,username,display_name,avatar_url').in('id', uids).then(function (p) { (p.data || []).forEach(function (x) { S.prof[x.id] = x; }); })];
        if (ids.length) {
          jobs.push(c.from('bmn_story_views').select('story_id').eq('viewer_id', me).in('story_id', ids).then(function (v) { S.seen = {}; (v.data || []).forEach(function (x) { S.seen[x.story_id] = 1; }); }));
          jobs.push(c.from('bmn_story_likes').select('story_id').eq('user_id', me).in('story_id', ids).then(function (l) { if (l.error) { S.caps.likes = isMissing(l.error) ? false : S.caps.likes; return; } S.caps.likes = true; S.likes = {}; (l.data || []).forEach(function (x) { S.likes[x.story_id] = 1; }); }));
        } else if (S.caps.likes == null) jobs.push(c.from('bmn_story_likes').select('story_id', { head: true, count: 'exact' }).limit(1).then(function (l) { S.caps.likes = !(l.error && isMissing(l.error)); }));
        await Promise.all(jobs.map(function (j) { return Promise.resolve(j).catch(function () {}); }));
        group(); S.loaded = true; S.at = Date.now();
      } catch (_) { /* keep what we had; the row still shows "Your story" */ }
      finally { S.loading = null; paint(); }
    })();
    return S.loading;
  }
  function group() {
    var by = {}; S.items.forEach(function (s) { (by[s.user_id] = by[s.user_id] || []).push(s); });
    var me = meId(), us = Object.keys(by).map(function (u) { var it = by[u], un = it.filter(function (s) { return !S.seen[s.id]; }); return { uid: u, items: it, unseen: un.length, latest: it[it.length - 1].created_at }; });
    us.sort(function (a, b) { if (a.uid === me) return -1; if (b.uid === me) return 1; if (!!a.unseen !== !!b.unseen) return a.unseen ? -1 : 1; return new Date(b.latest) - new Date(a.latest); });
    S.users = us;
  }
  var mine = function () { return S.users.filter(function (u) { return u.uid === meId(); })[0] || null; };
  var userStories = function (uid) { return S.users.filter(function (u) { return u.uid === uid; })[0] || null; };

  /* ---------------------------------------------------------------- the bubbles (inbox, launch bar) and profile ring */
  function avatarInner(uid) { var p = S.prof[uid] || {}, u = /^https?:\/\//i.test(p.avatar_url || '') ? p.avatar_url : ''; return u ? '<img src="' + esc(u) + '" alt="" loading="lazy" decoding="async" draggable="false">' : '<b>' + esc(initials(p)) + '</b>'; }
  function bubble(uid, st) {
    var me = uid === meId(), ring = !st || !st.items.length ? 'none' : st.unseen ? 'new' : 'seen';
    return '<button type="button" class="bms-item" data-bms-u="' + esc(uid) + '" aria-label="' + esc(me ? (st && st.items.length ? 'Your story' : 'Add to your story') : nameOf(uid) + ' story' + (st && st.unseen ? ', new' : '')) + '"><span class="bms-ring ' + ring + '"><span class="bms-av">' + avatarInner(uid) + '</span>' + (me ? '<span class="bms-plus" data-bms-add="1" role="button" aria-label="Add to your story">+</span>' : '') + '</span><span class="bms-nm">' + esc(me ? 'Your story' : String(nameOf(uid)).split(' ')[0].slice(0, 12)) + '</span></button>';
  }
  function rowHTML() {
    var me = meId(); if (!me) return '';
    var h = bubble(me, mine()); S.users.forEach(function (u) { if (u.uid !== me) h += bubble(u.uid, u); });
    if (S.caps.stories === false) h += '<span class="bms-note">Stories need a one-time update</span>';
    return h;
  }
  function fill(box) { var h = rowHTML(); if (box.__bmsHtml !== h || (h && !box.querySelector('.bms-item'))) { box.__bmsHtml = h; box.dataset.bms = '1'; box.innerHTML = h; } }
  function paint() {
    if (!meId()) return;
    // 1. real inbox (bmn-messaging.js)
    var sc = D.getElementById('bmListScroll');
    if (sc) { var row = D.getElementById('bmsInboxRow'); if (!row) { row = D.createElement('div'); row.id = 'bmsInboxRow'; row.className = 'bms-row'; row.setAttribute('role', 'list'); row.setAttribute('aria-label', 'Stories'); sc.insertBefore(row, sc.firstChild); } else if (sc.firstChild !== row) sc.insertBefore(row, sc.firstChild); fill(row); }
    // 2. the app's own story bars (they used to show demo people)
    D.querySelectorAll('#lgtt .lgtt-stories, #lgttLaunchStories').forEach(function (b) { b.classList.add('bms-row'); fill(b); });
    paintProfile();
  }
  function paintProfile() {
    var head = D.getElementById('lgttProfHead'); if (!head) return;
    if (!head.__bmsObs) { head.__bmsObs = true; try { new MutationObserver(function () { paintProfile(); }).observe(head, { childList: true }); } catch (_) {} } var wrap = head.querySelector('.lgtt-avatar-wrap'); if (!wrap) return;
    var pid = W.LGTT && W.LGTT.profileId && W.LGTT.profileId(), isMe = pid === meId() || pid === 'me' || !!head.querySelector('[data-act="edit-profile"]'), uid = isMe ? meId() : pid, st = uid && userStories(uid);
    wrap.classList.toggle('bms-has', !!(st && st.items.length)); wrap.classList.toggle('bms-seen', !!(st && st.items.length && !st.unseen)); wrap.dataset.bmsU = st && st.items.length ? uid : '';
    var plus = wrap.querySelector('.bms-prof-plus');
    if (isMe && !plus) { plus = D.createElement('span'); plus.className = 'bms-prof-plus'; plus.setAttribute('role', 'button'); plus.setAttribute('aria-label', 'Add to your story'); plus.dataset.bmsAdd = '1'; plus.textContent = '+'; wrap.appendChild(plus); }
    if (!isMe && plus) plus.remove();
  }

  /* ---------------------------------------------------------------- viewer */
  var V = null;
  function ensureView() {
    if (V && V.root.isConnected) return V; var root = D.createElement('div'); root.id = 'bmsView'; root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true'); root.setAttribute('aria-label', 'Story');
    root.innerHTML = '<div class="bsv-stage"></div><div class="bsv-bars"></div><div class="bsv-top"><span class="bsv-av"></span><span class="bsv-who"><b></b><small></small></span><button type="button" class="bsv-x" data-bsv="close" aria-label="Close">\u2715</button></div><div class="bsv-cap"></div><div class="bsv-foot"></div>';
    (D.getElementById('lgtt') || D.body).appendChild(root);
    V = { root: root, stage: root.querySelector('.bsv-stage'), bars: root.querySelector('.bsv-bars'), who: root.querySelector('.bsv-who'), av: root.querySelector('.bsv-av'), cap: root.querySelector('.bsv-cap'), foot: root.querySelector('.bsv-foot'), list: [], ui: 0, si: 0, raf: 0, t0: 0, dur: IMG_MS, el: 0, paused: false, hold: false, media: null, token: 0, open: false };
    wire(V); return V;
  }
  function wire(v) {
    var d = null, holdT = 0;
    v.root.addEventListener('click', function (e) {
      var b = e.target.closest('[data-bsv]'); if (!b) return; var a = b.dataset.bsv;
      if (a === 'close') close(); else if (a === 'like') like(); else if (a === 'del') del(); else if (a === 'seen') seenBy(); else if (a === 'add') { close(); compose(); }
    });
    v.stage.addEventListener('pointerdown', function (e) { d = { x: e.clientX, y: e.clientY, t: Date.now(), dy: 0, id: e.pointerId }; clearTimeout(holdT); holdT = setTimeout(function () { v.hold = true; pause(true); }, 220); });
    v.stage.addEventListener('pointermove', function (e) { if (!d || e.pointerId !== d.id) return; d.dy = e.clientY - d.y; d.dx = e.clientX - d.x; if (Math.abs(d.dx) > 14 && Math.abs(d.dx) > Math.abs(d.dy)) { clearTimeout(holdT); if (v.hold) { v.hold = false; pause(false); } } if (d.dy > 14) { clearTimeout(holdT); v.hold = true; v.root.style.transform = 'translateY(' + Math.max(0, d.dy) + 'px) scale(' + (1 - Math.min(.12, d.dy / 2400)) + ')'; v.root.style.transition = 'none'; } });
    var end = function (e) {
      if (!d || (e && e.pointerId !== d.id)) return; clearTimeout(holdT); var x = d; d = null; v.root.style.transition = ''; v.root.style.transform = '';
      if (x.dy > 120) { v.hold = false; return close(); }
      if (Math.abs(x.dx || 0) > 70 && Math.abs(x.dx) > Math.abs(x.dy) * 1.4) { v.hold = false; pause(false); return x.dx < 0 ? nextUser() : prevUser(); }
      var held = v.hold; v.hold = false; if (held) { pause(false); return; }
      var w = v.root.clientWidth || innerWidth; if (x.x < w * .33) prev(); else next();
    };
    v.stage.addEventListener('pointerup', end); v.stage.addEventListener('pointercancel', function () { if (d) { clearTimeout(holdT); d = null; v.hold = false; v.root.style.transform = ''; pause(false); } });
    v.foot.addEventListener('input', function (e) { var i = e.target.closest && e.target.closest('.bsv-in'); if (i) { var b = v.foot.querySelector('.bsv-send'); if (b) b.disabled = !i.value.trim(); } });
    v.foot.addEventListener('focusin', function (e) { if (e.target.closest && e.target.closest('.bsv-in')) { v.typing = true; pause(true); } });
    v.foot.addEventListener('focusout', function (e) { if (e.target.closest && e.target.closest('.bsv-in')) { v.typing = false; if (!v.hold) pause(false); } });
    v.foot.addEventListener('submit', function (e) { e.preventDefault(); var i = v.foot.querySelector('.bsv-in'); if (i && i.value.trim()) sendReply(i.value); });
    v.foot.addEventListener('click', function (e) { var q = e.target.closest('[data-bsv-q]'); if (q) { e.preventDefault(); sendReply('', q.getAttribute('data-bsv-q')); } });
    D.addEventListener('keydown', function (e) { if (!v.open) return; if (e.key === 'Escape') close(); else if (e.key === 'ArrowRight') next(); else if (e.key === 'ArrowLeft') prev(); });
  }
  function order() { var me = meId(); return S.users.filter(function (u) { return u.items.length; }); }
  async function open(uid) {
    if (!meId()) return; await load(); var list = order(), ui = list.findIndex(function (u) { return u.uid === uid; });
    if (ui < 0) { if (uid === meId()) return compose(); return toast('No new stories', 'info'); }
    var v = ensureView(); v.list = list; v.ui = ui; var st = list[ui], first = st.items.findIndex(function (s) { return !S.seen[s.id]; }); v.si = first < 0 ? 0 : first;
    v.open = true; v.root.classList.add('on'); try { D.body.style.overflow = 'hidden'; } catch (_) {}
    show();
  }
  function cur() { var v = V; return v && v.list[v.ui] ? { st: v.list[v.ui], s: v.list[v.ui].items[v.si] } : null; }
  async function show() {
    var v = V, c = cur(); if (!c) return close(); var s = c.s, st = c.st, tok = ++v.token, me = meId();
    cancelAnimationFrame(v.raf); v.el = 0; v.paused = false; if (v.media && v.media.pause) { try { v.media.pause(); } catch (_) {} } v.media = null;
    v.av.innerHTML = avatarInner(st.uid); v.who.querySelector('b').textContent = st.uid === me ? 'Your story' : nameOf(st.uid); v.who.querySelector('small').textContent = ago(s.created_at);
    v.bars.innerHTML = st.items.map(function (x, i) { return '<i><u style="width:' + (i < v.si ? 100 : 0) + '%"></u></i>'; }).join('');
    v.cap.textContent = s.kind === 'text' ? '' : (s.caption || ''); v.cap.style.display = s.kind !== 'text' && s.caption ? '' : 'none';
    foot(s, st.uid === me);
    v.stage.innerHTML = ''; v.dur = IMG_MS;
    if (s.kind === 'text') { v.stage.innerHTML = '<div class="bsv-text" style="background:' + (BG[s.background] || BG.sunset) + '"><p></p></div>'; v.stage.querySelector('p').textContent = s.text_body || ''; start(); }
    else {
      var u = await url(s.media_ref); if (tok !== v.token) return;
      if (!u) { v.stage.innerHTML = '<div class="bsv-text" style="background:' + BG.night + '"><p>This story could not be loaded.</p></div>'; start(); }
      else if (s.kind === 'video') {
        var el = D.createElement('video'); el.src = u; el.playsInline = true; el.setAttribute('playsinline', ''); el.preload = 'auto'; el.className = 'bsv-media'; v.stage.appendChild(el); v.media = el;
        el.addEventListener('loadedmetadata', function () { if (tok === v.token && isFinite(el.duration)) v.dur = Math.min(MAX_VIDEO_S, Math.max(2, el.duration)) * 1000; });
        el.addEventListener('ended', function () { if (tok === v.token) next(); }); el.addEventListener('error', function () { if (tok === v.token) { v.dur = 2500; } });
        var go = function () { var p = el.play(); if (p && p.catch) p.catch(function () { el.muted = true; el.play().catch(function () {}); }); };
        el.addEventListener('canplay', function once() { el.removeEventListener('canplay', once); if (tok === v.token) { go(); start(); } });
        setTimeout(function () { if (tok === v.token && !v.raf) start(); }, 4000);
      } else {
        var im = D.createElement('img'); im.className = 'bsv-media'; im.alt = ''; im.draggable = false; im.decoding = 'async';
        im.onload = im.onerror = function () { if (tok === v.token && !v.raf) start(); }; im.src = u; v.stage.appendChild(im); setTimeout(function () { if (tok === v.token && !v.raf) start(); }, 3000);
      }
    }
    if (st.uid !== me) markSeen(s);
  }
  function start() {
    var v = V; if (!v) return; var tok = v.token, t0 = performance.now(), base = 0;
    var loop = function (now) {
      if (!v.open || tok !== v.token) return;
      if (v.paused || (v.media && v.media.readyState < 3 && v.media.currentTime === 0 && !v.media.ended)) { t0 = now - base; v.raf = requestAnimationFrame(loop); return; }
      var el = v.media && isFinite(v.media.duration) && v.media.duration ? v.media.currentTime * 1000 : now - t0; base = el;
      var p = Math.min(1, el / v.dur), bar = v.bars.children[v.si]; if (bar) bar.firstChild.style.width = (p * 100) + '%';
      if (p >= 1) { v.raf = 0; return next(); } v.raf = requestAnimationFrame(loop);
    };
    cancelAnimationFrame(v.raf); v.raf = requestAnimationFrame(loop);
  }
  function pause(on) { var v = V; if (!v) return; v.paused = !!on; if (v.media) { try { on ? v.media.pause() : v.media.play().catch(function () {}); } catch (_) {} } v.root.classList.toggle('held', !!on); }
  function next() { var v = V; if (!v) return; var st = v.list[v.ui]; if (v.si < st.items.length - 1) { v.si++; return show(); } if (v.ui < v.list.length - 1) { v.ui++; v.si = 0; return show(); } close(); }
  function prev() { var v = V; if (!v) return; if (v.si > 0) { v.si--; return show(); } if (v.ui > 0) { v.ui--; v.si = v.list[v.ui].items.length - 1; return show(); } v.si = 0; show(); }
  function nextUser() { var v = V; if (!v) return; if (v.ui < v.list.length - 1) { v.ui++; v.si = 0; return show(); } close(); }
  function prevUser() { var v = V; if (!v) return; if (v.ui > 0) { v.ui--; v.si = 0; return show(); } v.si = 0; show(); }
  /* A story reply is a real message to the owner of the story (same table the Inbox reads), so it shows up in their Messages. */
  async function reply(text, emoji) {
    var c = sb(), me = meId(), x = cur(); if (!c || !me || !x || x.s.user_id === me) return false;
    text = String(text || '').trim().slice(0, 500); if (!text && !emoji) return false;
    var content = emoji ? emoji + ' Reacted to your story' : '\u21A9\uFE0F Replied to your story\n' + text;
    var row = { sender_id: me, recipient_id: x.s.user_id, content: content, metadata: { story_reply: { story_id: x.s.id, kind: x.s.kind } } };
    var r = await c.from('messages').insert(row);
    if (r.error) r = await c.from('messages').insert({ sender_id: me, recipient_id: x.s.user_id, content: content });
    if (r.error) throw r.error;
    try { if (W.BMNMessaging && W.BMNMessaging.refresh) W.BMNMessaging.refresh(); } catch (_) {}
    return true;
  }
  async function sendReply(text, emoji) {
    var v = V, inp = v && v.foot.querySelector('.bsv-in'), btn = v && v.foot.querySelector('.bsv-send');
    if (btn) btn.disabled = true;
    try { var ok = await reply(text, emoji); if (ok) { if (inp) { inp.value = ''; inp.blur(); } toast(emoji ? 'Reaction sent' : 'Reply sent', 'send'); } }
    catch (_) { toast('Could not send. This person may not accept messages from you yet.'); if (btn && inp && inp.value.trim()) btn.disabled = false; }
  }
  function close() {
    var v = V; if (!v || !v.open) return; v.open = false; v.token++; cancelAnimationFrame(v.raf); v.raf = 0; if (v.media) { try { v.media.pause(); } catch (_) {} v.media = null; }
    v.root.classList.remove('on'); v.stage.innerHTML = ''; try { D.body.style.removeProperty('overflow'); } catch (_) {} group(); paint();
  }
  async function markSeen(s) {
    if (S.seen[s.id]) return; S.seen[s.id] = 1; var c = sb(), me = meId(); if (!c || !me) return;
    try { await c.from('bmn_story_views').upsert({ story_id: s.id, viewer_id: me }, { onConflict: 'story_id,viewer_id', ignoreDuplicates: true }); } catch (_) {}
  }
  function foot(s, own) {
    var v = V, h = '';
    if (own) h = '<button type="button" class="bsv-btn" data-bsv="seen" id="bsvSeen">\u{1F441} <span>Seen by \u2026</span></button><span class="bsv-sp"></span><button type="button" class="bsv-btn" data-bsv="add" aria-label="Add another story">+ Add</button><button type="button" class="bsv-btn" data-bsv="del" aria-label="Delete this story">Delete</button>';
    else {
      h = '<form class="bsv-reply" data-bsv-form autocomplete="off"><div class="bsv-quick" role="group" aria-label="Quick reactions">' + ['\u2764\uFE0F', '\u{1F602}', '\u{1F62E}', '\u{1F622}', '\u{1F525}', '\u{1F44F}'].map(function (e) { return '<button type="button" data-bsv-q="' + e + '" aria-label="Send ' + e + '">' + e + '</button>'; }).join('') + '</div>' +
        '<div class="bsv-line"><input type="text" class="bsv-in" maxlength="500" enterkeyhint="send" placeholder="Reply to ' + esc(nameOf(s.user_id)) + '\u2026" aria-label="Reply to this story"><button type="submit" class="bsv-send" aria-label="Send reply" disabled>Send</button></div></form>';
      if (S.caps.likes !== false) h += '<button type="button" class="bsv-heart' + (S.likes[s.id] ? ' on' : '') + '" data-bsv="like" aria-pressed="' + !!S.likes[s.id] + '" aria-label="Like this story">' + HEART + '</button>';
    }
    v.foot.innerHTML = h; if (own) loadSeenCount(s);
  }
  var HEART = '<svg viewBox="0 0 24 24" width="30" height="30" aria-hidden="true"><path d="M12 20.5s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.6a4.3 4.3 0 0 1 7.5 2.7c0 5.6-7.5 10.2-7.5 10.2z"/></svg>';
  async function loadSeenCount(s) {
    var c = sb(); if (!c) return;
    try { var r = await c.from('bmn_story_views').select('viewer_id', { count: 'exact', head: true }).eq('story_id', s.id); var n = r.count || 0, el = D.querySelector('#bsvSeen span'); if (el && cur() && cur().s.id === s.id) el.textContent = n === 1 ? 'Seen by 1 person' : 'Seen by ' + n + ' people'; } catch (_) {}
  }
  async function like() {
    var c = sb(), me = meId(), x = cur(); if (!c || !me || !x) return; var id = x.s.id, was = !!S.likes[id], btn = V.foot.querySelector('.bsv-heart');
    S.likes[id] = was ? 0 : 1; if (btn) { btn.classList.toggle('on', !was); btn.setAttribute('aria-pressed', String(!was)); }
    try {
      var r = was ? await c.from('bmn_story_likes').delete().eq('story_id', id).eq('user_id', me) : await c.from('bmn_story_likes').insert({ story_id: id, user_id: me });
      if (r.error && !(r.error.code === '23505')) throw r.error;
    } catch (e) { S.likes[id] = was ? 1 : 0; if (btn) { btn.classList.toggle('on', was); btn.setAttribute('aria-pressed', String(was)); } if (isMissing(e)) { S.caps.likes = false; foot(x.s, false); toast('Story likes need a one-time update.'); } else toast('Could not save your like. Check your connection.'); }
  }
  async function seenBy() {
    var c = sb(), x = cur(); if (!c || !x || typeof W.bmnSheet !== 'function') return; pause(true);
    var r = await c.from('bmn_story_views').select('viewer_id,viewed_at').eq('story_id', x.s.id).order('viewed_at', { ascending: false }).limit(100), rows = r.data || [], ids = rows.map(function (y) { return y.viewer_id; }).filter(function (i) { return !S.prof[i]; });
    if (ids.length) { var p = await c.from('profiles').select('id,username,display_name,avatar_url').in('id', ids); (p.data || []).forEach(function (q) { S.prof[q.id] = q; }); }
    var likes = {}; if (S.caps.likes) { try { var l = await c.from('bmn_story_likes').select('user_id').eq('story_id', x.s.id); (l.data || []).forEach(function (q) { likes[q.user_id] = 1; }); } catch (_) {} }
    W.bmnSheet('<h2>Seen by ' + rows.length + '</h2>' + (rows.length ? '<div class="bms-seenlist">' + rows.map(function (y) { var p = S.prof[y.viewer_id] || {}; return '<div class="bms-seenrow"><span class="bms-av sm">' + avatarInner(y.viewer_id) + '</span><span><b>' + esc(p.display_name || p.username || 'Someone') + '</b><small>' + ago(y.viewed_at) + '</small></span>' + (likes[y.viewer_id] ? '<span class="bms-lk">\u2665</span>' : '') + '</div>'; }).join('') + '</div>' : '<p class="bms-empty">No one has seen this yet.</p>'), function () {});
    var t = setInterval(function () { if (!D.querySelector('.bmn-sh.open')) { clearInterval(t); if (V && V.open) pause(false); } }, 400);
  }
  async function del() {
    var x = cur(), c = sb(); if (!x || !c || typeof W.bmnSheet !== 'function') return; pause(true);
    W.bmnSheet('<h2>Delete this story?</h2><p class="bms-empty">It will disappear for everyone right away.</p><button type="button" class="bms-btn danger" id="bmsDelGo">Delete story</button><button type="button" class="bms-btn" id="bmsDelNo">Keep it</button>', function (root) {
      var done = function () { try { W.bmnCloseSheet && W.bmnCloseSheet(); } catch (_) {} };
      root.querySelector('#bmsDelNo').onclick = function () { done(); pause(false); };
      root.querySelector('#bmsDelGo').onclick = async function () {
        var r = await c.from('bmn_stories').delete().eq('id', x.s.id).eq('user_id', meId()); done();
        if (r.error) { toast('Could not delete. Try again.'); return pause(false); }
        S.items = S.items.filter(function (s) { return s.id !== x.s.id; }); group(); toast('Story deleted', 'check');
        var st = x.st; st.items = st.items.filter(function (s) { return s.id !== x.s.id; });
        if (!st.items.length) { V.list = order(); if (!V.list.length) return close(); V.ui = Math.min(V.ui, V.list.length - 1); V.si = 0; } else V.si = Math.min(V.si, st.items.length - 1);
        paint(); pause(false); show();
      };
    });
  }

  /* ---------------------------------------------------------------- composer (only for your own story) */
  function compose() {
    if (!meId()) { try { W.requestCommunityAuth && W.requestCommunityAuth('story'); } catch (_) {} return; }
    if (S.caps.stories === false) return toast('Stories need a one-time update first.');
    if (typeof W.bmnSheet !== 'function') return;
    var st = { file: null, kind: 'photo', bg: 'sunset', busy: false, dur: 0 };
    W.bmnSheet('<h2>Add to your story</h2><div class="bms-tabs"><button type="button" class="on" data-t="media">Photo or video</button><button type="button" data-t="text">Text</button></div>'
      + '<div id="bmsMedia"><button type="button" class="bms-pick" id="bmsPick">Choose from your library</button><div id="bmsPrev" class="bms-prev" hidden></div></div>'
      + '<div id="bmsTextBox" hidden><div class="bms-tprev" id="bmsTprev"><textarea id="bmsText" maxlength="140" placeholder="Type something\u2026" aria-label="Story text"></textarea></div><div class="bms-bgs" id="bmsBgs">' + Object.keys(BG).map(function (k, i) { return '<button type="button" class="' + (i ? '' : 'on') + '" data-bg="' + k + '" style="background:' + BG[k] + '" aria-label="' + k + '"></button>'; }).join('') + '</div></div>'
      + '<input id="bmsCaption" class="bms-in" maxlength="' + CAP + '" placeholder="Add a caption (optional)" aria-label="Caption">'
      + '<label class="bms-lab" for="bmsAud">Who can see it</label><select id="bmsAud" class="bms-in"><option value="followers">My followers</option><option value="public">Everyone</option><option value="private">Only me</option></select>'
      + '<div class="bms-msg" id="bmsMsg" role="status" aria-live="polite"></div><button type="button" class="bms-btn pri" id="bmsGo" disabled>Share to your story</button>', function (root) {
        var $ = function (q) { return root.querySelector(q); }, msg = function (t) { $('#bmsMsg').textContent = t || ''; };
        var sync = function () { var ok = st.kind === 'text' ? !!$('#bmsText').value.trim() : !!st.file; $('#bmsGo').disabled = !ok || st.busy; };
        root.querySelectorAll('.bms-tabs button').forEach(function (b) { b.onclick = function () { root.querySelectorAll('.bms-tabs button').forEach(function (x) { x.classList.toggle('on', x === b); }); var t = b.dataset.t === 'text'; st.kind = t ? 'text' : (st.file ? (st.file.type.indexOf('video/') === 0 ? 'video' : 'photo') : 'photo'); $('#bmsMedia').hidden = t; $('#bmsTextBox').hidden = !t; $('#bmsCaption').hidden = t; msg(''); sync(); }; });
        $('#bmsText').addEventListener('input', sync);
        $('#bmsBgs').addEventListener('click', function (e) { var b = e.target.closest('[data-bg]'); if (!b) return; st.bg = b.dataset.bg; root.querySelectorAll('#bmsBgs button').forEach(function (x) { x.classList.toggle('on', x === b); }); $('#bmsTprev').style.background = BG[st.bg]; });
        $('#bmsTprev').style.background = BG[st.bg];
        $('#bmsPick').onclick = function () {
          var inp = D.createElement('input'); inp.type = 'file'; inp.accept = 'image/*,video/*'; inp.style.display = 'none'; root.appendChild(inp);
          inp.onchange = async function () {
            var f = inp.files && inp.files[0]; inp.remove(); if (!f) return;
            var isV = /^video\//.test(f.type), isI = /^image\//.test(f.type); if (!isV && !isI) return msg('Choose a photo or a video.');
            var max = W.bmnMaxUploadBytes ? W.bmnMaxUploadBytes(f, isV ? 'posts' : 'stories') : 200 * 1048576; if (f.size > max) return msg('That file is too large.');
            var u = URL.createObjectURL(f), prev = $('#bmsPrev'); prev.hidden = false;
            if (isV) {
              var vv = D.createElement('video'); vv.src = u; vv.muted = true; vv.playsInline = true; vv.setAttribute('playsinline', ''); vv.controls = false; vv.loop = true; prev.innerHTML = ''; prev.appendChild(vv); vv.play().catch(function () {});
              var ok = await new Promise(function (res) { vv.onloadedmetadata = function () { res(isFinite(vv.duration) ? vv.duration : 0); }; vv.onerror = function () { res(-1); }; setTimeout(function () { res(0); }, 4000); });
              if (ok < 0) { st.file = null; prev.hidden = true; sync(); return msg('That video cannot be played here. Try another.'); }
              if (ok > MAX_VIDEO_S + 0.5) { st.file = null; prev.hidden = true; sync(); return msg('Stories can be up to ' + MAX_VIDEO_S + ' seconds. Trim the video first.'); }
              st.dur = ok;
            } else { prev.innerHTML = '<img alt="" src="' + u + '">'; }
            st.file = f; st.kind = isV ? 'video' : 'photo'; msg(''); sync();
          };
          inp.click();
        };
        $('#bmsGo').onclick = async function () {
          if (st.busy) return; st.busy = true; sync(); var c = sb(), me = meId(), btn = $('#bmsGo'); btn.textContent = 'Sharing\u2026'; msg('');
          try {
            var row = { user_id: me, kind: st.kind, audience: $('#bmsAud').value };
            if (st.kind === 'text') { row.text_body = $('#bmsText').value.trim().slice(0, 140); row.background = st.bg; }
            else {
              if (!W.uploadCommunityFile) throw new Error('Uploads are not ready yet. Try again in a moment.');
              row.media_ref = await W.uploadCommunityFile(st.file, st.kind === 'video' ? 'posts' : 'stories', function (p) { try { var n = typeof p === 'number' ? p : p && p.pct; if (n >= 0) btn.textContent = 'Uploading ' + Math.round(n > 1 ? n : n * 100) + '%'; } catch (_) {} });
              if (!row.media_ref) throw new Error('The upload did not finish. Try again.');
              var cap = $('#bmsCaption').value.trim().slice(0, CAP); if (cap) row.caption = cap;
            }
            var r = await c.from('bmn_stories').insert(row); if (r.error) throw r.error;
            try { W.bmnCloseSheet && W.bmnCloseSheet(); } catch (_) {} toast('Added to your story', 'check'); await load(true);
          } catch (e) { msg(isMissing(e) ? 'Stories need a one-time update first.' : (e && e.message) || 'Could not share your story. Try again.'); st.busy = false; btn.textContent = 'Share to your story'; sync(); }
        };
      });
  }

  /* ---------------------------------------------------------------- clicks + look */
  D.addEventListener('click', function (e) {
    var add = e.target.closest('[data-bms-add]'); if (add && (add.closest('.bms-row') || add.closest('#lgttProfHead'))) { e.preventDefault(); e.stopPropagation(); compose(); return; }
    var it = e.target.closest('.bms-row [data-bms-u]'); if (it) { e.preventDefault(); e.stopPropagation(); var u = it.dataset.bmsU; return open(u); }
    var av = e.target.closest('#lgttProfHead .lgtt-avatar-wrap.bms-has'); if (av && av.dataset.bmsU) { e.preventDefault(); e.stopPropagation(); open(av.dataset.bmsU); }
  }, true);
  var CSS = '#bmListScroll>.bms-row,#bmsInboxRow{flex:0 0 auto!important;min-height:92px;width:100%;box-sizing:border-box;position:relative;z-index:1}.bms-row{display:flex;flex:0 0 auto;gap:14px;overflow-x:auto;padding:6px 14px 10px;scrollbar-width:none;-webkit-overflow-scrolling:touch}.bms-row::-webkit-scrollbar{display:none}'
    + '.bms-item{flex:0 0 auto;width:68px;display:flex;flex-direction:column;align-items:center;gap:5px;background:none;border:0;color:inherit;font:inherit;padding:0;cursor:pointer;-webkit-tap-highlight-color:transparent}.bms-item:active{transform:scale(.94)}'
    + '.bms-ring{position:relative;width:64px;height:64px;border-radius:50%;padding:3px;box-sizing:border-box;display:block;background:rgba(255,255,255,.16)}.bms-ring.new{background:conic-gradient(from 210deg,#00e5ff,#7d5cff,#ff2d78,#ffb04a,#00e5ff)}.bms-ring.seen{background:rgba(255,255,255,.34)}.bms-ring.none{background:transparent;box-shadow:inset 0 0 0 1.5px rgba(255,255,255,.28)}'
    + '.bms-av{display:grid;place-items:center;width:100%;height:100%;border-radius:50%;overflow:hidden;border:3px solid #0b0c12;background:linear-gradient(145deg,#2a2f45,#141623);box-sizing:border-box;font-weight:800}.bms-av img{width:100%;height:100%;object-fit:cover}.bms-av.sm{width:40px;height:40px;border-width:0}'
    + 'html[data-bmn-theme="light"] .bms-av{border-color:#fff;background:#e7e9f3;color:#12141c}html[data-bmn-theme="light"] .bms-ring.seen{background:rgba(20,30,70,.22)}html[data-bmn-theme="light"] .bms-ring.none{box-shadow:inset 0 0 0 1.5px rgba(20,30,70,.25)}'
    + '.bms-plus,.bms-prof-plus{position:absolute;right:-2px;bottom:-2px;width:22px;height:22px;border-radius:50%;display:grid;place-items:center;background:linear-gradient(180deg,#ff5a78,#e0173f);color:#fff;font-weight:800;font-size:16px;line-height:1;border:2px solid #0b0c12;cursor:pointer;z-index:3}html[data-bmn-theme="light"] .bms-plus,html[data-bmn-theme="light"] .bms-prof-plus{border-color:#fff}'
    + '.bms-nm{font-size:11.5px;max-width:68px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;opacity:.9}.bms-note{align-self:center;font-size:12px;opacity:.6;padding-right:8px;white-space:nowrap}'
    + '.lgtt-avatar-wrap.bms-has{position:relative}.lgtt-avatar-wrap.bms-has::after{content:"";position:absolute;inset:-5px;border-radius:50%;padding:3px;box-sizing:border-box;pointer-events:none;background:conic-gradient(from 210deg,#00e5ff,#7d5cff,#ff2d78,#ffb04a,#00e5ff);-webkit-mask:linear-gradient(#000 0 0) content-box,linear-gradient(#000 0 0);-webkit-mask-composite:xor;mask-composite:exclude;z-index:2}.lgtt-avatar-wrap.bms-has.bms-seen::after{background:rgba(255,255,255,.4)}.lgtt-avatar-wrap.bms-has{cursor:pointer}'
    + '.bms-prof-plus{right:2px;bottom:2px;width:26px;height:26px}'
    + '#bmsView{position:fixed;inset:0;z-index:2147483200;background:#000;color:#fff;display:none;touch-action:none;user-select:none;-webkit-user-select:none;font:15px/1.4 -apple-system,BlinkMacSystemFont,"SF Pro Text",Inter,system-ui,sans-serif}#bmsView.on{display:block;animation:bsvIn .28s cubic-bezier(.16,1,.3,1) both}@keyframes bsvIn{from{opacity:0;transform:scale(.96)}to{opacity:1;transform:none}}'
    + 'html.bmn-community-app body>#bmsView.on{display:block!important;visibility:visible!important;pointer-events:auto!important;opacity:1!important}'
    + '#bmsView .bsv-stage{position:absolute;inset:0;display:grid;place-items:center;background:#000}#bmsView .bsv-media{width:100%;height:100%;object-fit:contain;display:block;-webkit-user-drag:none;pointer-events:none}'
    + '#bmsView .bsv-text{width:100%;height:100%;display:grid;place-items:center;padding:40px 28px}#bmsView .bsv-text p{margin:0;font-size:30px;line-height:1.2;font-weight:800;text-align:center;letter-spacing:-.02em;word-break:break-word;text-shadow:0 2px 18px rgba(0,0,0,.25)}'
    + '#bmsView .bsv-bars{position:absolute;left:10px;right:10px;top:calc(env(safe-area-inset-top,0px) + 8px);display:flex;gap:4px;z-index:3}#bmsView .bsv-bars i{flex:1;height:3px;border-radius:3px;background:rgba(255,255,255,.34);overflow:hidden}#bmsView .bsv-bars u{display:block;height:100%;background:#fff;border-radius:3px}'
    + '#bmsView .bsv-top{position:absolute;left:12px;right:12px;top:calc(env(safe-area-inset-top,0px) + 20px);display:flex;align-items:center;gap:10px;z-index:3;text-shadow:0 1px 8px rgba(0,0,0,.5)}#bmsView .bsv-av{width:38px;height:38px;border-radius:50%;overflow:hidden;display:grid;place-items:center;background:#222;font-weight:800}#bmsView .bsv-av img{width:100%;height:100%;object-fit:cover}'
    + '#bmsView .bsv-who{flex:1;min-width:0;display:flex;flex-direction:column}#bmsView .bsv-who small{opacity:.8;font-size:12px}#bmsView .bsv-x{width:40px;height:40px;border-radius:50%;border:0;background:rgba(0,0,0,.35);color:#fff;font-size:18px;cursor:pointer;-webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px)}'
    + '#bmsView .bsv-cap{position:absolute;left:0;right:0;bottom:calc(env(safe-area-inset-bottom,0px) + 82px);padding:0 22px;text-align:center;font-size:16px;font-weight:600;text-shadow:0 1px 10px rgba(0,0,0,.7);z-index:3;pointer-events:none}'
    + '#bmsView .bsv-foot{position:absolute;left:0;right:0;bottom:0;display:flex;align-items:center;gap:10px;padding:14px 16px calc(env(safe-area-inset-bottom,0px) + 16px);z-index:3;background:linear-gradient(0deg,rgba(0,0,0,.55),transparent)}#bmsView .bsv-sp{flex:1}'
    + '#bmsView .bsv-btn{min-height:44px;padding:0 16px;border-radius:999px;border:1px solid rgba(255,255,255,.3);background:rgba(255,255,255,.14);color:#fff;font:inherit;font-weight:650;cursor:pointer;-webkit-backdrop-filter:blur(14px);backdrop-filter:blur(14px)}'
    + '#bmsView .bsv-heart{width:52px;height:52px;border-radius:50%;border:1px solid rgba(255,255,255,.3);background:rgba(255,255,255,.14);color:#fff;display:grid;place-items:center;cursor:pointer;-webkit-backdrop-filter:blur(14px);backdrop-filter:blur(14px);transition:transform .35s cubic-bezier(.2,1.6,.4,1)}#bmsView .bsv-heart svg{fill:none;stroke:#fff;stroke-width:2}#bmsView .bsv-heart.on{color:#ff3b5c;transform:scale(1.08)}#bmsView .bsv-heart.on svg{fill:#ff3b5c;stroke:#ff3b5c}#bmsView .bsv-heart:active{transform:scale(.88)}'
    + '.bms-tabs{display:flex;gap:8px;margin:0 0 12px}.bms-tabs button{flex:1;min-height:42px;border-radius:999px;border:1px solid rgba(128,128,128,.35);background:transparent;color:inherit;font:inherit;font-weight:650}.bms-tabs button.on{background:linear-gradient(180deg,#ff5a78,#e0173f);color:#fff;border-color:transparent}'
    + '.bms-pick,.bms-btn{display:block;width:100%;min-height:50px;margin:0 0 10px;border-radius:999px;border:1px solid rgba(128,128,128,.35);background:rgba(128,128,128,.14);color:inherit;font:inherit;font-weight:700;cursor:pointer}.bms-btn.pri{background:linear-gradient(180deg,#ff5a78,#e0173f);color:#fff;border-color:transparent}.bms-btn.pri:disabled{opacity:.45}.bms-btn.danger{background:#e0173f;color:#fff;border-color:transparent}'
    + '.bms-prev{margin:0 0 12px;border-radius:18px;overflow:hidden;max-height:260px;background:#000;display:grid;place-items:center}.bms-prev img,.bms-prev video{max-width:100%;max-height:260px;display:block}'
    + '.bms-tprev{border-radius:18px;min-height:190px;display:grid;place-items:center;padding:16px;margin:0 0 10px}.bms-tprev textarea{width:100%;min-height:130px;background:transparent;border:0;outline:0;resize:none;color:#fff;font:800 26px/1.2 inherit;text-align:center;text-shadow:0 2px 14px rgba(0,0,0,.25)}.bms-tprev textarea::placeholder{color:rgba(255,255,255,.7)}'
    + '.bms-bgs{display:flex;gap:10px;margin:0 0 12px}.bms-bgs button{width:34px;height:34px;border-radius:50%;border:2px solid transparent}.bms-bgs button.on{border-color:#fff;box-shadow:0 0 0 2px rgba(128,128,128,.6)}'
    + '.bms-in{width:100%;box-sizing:border-box;min-height:46px;margin:0 0 10px;padding:0 14px;border-radius:14px;border:1px solid rgba(128,128,128,.35);background:rgba(128,128,128,.12);color:inherit;font:inherit}.bms-lab{display:block;font-size:12px;font-weight:700;opacity:.7;margin:2px 4px 6px}.bms-msg{min-height:20px;margin:0 2px 8px;font-size:14px;font-weight:600;color:#e0173f}'
    + '.bms-seenlist{max-height:48vh;overflow:auto}.bms-seenrow{display:flex;align-items:center;gap:12px;padding:8px 2px}.bms-seenrow span:nth-child(2){flex:1;display:flex;flex-direction:column}.bms-seenrow small{opacity:.65}.bms-lk{color:#ff3b5c;font-size:20px}.bms-empty{opacity:.75;margin:6px 2px 16px}'
    + '#bmsView .bsv-reply{flex:1;min-width:0;display:grid;gap:8px}#bmsView .bsv-quick{display:flex;justify-content:space-between;gap:4px}#bmsView .bsv-quick button{flex:1;border:0;background:none;font-size:26px;line-height:1;padding:4px 0;cursor:pointer;transition:transform .2s cubic-bezier(.34,1.56,.64,1)}#bmsView .bsv-quick button:active{transform:scale(1.35)}#bmsView .bsv-line{display:flex;gap:8px;align-items:center;border:1px solid rgba(255,255,255,.4);border-radius:26px;padding:4px 4px 4px 16px;background:rgba(0,0,0,.28);-webkit-backdrop-filter:blur(14px);backdrop-filter:blur(14px)}#bmsView .bsv-in{flex:1;min-width:0;border:0;outline:0;background:none;color:#fff;font:inherit;font-size:16px;padding:9px 0}#bmsView .bsv-in::placeholder{color:rgba(255,255,255,.7)}#bmsView .bsv-send{border:0;border-radius:20px;padding:9px 16px;font:inherit;font-weight:700;background:#fff;color:#111;cursor:pointer}#bmsView .bsv-send:disabled{opacity:.35}'
    + '@media(prefers-reduced-motion:reduce){#bmsView.on{animation:none}#bmsView .bsv-heart{transition:none}}';
  (function () { var s = D.createElement('style'); s.id = 'bmnStoriesCss'; s.textContent = CSS; D.head.appendChild(s); })();

  /* ---------------------------------------------------------------- start */
  var started = false;
  function boot() {
    if (started) return; started = true;
    var tick = function () { if (meId()) { load(); paint(); } };
    setInterval(function () { if (!D.hidden && meId()) { paint(); if (Date.now() - S.at > 60000) load(true); } }, 1500);
    W.addEventListener('focus', tick); D.addEventListener('visibilitychange', function () { if (!D.hidden) tick(); });
    var n = 0, iv = setInterval(function () { var c = sb(); if (!c) { if (++n > 200) clearInterval(iv); return; } clearInterval(iv); try { c.auth.onAuthStateChange(function (ev, sess) { if (sess && sess.user) { S.at = 0; load(true); } else { S.items = []; S.users = []; S.loaded = false; S.seen = {}; S.likes = {}; D.querySelectorAll('.bms-row').forEach(function (b) { b.innerHTML = ''; b.__bmsHtml = ''; }); } }); } catch (_) {} tick(); }, 250);
  }
  if (D.readyState === 'loading') D.addEventListener('DOMContentLoaded', boot); else boot();
  W.__bmnStoriesStepBack = function () { if (V && V.open) { close(); return true; } return false; };   /* browser Back / edge swipe (bmn-backguard.js) */
  W.BMNStories = { open: open, compose: compose, close: close, refresh: function () { return load(true); }, _state: S };
})();
