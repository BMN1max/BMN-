/* BMN notifications: notification centre, live in-app banners, unread state, preferences and Web Push enrolment.
   Real data only: rows come from public.notifications (created by database triggers, see supabase/migrations/proposed/N1_notifications_v2.sql).
   The browser can only READ its own rows and set read / read_at. Push needs the Render API (/api/push) and a signed-in session.
   Loaded with `defer` after the Supabase client; nothing here runs for signed-out visitors except registering the API object. */
(function () {
  'use strict';
  if (window.BMNNotify) return;

  var API = function () { return String(window.BMN_API_BASE_URL || window.BMN_R2_API_URL || 'https://bmn-r2-api-2026.onrender.com').replace(/\/+$/, ''); };
  var sb = function () { return window.bmnSupabase || null; };
  var uidNow = function () { var s = window.bmnSession; return (s && s.user && s.user.id) || null; };
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var esc = function (v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var safe = function (fn, dflt) { try { return fn(); } catch (_) { return dflt; } };
  var reduceMotion = function () { return safe(function () { return matchMedia('(prefers-reduced-motion: reduce)').matches; }, false); };
  var PAGE = 40;

  var st = { uid: null, rows: [], ids: {}, actors: {}, unread: 0, loaded: false, loading: false, more: false, error: null, channel: null, poll: 0, panel: null, prefs: null, started: false, banner: null, bannerT: 0, lastSync: 0, entryReminderPending: false, entryReminderChecking: false };

  /* ------------------------------------------------------------------ copy and visuals */
  var VERB = { like: 'liked your post', repost: 'reposted your post', comment: 'commented on your post', follow: 'started following you', message: 'sent you a message' };
  var ICON = {
    like: ['#ff3b5c', '<path d="M12 20.5s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.6a4.3 4.3 0 0 1 7.5 2.7c0 5.6-7.5 10.2-7.5 10.2z" fill="currentColor"/>'],
    comment: ['#2f8bff', '<path d="M4 5h16v11H9l-5 4z" fill="currentColor"/>'],
    mention: ['#8e5cff', '<path d="M12 4a8 8 0 1 0 4.5 14.6l-1-1.6A6 6 0 1 1 18 12v1a1.6 1.6 0 0 1-3.2 0V8.5h-1.7v.7A3.4 3.4 0 1 0 13 14.6a3.3 3.3 0 0 0 5.4-1.6V12A8 8 0 0 0 12 4zm-.2 8.7a1.7 1.7 0 1 1 0-3.4 1.7 1.7 0 0 1 0 3.4z" fill="currentColor"/>'],
    follow: ['#18b26b', '<path d="M10 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm0 2c-3.3 0-6 1.8-6 4v1h12v-1c0-2.2-2.7-4-6-4zm9-6v2h2v2h-2v2h-2v-2h-2v-2h2V8z" fill="currentColor"/>'],
    repost: ['#16a6a0', '<path d="M7 7h9V4l5 4-5 4V9H7v3H5V7zm10 10H8v3l-5-4 5-4v3h9v-3h2v5z" fill="currentColor"/>'],
    message: ['#f0a020', '<path d="M3 6h18v12H3zm2 2v.5l7 4.5 7-4.5V8l-7 4.5z" fill="currentColor"/>'],
    system: ['#fe2c55', '<path d="M12 3l2.4 5.2 5.6.6-4.2 3.8 1.2 5.6L12 15.2 7 18.2l1.2-5.6L4 8.8l5.6-.6z" fill="currentColor"/>']
  };
  var svg = function (type) { var i = ICON[type] || ICON.system; return '<svg viewBox="0 0 24 24" aria-hidden="true">' + i[1] + '</svg>'; };
  var ago = function (t) {
    var m = Math.max(0, (Date.now() - new Date(t).getTime()) / 60000);
    if (m < 1) return 'now'; if (m < 60) return Math.floor(m) + 'm'; if (m < 1440) return Math.floor(m / 60) + 'h';
    if (m < 10080) return Math.floor(m / 1440) + 'd'; return new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  };
  var bucket = function (t) {
    var d = new Date(t), n = new Date(), s = function (x) { return new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime(); };
    var diff = Math.round((s(n) - s(d)) / 86400000);
    return diff <= 0 ? 'Today' : diff === 1 ? 'Yesterday' : diff < 7 ? 'This week' : 'Earlier';
  };
  var nameOf = function (id) { var a = st.actors[id]; return (a && (a.display_name || a.username)) || 'Someone'; };
  var avatarOf = function (id) { var a = st.actors[id], u = a && (a.avatar_display_url || a.avatar_url); return /^https?:\/\//i.test(u || '') ? u : ''; };

  /* ------------------------------------------------------------------ grouping (likes / reposts on one post, follows) */
  function group(rows) {
    var out = [], idx = {};
    rows.forEach(function (r) {
      var k = null;
      if (r.type === 'like' || r.type === 'repost') k = r.type + ':' + r.post_id + ':' + bucket(r.created_at);
      else if (r.type === 'follow') k = 'follow:' + bucket(r.created_at);
      if (k && idx[k] != null) { var g = out[idx[k]]; g.rows.push(r); if (r.actor_id && g.actors.indexOf(r.actor_id) < 0) g.actors.push(r.actor_id); if (!r.read) g.unread = true; return; }
      var g2 = { key: k || r.id, type: r.type, rows: [r], actors: r.actor_id ? [r.actor_id] : [], post_id: r.post_id, unread: !r.read, latest: r.created_at, bucket: bucket(r.created_at) };
      if (k) idx[k] = out.length; out.push(g2);
    });
    return out;
  }
  function groupText(g) {
    var r = g.rows[0], n = g.actors.length;
    if (g.type === 'system') { var d = r.data || {}; return '<strong>' + esc(d.title || 'BMN') + '</strong> ' + esc(r.message || ''); }
    var who = n <= 1 ? nameOf(g.actors[0]) : n === 2 ? nameOf(g.actors[0]) + ' and ' + nameOf(g.actors[1]) : nameOf(g.actors[0]) + ', ' + nameOf(g.actors[1]) + ' and ' + (n - 2) + ' other' + (n - 2 > 1 ? 's' : '');
    var what = g.type === 'mention' ? (r.comment_id ? 'mentioned you in a comment' : 'mentioned you in a post') : (VERB[g.type] || r.message || 'interacted with you');
    return '<strong>' + esc(who) + '</strong> ' + esc(what);
  }

  /* ------------------------------------------------------------------ data */
  async function fetchActors(ids) {
    var c = sb(), need = ids.filter(function (i) { return i && !st.actors[i]; });
    if (!c || !need.length) return;
    try { var r = await c.from('profiles').select('id,username,display_name,avatar_url').in('id', need.slice(0, 100)); (r.data || []).forEach(function (p) { st.actors[p.id] = p; }); } catch (_) { /* names fall back to "Someone" */ }
  }
  function setUnread(n) {
    st.unread = Math.max(0, n | 0); window.BMN_NOTIF_UNREAD = st.unread;
    safe(function () { if (navigator.setAppBadge) { if (st.unread) navigator.setAppBadge(st.unread).catch(function () {}); else navigator.clearAppBadge().catch(function () {}); } });
    renderBadges(); window.dispatchEvent(new CustomEvent('bmn:notifications-unread', { detail: { count: st.unread } }));
  }
  async function refreshCount() {
    var c = sb(), uid = st.uid; if (!c || !uid) return;
    try { var r = await c.from('notifications').select('id', { count: 'exact', head: true }).eq('user_id', uid).eq('read', false); if (!r.error && typeof r.count === 'number' && st.uid === uid) setUnread(r.count); } catch (_) { /* keep the last known count */ }
  }
  async function load(more) {
    var c = sb(), uid = st.uid; if (!c || !uid || st.loading) return;
    st.loading = true; st.error = null; render();
    try {
      var q = c.from('notifications').select('id,user_id,actor_id,type,post_id,comment_id,message,data,read,created_at').eq('user_id', uid).order('created_at', { ascending: false }).limit(PAGE + 1);
      if (more && st.rows.length) q = q.lt('created_at', st.rows[st.rows.length - 1].created_at);
      var r = await q; if (r.error) throw r.error; if (st.uid !== uid) return;
      var rows = r.data || []; st.more = rows.length > PAGE; rows = rows.slice(0, PAGE);
      await fetchActors(rows.map(function (x) { return x.actor_id; }));
      if (!more) { st.rows = []; st.ids = {}; }
      rows.forEach(function (x) { if (!st.ids[x.id]) { st.ids[x.id] = 1; st.rows.push(x); } });
      st.loaded = true;
    } catch (e) { st.error = (e && e.message) || 'Could not load notifications.'; }
    st.loading = false; render();
  }
  async function markRead(ids) {
    var c = sb(), uid = st.uid; ids = ids.filter(function (i) { var r = byId(i); return r && !r.read; }); if (!c || !uid || !ids.length) return;
    ids.forEach(function (i) { byId(i).read = true; }); setUnread(st.unread - ids.length); render();
    try { var r = await c.from('notifications').update({ read: true }).in('id', ids).eq('user_id', uid); if (r.error) throw r.error; }
    catch (_) { ids.forEach(function (i) { var x = byId(i); if (x) x.read = false; }); setUnread(st.unread + ids.length); render(); toast('Could not mark as read. Check your connection.'); }
  }
  async function markAll() {
    var c = sb(), uid = st.uid; if (!c || !uid || !st.unread) return;
    var was = st.rows.filter(function (r) { return !r.read; }), prev = st.unread;
    st.rows.forEach(function (r) { r.read = true; }); setUnread(0); render();
    try { var r = await c.rpc('bmn_mark_notifications_read'); if (r.error) throw r.error; }
    catch (_) { was.forEach(function (r) { r.read = false; }); setUnread(prev); render(); toast('Could not mark all as read.'); }
  }
  var byId = function (id) { for (var i = 0; i < st.rows.length; i++) if (st.rows[i].id === id) return st.rows[i]; return null; };
  function toast(m) { safe(function () { window.LGTT && LGTT.toast && LGTT.toast(m, 'info'); }); }

  /* ------------------------------------------------------------------ live updates */
  async function onInsert(row) {
    if (!row || row.user_id !== st.uid || st.ids[row.id]) return;
    await fetchActors([row.actor_id]);
    if (st.ids[row.id]) return;
    st.ids[row.id] = 1; st.rows.unshift({ id: row.id, user_id: row.user_id, actor_id: row.actor_id, type: row.type, post_id: row.post_id, comment_id: row.comment_id, message: row.message, data: row.data || {}, read: !!row.read, created_at: row.created_at });
    if (!row.read) setUnread(st.unread + 1);
    render(); if (!row.read) banner(row);
  }
  function onUpdate(row) {
    var r = row && byId(row.id); if (!r) { refreshCount(); return; }
    if (r.read !== !!row.read) { r.read = !!row.read; setUnread(st.unread + (r.read ? -1 : 1)); render(); }
  }
  function subscribe() {
    var c = sb(), uid = st.uid; if (!c || !uid || st.channel || !c.channel) return startPolling();
    try {
      st.channel = c.channel('bmn-notifications-' + uid)
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications', filter: 'user_id=eq.' + uid }, function (p) { onInsert(p.new); })
        .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'notifications', filter: 'user_id=eq.' + uid }, function (p) { onUpdate(p.new); })
        .subscribe(function (status) { if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') startPolling(); });
    } catch (_) { startPolling(); }
  }
  // Realtime is the fast path; this lightweight visible-page watchdog is the safety net.
  // It also catches missed Realtime events after a brief iPhone network sleep, without waiting for a channel failure.
  function startPolling() {
    if (st.poll) return;
    st.poll = setInterval(async function () {
      if (document.hidden || !st.uid) return;
      await refreshCount();
      await silentTop(st.rows[0] && st.rows[0].created_at);
    }, 15000);
  }
  function stopPolling() { if (st.poll) clearInterval(st.poll); st.poll = 0; }
  async function silentTop(since) {
    var c = sb(), uid = st.uid; if (!c || !uid) return;
    try {
      var q = c.from('notifications').select('id,user_id,actor_id,type,post_id,comment_id,message,data,read,created_at').eq('user_id', uid).order('created_at', { ascending: false }).limit(10); if (since) q = q.gt('created_at', since);
      var r = await q; if (r.error) return; var rows = (r.data || []).filter(function (x) { return !st.ids[x.id] && !x.read; }).reverse();
      for (var i = 0; i < rows.length; i++) { var x = rows[i]; await fetchActors([x.actor_id]); st.ids[x.id] = 1; st.rows.unshift(x); }
      if (rows.length) { render(); banner(rows[rows.length - 1]); }
    } catch (_) { /* next poll */ }
  }

  /* ------------------------------------------------------------------ message preview line (banner). Same labels as the inbox list. */
  function previewLine(content) {
    var t = String(content == null ? '' : content); if (!t.trim() || t.indexOf('bmn-unsent:') === 0 || t.indexOf('bmn-sys:') === 0) return '';
    if (t.indexOf('bmn-img:') === 0) return '\u{1F4F7} Photo'; if (t.indexOf('bmn-voice:') === 0) return '\u{1F3A4} Voice message';
    if (/^bmn-(share|post):/.test(t)) return '\u{1F3AC} Shared a post'; if (t.indexOf('bmn-ai:') === 0) return '\u2726 ' + t.slice(7).replace(/\s+/g, ' ').slice(0, 120);
    return t.replace(/\s+/g, ' ').slice(0, 140);
  }
  async function loadPreview(row, b) {
    if (!row || row.type !== 'message' || !row.actor_id || !b) return;
    var c = sb(), uid = st.uid; if (!c || !uid) return;
    if (!st.prefs) await loadPrefs(); if (st.prefs && st.prefs.previews === false) return;
    try {
      var r = await c.from('messages').select('content,created_at').eq('sender_id', row.actor_id).eq('recipient_id', uid).order('created_at', { ascending: false }).limit(1);
      var line = r && !r.error && r.data && r.data[0] ? previewLine(r.data[0].content) : ''; if (!line || st.banner !== b) return;
      var t = b.querySelector('.bmnn-b-txt'); if (!t) return; var pv = document.createElement('span'); pv.className = 'bmnn-b-pv'; pv.textContent = line; t.appendChild(pv);
    } catch (_) { /* no preview: the banner still names the sender */ }
  }
  /* ------------------------------------------------------------------ in-app banner (one at a time, never stacked) */
  function banner(row, reminder) {
    if (document.hidden || (st.panel && st.panel.isConnected)) return;
    var inbox = $('#bmnMsg.open, #bmnRealInbox.open'); if (row.type === 'message' && inbox) return;   // the thread itself is already on screen
    hideBanner(true);
    var b = document.createElement('div'); b.setAttribute('role', 'button'); b.tabIndex = 0; b.className = 'bmnn-banner bmn-glassy'; b.setAttribute('aria-live', 'polite');
    var g = { type: row.type, rows: [row], actors: row.actor_id ? [row.actor_id] : [] };
    b.innerHTML = '<i class="bmnn-b-sheen" aria-hidden="true"></i>' + avatarHTML(row.actor_id, row.type) + '<span class="bmnn-b-txt">' + groupText(g) + '</span><span class="bmnn-b-time">' + (reminder ? 'unread' : 'now') + '</span>';
    // same material as every other BMN glass card on iPhone (the shared engine picks these attributes up); Android keeps the light CSS glass
    if (window.__bmnGlassTier && window.__bmnGlassTier !== 'lite') { b.classList.add('bmn-surface'); b.setAttribute('data-bmn-material', 'card'); b.setAttribute('data-bmn-tone', document.documentElement.getAttribute('data-bmn-theme') === 'light' ? 'light' : 'dark'); }
    (document.getElementById('lgtt') || document.body).appendChild(b); st.banner = b;   // in the community app only #lgtt is displayed, so a body-level banner would be invisible
    loadPreview(row, b);
    var M = window.BMNMotion, moving = false;
    b.classList.add('show');
    if (M && M.drop(b)) moving = true;
    var open = function () { if (st.banner !== b) return; hideBanner(true); activate([row]); };
    var hold = function () { clearTimeout(st.bannerT); }, rearm = function () { clearTimeout(st.bannerT); st.bannerT = setTimeout(function () { hideBanner(); }, 4200); };
    if (M && M.drag) M.drag(b, { onHold: hold, onRelease: rearm, onTap: open, onDismiss: function (dy, vy) { hideBanner(false, { startY: dy, vy: vy }); } });
    else { b.addEventListener('click', open); }
    b.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } if (e.key === 'Escape') hideBanner(); });
    rearm();
  }
  function hideBanner(now, o) {
    clearTimeout(st.bannerT); var b = st.banner; if (!b) return; st.banner = null;
    var M = window.BMNMotion, gone = function () { b.remove(); };
    if (!now && M && M.lift(b, Object.assign({ finish: gone }, o || {}))) return;
    b.classList.remove('show');
    if (now || reduceMotion()) b.remove(); else setTimeout(gone, 260);
  }

  /* ------------------------------------------------------------------ navigation */
  var ID_RE = /^[A-Za-z0-9_-]{8,64}$/;
  function closeInbox() { safe(function () { window.BMNRealInbox && BMNRealInbox.close && BMNRealInbox.close(); }); }
  function route(url) {
    url = String(url || ''); if (!/^\/(?!\/|\\)/.test(url)) return false;
    var h = url.indexOf('#') >= 0 ? url.slice(url.indexOf('#')) : '', m;
    if ((m = /^#(?:reel|post)-(.+)$/.exec(h))) {
      var id = safe(function () { return decodeURIComponent(m[1]); }, ''); if (!ID_RE.test(id)) return false;
      closePanel(); closeInbox();
      if (window.LGTT && LGTT.open) { LGTT.open({ post: id }); return true; }
      location.hash = '#post-' + id; return true;
    }
    if ((m = /^#profile-(.+)$/.exec(h))) {
      var uid = safe(function () { return decodeURIComponent(m[1]); }, ''); if (!ID_RE.test(uid)) return false;
      closePanel(); closeInbox();
      if (window.LGTT && LGTT.openProfile) { LGTT.openProfile(uid); return true; }
      if (typeof window.openBMNPublicProfile === 'function') { window.openBMNPublicProfile(uid); return true; }
      return false;
    }
    if (h === '#inbox') { closePanel(); if (window.LGTT && LGTT.openInbox) LGTT.openInbox(); return true; }
    if (h === '#notifications') { open(); return true; }
    return false;
  }
  function targetFor(rows) {
    var r = rows[0];
    if (r.type === 'system') return (r.data && r.data.url) || null;
    if (r.type === 'follow') return r.actor_id ? '/#profile-' + r.actor_id : null;
    if (r.type === 'message') return '/#inbox';
    return r.post_id ? '/#reel-' + r.post_id : null;
  }
  function activate(rows) { markRead(rows.map(function (r) { return r.id; })); var t = targetFor(rows); if (t) route(t); }

  /* ------------------------------------------------------------------ panel */
  function avatarHTML(actorId, type) {
    var url = avatarOf(actorId), nm = nameOf(actorId), i = ICON[type] || ICON.system;
    var face = type === 'system' && !actorId ? '<span class="bmnn-av bmnn-av-sys" aria-hidden="true">B</span>'
      : url ? '<img class="bmnn-av" alt="" loading="lazy" decoding="async" src="' + esc(url) + '">'
      : '<span class="bmnn-av bmnn-av-ph" aria-hidden="true">' + esc((nm || '?').trim().charAt(0).toUpperCase()) + '</span>';
    return '<span class="bmnn-avwrap">' + face + '<span class="bmnn-ty" style="--c:' + i[0] + '">' + svg(type) + '</span></span>';
  }
  function itemHTML(g, i) {
    var first = g.rows[0], label = (g.unread ? 'Unread. ' : '') + groupText(g).replace(/<[^>]+>/g, '');
    return '<li><button type="button" class="bmnn-item' + (g.unread ? ' unread' : '') + '" data-g="' + i + '" aria-label="' + esc(label) + '">' +
      avatarHTML(g.actors[0], g.type) + '<span class="bmnn-txt"><span>' + groupText(g) + '</span><small>' + esc(ago(g.latest)) + '</small></span>' + (g.unread ? '<i class="bmnn-dot" aria-hidden="true"></i>' : '') + '</button></li>';
  }
  var groups = [];
  function render() {
    var p = st.panel; if (!p || !p.isConnected) { renderBadges(); return; }
    var list = $('.bmnn-list', p), all = $('[data-all]', p);
    if (all) all.disabled = !st.unread;
    if (!st.uid) { list.innerHTML = empty('Sign in to see notifications', 'Likes, comments, follows and mentions will appear here.'); return; }
    if (st.loading && !st.rows.length) { list.innerHTML = '<ul class="bmnn-skel" aria-hidden="true">' + new Array(6).join('<li><i></i><span><b></b><b></b></span></li>') + '</ul><p class="bmnn-sr" role="status">Loading notifications</p>'; return; }
    if (st.error && !st.rows.length) { list.innerHTML = empty('Could not load notifications', esc(st.error), '<button type="button" class="bmnn-btn" data-retry>Try again</button>'); return; }
    if (!st.rows.length) { list.innerHTML = empty('You are all caught up', 'When someone likes, comments, follows, reposts or mentions you, it shows up here.'); return; }
    groups = group(st.rows); var html = '', cur = '';
    groups.forEach(function (g, i) { if (g.bucket !== cur) { if (cur) html += '</ul>'; cur = g.bucket; html += '<h3 class="bmnn-h">' + esc(cur) + '</h3><ul class="bmnn-ul">'; } html += itemHTML(g, i); });
    html += '</ul>';
    if (st.more) html += '<div class="bmnn-more"><button type="button" class="bmnn-btn" data-more' + (st.loading ? ' disabled' : '') + '>' + (st.loading ? 'Loading…' : 'Load earlier') + '</button></div>';
    var sc = list.scrollTop; list.innerHTML = html; list.scrollTop = sc;
  }
  function empty(title, text, extra) {
    return '<div class="bmnn-empty"><span class="bmnn-empty-ic" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M12 22a2.5 2.5 0 0 0 2.4-1.8h-4.8A2.5 2.5 0 0 0 12 22zm7-6V11a7 7 0 0 0-5.5-6.8V3.5a1.5 1.5 0 0 0-3 0v.7A7 7 0 0 0 5 11v5l-2 2v1h18v-1z" fill="currentColor"/></svg></span><strong>' + esc(title) + '</strong><span>' + text + '</span>' + (extra || '') + '</div>';
  }
  function open() {
    var uid = uidNow(); if (uid && uid !== st.uid) start();
    mount($('#lgttStage') || document.body);
  }
  function mount(host) {
    if (st.panel && st.panel.isConnected) return;
    var p = document.createElement('div'); p.className = 'bmnn-panel'; p.setAttribute('role', 'region'); p.setAttribute('aria-label', 'Notifications');
    p.innerHTML = '<div class="bmnn-head"><button type="button" class="bmnn-back" data-back aria-label="Back">‹</button><strong>Notifications</strong><button type="button" class="bmnn-all" data-all>Mark all read</button></div><div class="bmnn-list" tabindex="-1"></div>';
    host.appendChild(p); st.panel = p; hideBanner(true);
    p.addEventListener('click', function (e) {
      if (e.target.closest('[data-back]')) return closePanel();
      if (e.target.closest('[data-all]')) return markAll();
      if (e.target.closest('[data-retry]')) return load(false);
      if (e.target.closest('[data-more]')) return load(true);
      var it = e.target.closest('[data-g]'); if (it && groups[+it.dataset.g]) activate(groups[+it.dataset.g].rows);
    });
    render(); if (!st.loaded) load(false); else { refreshCount(); silentTop(st.rows[0] && st.rows[0].created_at); }
  }
  function closePanel() { var p = st.panel; st.panel = null; if (p) p.remove(); }

  /* ------------------------------------------------------------------ unread badge on the Inbox "Activity" row */
  function renderBadges() {
    document.querySelectorAll('.bmn-act-row, .bmnn-act').forEach(function (row) {
      var b = row.querySelector('.bmnn-rowbadge');
      if (!st.unread) { if (b) b.remove(); return; }
      if (!b) { b = document.createElement('b'); b.className = 'bmnn-rowbadge'; row.appendChild(b); }
      var tx = st.unread > 99 ? '99+' : String(st.unread); if (b.textContent !== tx) { b.textContent = tx; b.setAttribute('aria-label', st.unread + ' unread'); }
    });
  }


  /* ------------------------------------------------------------------ entry point in the Messages screen (bmn-messaging.js builds #bmnMsg lazily) */
  function ensureEntry() {
    var sc = document.getElementById('bmListScroll'); if (!sc || sc.querySelector('.bmnn-act')) return;
    var b = document.createElement('button'); b.type = 'button'; b.className = 'bmnn-act';
    b.innerHTML = '<span class="bmnn-act-ic" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M12 22a2.5 2.5 0 0 0 2.4-1.8h-4.8A2.5 2.5 0 0 0 12 22zm7-6V11a7 7 0 0 0-5.5-6.8V3.5a1.5 1.5 0 0 0-3 0v.7A7 7 0 0 0 5 11v5l-2 2v1h18v-1z" fill="currentColor"/></svg></span><span class="bmnn-act-t"><strong>Notifications</strong><small>Likes, comments, mentions, follows and updates</small></span>';
    b.addEventListener('click', open);
    sc.insertBefore(b, sc.firstChild); renderBadges();
  }
  function hookInbox() {
    var R = window.BMNRealInbox; if (!R) return false; if (R.__bmnn) return true;
    var o = R.open; R.__bmnn = true;
    R.open = function () { var r = o.apply(this, arguments); try { ensureEntry(); setTimeout(ensureEntry, 0); } catch (_) {} return r; };
    return true;
  }
  (function waitInbox() { var n = 0; (function t() { if (hookInbox() || ++n > 100) return; setTimeout(t, 100); })(); })();

  /* ------------------------------------------------------------------ preferences (user_settings.notif_prefs) */
  var FLAGS = { notif: 'push', nLikes: 'likes', nComments: 'comments', nMentions: 'mentions', nReposts: 'reposts', nFollows: 'follows', nMessages: 'messages', nPreview: 'previews', nSystem: 'system' };
  async function loadPrefs() {
    var c = sb(), uid = st.uid; if (!c || !uid) return;
    try { var r = await c.from('user_settings').select('notif_prefs').eq('user_id', uid).maybeSingle(); if (!r.error && st.uid === uid) st.prefs = Object.assign({}, (r.data && r.data.notif_prefs) || {}); } catch (_) { /* defaults: everything on */ }
  }
  async function savePref(key, val) {
    var c = sb(), uid = st.uid; if (!c || !uid) return false;
    if (!st.prefs) await loadPrefs();
    var next = Object.assign({}, st.prefs || {}); next[key] = !!val;
    try { var r = await c.from('user_settings').upsert({ user_id: uid, notif_prefs: next, updated_at: new Date().toISOString() }, { onConflict: 'user_id' }); if (r.error) throw r.error; st.prefs = next; return true; }
    catch (_) { return false; }
  }
  // Called before the Alerts tab renders: show what is really stored, and what this device can really do.
  function syncFlags(settings) {
    var p = st.prefs || {};
    Object.keys(FLAGS).forEach(function (k) { if (k === 'notif') return; settings[k] = p[FLAGS[k]] !== false; });
    settings.notif = pushActive;
    return settings;
  }
  async function onToggle(key, value, el, setter) {
    if (!FLAGS[key]) return;
    if (!uidNow()) { toast('Sign in to manage notifications.'); revert(el, !value, setter); return; }
    if (key === 'notif') {
      if (value) { var r = await enablePush(); if (!r.ok) { revert(el, false, setter); toast(r.message); } else toast('Push notifications are on for this device.'); }
      else { await disablePush(); toast('Push notifications are off for this device.'); }
      return;
    }
    var ok = await savePref(FLAGS[key], value); if (!ok) { revert(el, !value, setter); toast('Could not save. Check your connection.'); }
  }
  function revert(el, val, setter) { safe(function () { if (el) el.setAttribute('aria-checked', String(val)); }); safe(function () { if (setter) setter(val); }); }

  /* ------------------------------------------------------------------ Web Push enrolment */
  var pushActive = false, pushMsg = '';
  var isIOS = function () { return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1); };
  var standalone = function () { return navigator.standalone === true || safe(function () { return matchMedia('(display-mode: standalone)').matches; }, false); };
  function support() {
    if (!('serviceWorker' in navigator)) return { ok: false, message: 'This browser cannot receive push notifications.' };
    if (isIOS() && !standalone()) return { ok: false, message: 'On iPhone and iPad, add BMN to your Home Screen first (open bmn.us.mw in Safari, Share, then Add to Home Screen), open it from there, and turn this on again. An icon added from the old address does not carry over: delete it and add the new one. iOS 16.4 or later is required.' };
    if (!('PushManager' in window) || !('Notification' in window)) return { ok: false, message: 'This browser cannot receive push notifications.' };
    return { ok: true };
  }
  async function authHeader() { var c = sb(); var s = c && (await c.auth.getSession()); var t = s && s.data && s.data.session && s.data.session.access_token; return t ? { Authorization: 'Bearer ' + t } : null; }
  async function api(path, opts) {
    var h = await authHeader(); if (!h && !(opts && opts.open)) throw new Error('Sign in first.');
    var res = await fetch(API() + '/api/push' + path, { method: (opts && opts.method) || 'GET', headers: Object.assign({ 'Content-Type': 'application/json' }, h || {}), body: opts && opts.body ? JSON.stringify(opts.body) : undefined });
    var j = null; try { j = await res.json(); } catch (_) { /* no body */ }
    if (!res.ok) { var e = new Error((j && j.error) || 'Request failed (' + res.status + ').'); e.status = res.status; throw e; }
    return j || {};
  }
  var keyBytes = function (b64) { var p = '='.repeat((4 - (b64.length % 4)) % 4), s = atob((b64 + p).replace(/-/g, '+').replace(/_/g, '/')), o = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) o[i] = s.charCodeAt(i); return o; };
  var sameKey = function (sub, bytes) { var k = sub && sub.options && sub.options.applicationServerKey; if (!k) return true; var a = new Uint8Array(k); if (a.length !== bytes.length) return false; for (var i = 0; i < a.length; i++) if (a[i] !== bytes[i]) return false; return true; };

  async function subscribeDevice(requestPermission) {
    var sup = support(); if (!sup.ok) return { ok: false, message: sup.message };
    if (!uidNow()) return { ok: false, message: 'Sign in to turn on push notifications.' };
    // Notification.requestPermission must be the first await so the browser still counts it as a tap.
    var perm = Notification.permission;
    if (perm === 'default' && requestPermission) perm = await Notification.requestPermission();
    if (perm === 'denied') return { ok: false, message: 'Notifications are blocked for BMN. Allow them in your browser or iOS Settings, then try again.' };
    if (perm !== 'granted') return { ok: false, message: 'Permission was not granted.' };
    var cfg; try { cfg = await api('/public-key', { open: true }); } catch (_) { return { ok: false, message: 'Could not reach the BMN server. Try again in a moment.' }; }
    if (!cfg.enabled || !cfg.publicKey) return { ok: false, message: 'Push notifications are not switched on at the server yet.' };
    try {
      var reg = await navigator.serviceWorker.ready, bytes = keyBytes(cfg.publicKey), sub = await reg.pushManager.getSubscription();
      if (sub && !sameKey(sub, bytes)) { await sub.unsubscribe(); sub = null; }
      if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes });
      await api('/subscribe', { method: 'POST', body: { subscription: sub.toJSON() } });
      safe(function () { localStorage.setItem('bmn-push-sync:' + uidNow(), JSON.stringify({ e: sub.endpoint, t: Date.now() })); });
      pushActive = true; return { ok: true };
    } catch (e) { return { ok: false, message: e && e.status ? e.message : 'This device could not be registered for push. ' + ((e && e.message) || '') }; }
  }
  async function enablePush() {
    var r = await subscribeDevice(true);
    if (r.ok) await savePref('push', true); else pushActive = false;
    return r;
  }
  async function disablePush() {
    pushActive = false;
    try { var reg = await navigator.serviceWorker.ready, sub = await reg.pushManager.getSubscription(); if (sub) { try { await api('/unsubscribe', { method: 'POST', body: { endpoint: sub.endpoint } }); } catch (_) { /* the server drops it on the next 410 */ } await sub.unsubscribe(); } } catch (_) { /* nothing registered */ }
    await savePref('push', false); safe(function () { localStorage.removeItem('bmn-push-sync:' + uidNow()); });
  }
  // Quietly keep an existing registration healthy: renews a rotated endpoint or a changed server key, at most every 12 hours.
  async function syncPush() {
    var uid = st.uid; if (!uid || !support().ok || Notification.permission !== 'granted') { pushActive = false; return; }
    try {
      var reg = await navigator.serviceWorker.ready, sub = await reg.pushManager.getSubscription();
      if (!sub) { pushActive = false; if (st.prefs && st.prefs.push === true) { var r = await subscribeDevice(false); pushActive = !!r.ok; } return; }   // permission already granted: renewal needs no tap
      pushActive = !!(st.prefs ? st.prefs.push !== false : true);
      var last = safe(function () { return JSON.parse(localStorage.getItem('bmn-push-sync:' + uid) || 'null'); }, null);
      if (!last || last.e !== sub.endpoint || Date.now() - last.t > 12 * 3600 * 1000) { var r2 = await subscribeDevice(false); pushActive = !!r2.ok && pushActive; }
    } catch (_) { /* try again next start */ }
  }
  /* ------------------------------------------------------------------ one gentle invitation to turn on alerts
     Most people never open Settings > Alerts, so they never get a push. After a short while in the app we ask ONCE (a real tap is
     required by the browser), never again for a week if they say "Not now", never if they turned it off themselves or blocked it. */
  var askT = 0, asked = false;
  function scheduleAsk() { clearTimeout(askT); if (asked) return; askT = setTimeout(maybeAsk, 25000); }
  function maybeAsk() {
    if (asked || document.hidden || !st.uid || !('Notification' in window)) return;
    var uid = st.uid, rec = safe(function () { return JSON.parse(localStorage.getItem('bmn-push-ask:' + uid) || 'null'); }, null) || { n: 0, t: 0 };
    if (rec.n >= 3 || Date.now() - rec.t < 7 * 864e5) return;
    if (Notification.permission !== 'default' || (st.prefs && st.prefs.push === false)) return;
    if ($('#bmnStudio.open, #bmnCam, #bmnMsg.open, #bmnRealInbox.open, .bmnn-banner')) { askT = setTimeout(maybeAsk, 20000); return; }   // never in the middle of something
    var sup = support(), needsHome = !sup.ok && isIOS() && !standalone();
    if (!sup.ok && !needsHome) return;
    asked = true; rec.n++; rec.t = Date.now(); safe(function () { localStorage.setItem('bmn-push-ask:' + uid, JSON.stringify(rec)); });
    var c = document.createElement('div'); c.className = 'bmnn-ask bmn-glassy'; c.setAttribute('role', 'dialog'); c.setAttribute('aria-label', 'Turn on notifications');
    c.innerHTML = '<i class="bmnn-b-sheen" aria-hidden="true"></i><div class="bmnn-ask-t"><strong>' + (needsHome ? 'Get alerts on your iPhone' : 'Never miss a message') + '</strong><span>' +
      (needsHome ? 'Tap Share, then Add to Home Screen, and open BMN from there. Then you can turn on alerts for messages, likes and comments.' : 'Turn on notifications so you hear about new messages, likes and comments even when BMN is closed.') +
      '</span></div><div class="bmnn-ask-b">' + (needsHome ? '' : '<button type="button" class="pri" data-a="on">Turn on</button>') + '<button type="button" data-a="no">' + (needsHome ? 'Got it' : 'Not now') + '</button></div>';
    if (window.__bmnGlassTier && window.__bmnGlassTier !== 'lite') { c.classList.add('bmn-surface'); c.setAttribute('data-bmn-material', 'card'); c.setAttribute('data-bmn-tone', document.documentElement.getAttribute('data-bmn-theme') === 'light' ? 'light' : 'dark'); }
    (document.getElementById('lgtt') || document.body).appendChild(c);
    var M = window.BMNMotion; if (M) M.enter(c, { kind: 'menu' });
    var close = function () { var f = function () { c.remove(); }; if (!(M && M.exit(c, { kind: 'menu', finish: f }))) f(); };
    c.addEventListener('click', async function (e) {
      var b = e.target.closest('button'); if (!b) return;
      if (b.dataset.a === 'on') { b.disabled = true; var r = await enablePush(); toast(r.ok ? 'Notifications are on for this device.' : (r.message || 'Could not turn on notifications.')); }
      close();
    });
  }
  // After sign-out this device must stop receiving the previous person's notifications: drop the browser subscription
  // (the push service then answers 410 and the server deletes the row).
  async function dropDeviceSubscription() {
    pushActive = false;
    try { var reg = await navigator.serviceWorker.getRegistration(); var sub = reg && await reg.pushManager.getSubscription(); if (sub) await sub.unsubscribe(); } catch (_) { /* nothing to drop */ }
  }
  async function test() {
    try { var r = await api('/test', { method: 'POST' }); toast(r.delivered ? 'Test sent. It should arrive in a few seconds.' : 'The test was not delivered.'); return r; }
    catch (e) { toast(e.status === 404 ? 'Turn on push notifications for this device first.' : (e.message || 'The test failed.')); return null; }
  }
  function statusText() {
    var sup = support();
    if (!sup.ok) return sup.message;
    if (Notification.permission === 'denied') return 'Blocked in your browser settings.';
    return pushActive ? 'On for this device.' : 'Off on this device. Turn on to get alerts when BMN is closed.';
  }

  /* ------------------------------------------------------------------ lifecycle */
  async function remindUnread() {
    var uid = st.uid, c = sb();
    if (!st.entryReminderPending || !uid || !c || document.hidden || st.entryReminderChecking) return;
    st.entryReminderChecking = true;
    try {
      var r = await c.from('notifications').select('id,user_id,actor_id,type,post_id,comment_id,message,data,read,created_at')
        .eq('user_id', uid).eq('read', false).order('created_at', { ascending: false }).limit(1);
      if (r.error) throw r.error;
      if (st.uid !== uid || document.hidden) return;
      st.entryReminderPending = false;
      var row = r.data && r.data[0];
      if (row) { st.ids[row.id] = 1; await fetchActors([row.actor_id]); if (st.uid === uid && !document.hidden) banner(row, true); }
    } catch (_) { /* keep the reminder pending; the next app return can retry */ }
    finally { st.entryReminderChecking = false; }
  }
  function start() {
    var uid = uidNow(); if (!uid || !sb()) return;
    if (st.uid === uid && st.started) return;
    reset(); st.uid = uid; st.started = true; st.entryReminderPending = true;
    refreshCount(); remindUnread(); loadPrefs().then(syncPush).then(scheduleAsk); subscribe(); startPolling();
    var pend = location.hash; if (/^#(notifications|profile-)/.test(pend)) setTimeout(function () { route('/' + pend); }, 600);
  }
  function reset() {
    stopPolling(); hideBanner(true); closePanel();
    if (st.channel) { safe(function () { sb().removeChannel(st.channel); }); st.channel = null; }
    st.rows = []; st.ids = {}; st.loaded = false; st.more = false; st.error = null; st.prefs = null; st.started = false; st.uid = null; st.entryReminderPending = false; st.entryReminderChecking = false; groups = [];
    setUnread(0);
  }
  var hooked = false;
  function hookAuth() {
    var c = sb(); if (hooked || !c || !c.auth) return false; hooked = true;
    c.auth.onAuthStateChange(function (ev, sess) {
      setTimeout(function () {
        if (sess && sess.user) { if (sess.user.id !== st.uid) start(); }
        else if (ev === 'SIGNED_OUT') { reset(); dropDeviceSubscription(); }
      }, 0);
    });
    start(); return true;
  }
  var tries = 0, boot = setInterval(function () { if (hookAuth() || ++tries > 120) clearInterval(boot); }, 500);
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden && st.uid) { st.entryReminderPending = true; refreshCount(); remindUnread(); }
  });
  if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('message', function (e) {
    var d = e.data || {};
    if (d.type === 'bmn-notification-click') { if (d.id && /^[0-9a-f-]{36}$/i.test(d.id)) markRead([d.id]); route(d.url); }
    else if (d.type === 'bmn-push-resubscribed') { safe(function () { localStorage.removeItem('bmn-push-sync:' + st.uid); }); syncPush(); }
  });
  // (no document-wide observer: the badge is rendered when the unread count changes and whenever the entry is (re)inserted)

  /* ------------------------------------------------------------------ styles */
  var css = document.createElement('style'); css.id = 'bmn-notifications-css';
  css.textContent = [
    ':root{--bmnn-bg:#000;--bmnn-fg:#f5f6fa;--bmnn-mut:rgba(245,246,250,.58);--bmnn-line:rgba(255,255,255,.09);--bmnn-unread:rgba(254,44,85,.065);--bmnn-chip:rgba(255,255,255,.1);--bmnn-ring:#000}',
    'html[data-bmn-theme="light"]{--bmnn-bg:#fff;--bmnn-fg:#11141c;--bmnn-mut:rgba(17,20,28,.58);--bmnn-line:rgba(17,20,28,.09);--bmnn-unread:rgba(254,44,85,.04);--bmnn-chip:rgba(17,20,28,.07);--bmnn-ring:#fff}',
    '.bmnn-panel{position:absolute;inset:0;z-index:46;display:flex;flex-direction:column;background:var(--bmnn-bg);color:var(--bmnn-fg);font:15px/1.35 -apple-system,BlinkMacSystemFont,"SF Pro Text",system-ui,sans-serif}',
    '.bmnn-head{display:flex;align-items:center;justify-content:space-between;min-height:56px;padding:calc(6px + env(safe-area-inset-top,0px)) 8px 6px;border-bottom:1px solid var(--bmnn-line)}',
    '.bmnn-head strong{font-size:18px;font-weight:700}',
    '.bmnn-back{width:44px;height:44px;border:0;background:none;color:inherit;font-size:32px;line-height:1;border-radius:22px;padding:0 0 4px}',
    '.bmnn-all{min-height:44px;padding:0 12px;border:0;background:none;color:#fe2c55;font-weight:600;font-size:15px;font-family:inherit;border-radius:12px}',
    '.bmnn-all:disabled{color:var(--bmnn-mut);opacity:.6}',
    '.bmnn-list{flex:1;overflow-y:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;padding-bottom:calc(110px + env(safe-area-inset-bottom,0px))}',
    '.bmnn-h{margin:0;padding:18px 16px 6px;font-size:13px;font-weight:700;letter-spacing:.02em;color:var(--bmnn-mut);text-transform:none}',
    '.bmnn-ul,.bmnn-skel{list-style:none;margin:0;padding:0}',
    '.bmnn-item{display:flex;align-items:center;gap:12px;width:100%;min-height:68px;padding:10px 16px;border:0;background:transparent;color:inherit;text-align:left;font:inherit;-webkit-tap-highlight-color:transparent;touch-action:manipulation}',
    '.bmnn-item.unread{background:var(--bmnn-unread)}',
    '.bmnn-item:active{background:var(--bmnn-chip)}',
    '.bmnn-avwrap{position:relative;flex:none;width:46px;height:46px}',
    '.bmnn-av{width:46px;height:46px;border-radius:50%;object-fit:cover;display:grid;place-items:center;background:var(--bmnn-chip)}',
    '.bmnn-av-ph{background:linear-gradient(135deg,#60a5fa,#a78bfa);color:#fff;font-weight:800;font-size:18px}',
    '.bmnn-av-sys{background:linear-gradient(135deg,#fe2c55,#ff7a45);color:#fff;font-weight:900;font-size:19px}',
    '.bmnn-ty{position:absolute;right:-4px;bottom:-4px;width:22px;height:22px;border-radius:50%;display:grid;place-items:center;background:var(--c);color:#fff;box-shadow:0 0 0 2px var(--bmnn-ring)}',
    '.bmnn-ty svg{width:13px;height:13px}',
    '.bmnn-txt{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px;overflow-wrap:anywhere}',
    '.bmnn-txt small{font-size:12.5px;color:var(--bmnn-mut)}',
    '.bmnn-dot{flex:none;width:9px;height:9px;border-radius:50%;background:#fe2c55}',
    '.bmnn-more{padding:14px 16px;display:flex;justify-content:center}',
    '.bmnn-btn{min-height:44px;padding:0 20px;border:0;border-radius:22px;background:var(--bmnn-chip);color:inherit;font-weight:600;font-size:15px;font-family:inherit}',
    '.bmnn-btn:disabled{opacity:.55}',
    '.bmnn-empty{display:flex;flex-direction:column;align-items:center;gap:8px;text-align:center;padding:72px 32px 24px}',
    '.bmnn-empty strong{font-size:18px}.bmnn-empty>span:not(.bmnn-empty-ic){color:var(--bmnn-mut);max-width:290px}',
    '.bmnn-empty-ic{width:64px;height:64px;border-radius:50%;display:grid;place-items:center;background:var(--bmnn-chip);color:var(--bmnn-mut);margin-bottom:6px}.bmnn-empty-ic svg{width:30px;height:30px}',
    '.bmnn-skel li{display:flex;align-items:center;gap:12px;padding:12px 16px}',
    '.bmnn-skel i{width:46px;height:46px;border-radius:50%;background:var(--bmnn-chip)}',
    '.bmnn-skel span{flex:1;display:flex;flex-direction:column;gap:8px}.bmnn-skel b{height:11px;border-radius:6px;background:var(--bmnn-chip);width:80%}.bmnn-skel b+b{width:40%}',
    '.bmnn-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}',
    '.bmnn-act{display:flex;align-items:center;gap:12px;width:calc(100% - 28px);margin:6px 14px 2px;padding:10px 14px;min-height:56px;border:0;border-radius:18px;background:var(--bmnn-chip);color:var(--bmnn-fg);text-align:left;font:inherit;cursor:pointer;-webkit-tap-highlight-color:transparent}',
    '.bmnn-act:active{opacity:.7}',
    '.bmnn-act-ic{display:grid;place-items:center;width:36px;height:36px;border-radius:50%;background:linear-gradient(135deg,#fe2c55,#ff6a3d);color:#fff;flex:none}.bmnn-act-ic svg{width:19px;height:19px}',
    '.bmnn-act-t{display:flex;flex-direction:column;min-width:0}.bmnn-act-t strong{font-weight:650;font-size:15px}.bmnn-act-t small{color:var(--bmnn-mut);font-size:12.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.bmnn-rowbadge{margin-left:auto;min-width:22px;height:22px;padding:0 7px;border-radius:11px;background:#fe2c55;color:#fff;font:700 12px/22px -apple-system,system-ui,sans-serif;text-align:center}',
    /* banner: iOS 26 style Liquid Glass capsule, one at a time. Position is fixed + centred with auto margins so WAAPI owns transform completely. */
    '.bmnn-banner{position:fixed;z-index:2147483000;left:12px;right:12px;margin:0 auto;top:calc(8px + env(safe-area-inset-top,0px));width:min(440px,calc(100vw - 24px));display:flex;align-items:center;gap:12px;padding:11px 16px 11px 11px;border:0;border-radius:28px;text-align:left;color:#f5f6fa;font:14px/1.3 -apple-system,BlinkMacSystemFont,system-ui,sans-serif;overflow:hidden;isolation:isolate;cursor:pointer;background:linear-gradient(180deg,rgba(60,66,84,.5),rgba(22,24,32,.62));-webkit-backdrop-filter:blur(26px) saturate(1.9) brightness(1.06);backdrop-filter:blur(26px) saturate(1.9) brightness(1.06);box-shadow:0 14px 36px rgba(0,0,0,.34),0 2px 8px rgba(0,0,0,.2),inset 0 1px 0 rgba(255,255,255,.55),inset 1px 0 0 rgba(255,255,255,.18),inset -1px 0 0 rgba(255,255,255,.1),inset 0 -1px 0 rgba(160,205,255,.28);transform:translateY(-140%);opacity:0;transition:transform .42s cubic-bezier(.2,.9,.3,1.12),opacity .2s;touch-action:none;user-select:none;-webkit-user-select:none;-webkit-tap-highlight-color:transparent;will-change:transform}',
    '.bmnn-banner.bmn-surface{background:linear-gradient(180deg,rgba(54,60,78,.62),rgba(20,22,30,.74));-webkit-backdrop-filter:blur(30px) saturate(1.9);backdrop-filter:blur(30px) saturate(1.9)}html[data-bmn-theme="light"] .bmnn-banner.bmn-surface{background:linear-gradient(180deg,rgba(255,255,255,.8),rgba(238,242,250,.74))}',
    '.bmnn-b-sheen{position:absolute;inset:0;border-radius:inherit;pointer-events:none;z-index:-1;background:linear-gradient(115deg,rgba(255,255,255,.26) 0%,rgba(255,255,255,.07) 30%,rgba(255,255,255,0) 52%),radial-gradient(120% 90% at 8% 0%,rgba(255,255,255,.22),rgba(255,255,255,0) 60%)}',
    'html[data-bmn-theme="light"] .bmnn-banner{color:#11141c;background:linear-gradient(180deg,rgba(255,255,255,.78),rgba(238,242,250,.7));box-shadow:0 14px 34px rgba(20,30,50,.2),0 2px 8px rgba(20,30,50,.1),inset 0 1px 0 rgba(255,255,255,.95),inset 0 0 0 .5px rgba(17,20,28,.08)}',
    /* lite glass (Android / low power) has no backdrop blur, so the capsule gets a denser tint to stay readable over the header */
    '.bmn-glass-lite .bmnn-banner,.bmn-glass-lite .bmnn-ask,html.bmn-fx-2 .bmnn-banner,html.bmn-fx-2 .bmnn-ask{background:linear-gradient(180deg,rgba(44,50,66,.94),rgba(22,24,32,.96))}html[data-bmn-theme="light"].bmn-glass-lite .bmnn-banner,html[data-bmn-theme="light"].bmn-glass-lite .bmnn-ask,html[data-bmn-theme="light"].bmn-fx-2 .bmnn-banner,html[data-bmn-theme="light"].bmn-fx-2 .bmnn-ask{background:linear-gradient(180deg,rgba(255,255,255,.97),rgba(240,243,250,.96))}',
    '.bmnn-banner.show{transform:none;opacity:1}',
    '.bmnn-banner .bmnn-b-pv{display:block;margin-top:2px;font-size:13.5px;font-weight:500;opacity:.82;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;animation:bmnnPv .25s ease both}@keyframes bmnnPv{from{opacity:0;transform:translateY(3px)}to{opacity:.82;transform:none}}',
    '.bmnn-banner .bmnn-avwrap,.bmnn-banner .bmnn-av{width:42px;height:42px}.bmnn-banner .bmnn-ty{--ring:0;box-shadow:none}',
    '.bmnn-b-txt{flex:1;min-width:0;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}',
    '.bmnn-b-time{flex:none;font-size:12px;opacity:.6}',
    '.bmnn-ask{position:fixed;z-index:2147482900;left:12px;right:12px;margin:0 auto;bottom:calc(92px + env(safe-area-inset-bottom,0px));width:min(440px,calc(100vw - 24px));padding:16px;border-radius:28px;color:#f5f6fa;font:14px/1.35 -apple-system,BlinkMacSystemFont,system-ui,sans-serif;overflow:hidden;isolation:isolate;background:linear-gradient(180deg,rgba(60,66,84,.55),rgba(22,24,32,.68));-webkit-backdrop-filter:blur(26px) saturate(1.9);backdrop-filter:blur(26px) saturate(1.9);box-shadow:0 18px 44px rgba(0,0,0,.4),inset 0 1px 0 rgba(255,255,255,.5),inset 0 -1px 0 rgba(160,205,255,.25)}',
    '.bmnn-ask.bmn-surface{background:linear-gradient(180deg,rgba(54,60,78,.66),rgba(20,22,30,.78));-webkit-backdrop-filter:blur(30px) saturate(1.9);backdrop-filter:blur(30px) saturate(1.9)}html[data-bmn-theme="light"] .bmnn-ask.bmn-surface{background:linear-gradient(180deg,rgba(255,255,255,.84),rgba(238,242,250,.78))}',
    '.bmnn-ask-t{display:flex;flex-direction:column;gap:4px;margin-bottom:12px}.bmnn-ask-t strong{font-size:16px;font-weight:650}.bmnn-ask-t span{opacity:.78}',
    '.bmnn-ask-b{display:flex;gap:8px;justify-content:flex-end}.bmnn-ask-b button{min-height:40px;padding:0 18px;border:0;border-radius:999px;font:600 14px/1 inherit;color:inherit;background:rgba(255,255,255,.14);cursor:pointer}.bmnn-ask-b .pri{background:#fe2c55;color:#fff}',
    'html[data-bmn-theme="light"] .bmnn-ask{color:#11141c;background:linear-gradient(180deg,rgba(255,255,255,.82),rgba(238,242,250,.74))}html[data-bmn-theme="light"] .bmnn-ask-b button{background:rgba(17,20,28,.08)}html[data-bmn-theme="light"] .bmnn-ask-b .pri{background:#fe2c55}',
    '@media (prefers-reduced-motion:reduce){.bmnn-banner{transition:opacity .15s}}',
    '@media (prefers-reduced-transparency:reduce){.bmnn-banner,.bmnn-banner.bmn-surface{background:#1b1b20;-webkit-backdrop-filter:none;backdrop-filter:none}html[data-bmn-theme="light"] .bmnn-banner{background:#fff}.bmnn-b-sheen{display:none}}'
  ].join('\n');
  document.head.appendChild(css);

  window.BMNNotify = {
    version: '1.0.0', open: open, close: closePanel, route: route, enablePush: enablePush, disablePush: disablePush, test: test,
    statusText: statusText, syncFlags: syncFlags, onToggle: onToggle, unread: function () { return st.unread; }, refresh: function () { refreshCount(); return load(false); },
    _state: st, _group: group, _banner: banner, _ask: function () { asked = false; clearTimeout(askT); maybeAsk(); }
  };
})();
