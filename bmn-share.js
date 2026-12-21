/* BMN Share, Sound and Tag people.
 *
 * - BMNShare.people()      real people (mutual follows first, then following/followers, then others loaded on this device). No demo chats.
 * - BMNShare.send(ids, o)  sends the video link to each person as a real inbox message (public.messages, the same table the Inbox uses).
 * - BMNShare.sound(post)   the Sound sheet: who made the sound, "Use this sound" (opens Create with a sound credit in the caption),
 *                          and how many videos already use it. Reusing the audio itself needs licensing and a server step, so for now
 *                          a sound is a credit + link back to the original video, not a copy of the audio file.
 * - Tag people             a "Tag people" button in the Create sheet: pick friends and their @username is added to the caption
 *                          (captions already highlight @mentions). No database change is needed for this.
 * Nothing here changes a table; it only reads profiles/posts and inserts into messages as the signed-in member.
 */
(function () {
  'use strict';
  if (window.BMNShare) return;
  var D = document;
  var SOUND_MARK = '\u266B Original sound \u00B7 @';
  /* the app hides every direct child of <body> except #lgtt while it is running, so overlays must live inside #lgtt */
  function host() { return D.getElementById('lgtt') || D.body; }
  function $(s, r) { return (r || D).querySelector(s); }
  function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function sb() { return window.bmnSupabase || null; }
  function meId() { var s = window.bmnSession; return s && s.user && s.user.id || null; }
  function toast(m, t) { try { if (window.LGTT && window.LGTT.toast) return window.LGTT.toast(m, t || 'info'); } catch (_) {} try { if (typeof window.toast === 'function') window.toast(m); } catch (_) {} }
  function signedIn(msg) {
    if (meId()) return true;
    try { if (window.requestCommunityAuth) window.requestCommunityAuth('share'); else toast(msg || 'Sign in first.'); } catch (_) {}
    return false;
  }

  /* ---------------------------------------------------------------- people */
  var cache = { t: 0, rows: null };
  async function people(force) {
    var now = Date.now();
    if (!force && cache.rows && now - cache.t < 45000) return cache.rows;
    var me = meId(), c = sb(); if (!me || !c) return [];
    var prof = window.bmnProfiles || (window.bmnProfiles = {});
    var fing = window.bmnFollowing instanceof Set ? window.bmnFollowing : new Set();
    var fers = window.bmnFollowers instanceof Set ? window.bmnFollowers : new Set();
    var ids = Array.from(new Set(Array.from(fing).concat(Array.from(fers)))).filter(function (id) { return id && id !== me; });
    var missing = ids.filter(function (id) { return !prof[id]; });
    if (missing.length) {
      try {
        var r = await c.from('profiles').select('*').in('id', missing.slice(0, 200));
        var rows0 = r.data || [];
        for (var i = 0; i < rows0.length; i++) { var p = rows0[i]; try { if ((p.avatar_url || p.cover_url) && window.bmnSignAvatars) await window.bmnSignAvatars(p); } catch (_) {} prof[p.id] = p; }
      } catch (_) {}
    }
    var mutual = ids.filter(function (id) { return fing.has(id) && fers.has(id); });
    var rest = ids.filter(function (id) { return mutual.indexOf(id) < 0; });
    var others = Object.keys(prof).filter(function (id) { return id !== me && ids.indexOf(id) < 0; }).slice(0, 40);
    function row(id, group) {
      var p = prof[id] || {}, name = p.display_name || p.username || 'Member';
      var img = p.avatar_display_url || (/^https?:/.test(p.avatar_url || '') ? p.avatar_url : '');
      return { id: id, name: name, handle: p.username || '', avatar: img, group: group };
    }
    cache = { t: now, rows: mutual.map(function (i) { return row(i, 'Friends'); }).concat(rest.map(function (i) { return row(i, 'Following & followers'); })).concat(others.map(function (i) { return row(i, 'People on BMN'); })) };
    return cache.rows;
  }

  /* ---------------------------------------------------------------- send */
  async function send(ids, o) {
    o = o || {}; var c = sb(), me = meId();
    if (!c || !me) { toast('Sign in to send videos to friends.'); return { sent: 0, failed: ids.length }; }
    var cap = String(o.caption || '').trim().slice(0, 160);
    var content = '\uD83C\uDFAC Shared a BMN video' + (cap ? ': ' + cap : '') + '\n' + o.url + (o.note ? '\n\n' + String(o.note).slice(0, 200) : '');
    var sent = 0, failed = 0;
    for (var i = 0; i < ids.length; i++) {
      try { var r = await c.from('messages').insert({ sender_id: me, recipient_id: ids[i], content: content }); if (r.error) throw r.error; sent++; }
      catch (_) { failed++; }
    }
    try { if (sent && window.BMNMessaging && window.BMNMessaging.refresh) window.BMNMessaging.refresh(); } catch (_) {}
    return { sent: sent, failed: failed };
  }

  /* ---------------------------------------------------------------- sheet */
  var css = D.createElement('style');
  css.textContent =
    '.bmn-shr-scrim{position:fixed;inset:0;z-index:2147483200;background:rgba(3,4,10,.5);display:flex;align-items:flex-end;justify-content:center;opacity:0;transition:opacity .22s ease;-webkit-tap-highlight-color:transparent}' +
    '.bmn-shr-scrim.on{opacity:1}' +
    '.bmn-shr{width:min(560px,100%);max-height:82vh;display:flex;flex-direction:column;box-sizing:border-box;padding:10px 16px calc(env(safe-area-inset-bottom,0px) + 16px);border-radius:26px 26px 0 0;color:#fff;font:500 15px/1.35 -apple-system,BlinkMacSystemFont,"SF Pro Text",Inter,system-ui,sans-serif;' +
    'background:rgb(22 24 34 / .78);-webkit-backdrop-filter:blur(26px) saturate(1.7);backdrop-filter:blur(26px) saturate(1.7);box-shadow:inset 0 1px 0 rgb(255 255 255 / .22),0 -18px 50px rgb(0 0 0 / .4);' +
    'transform:translate3d(0,40px,0);opacity:.0;transition:transform .42s cubic-bezier(.2,1.1,.3,1),opacity .22s ease}' +
    '.bmn-shr-scrim.on .bmn-shr{transform:none;opacity:1}' +
    'html[data-bmn-theme="light"] .bmn-shr{color:#10131c;background:rgb(255 255 255 / .86);box-shadow:inset 0 1px 0 #fff,0 -18px 50px rgb(20 30 60 / .22)}' +
    '.bmn-shr .grab{width:38px;height:5px;border-radius:3px;background:currentColor;opacity:.25;margin:2px auto 10px}' +
    '.bmn-shr h3{margin:0 0 2px;font-weight:700;font-size:18px;line-height:1.2}.bmn-shr .sub{margin:0 0 12px;opacity:.66;font-size:13px}' +
    '.bmn-shr .list{overflow-y:auto;-webkit-overflow-scrolling:touch;overscroll-behavior:contain;margin:0 -6px;padding:0 6px;min-height:80px}' +
    '.bmn-shr .sec{margin:12px 0 4px;font-weight:700;font-size:11px;line-height:1;letter-spacing:.08em;text-transform:uppercase;opacity:.55}' +
    '.bmn-shr .person{display:flex;align-items:center;gap:12px;width:100%;padding:8px 6px;border:0;background:none;color:inherit;text-align:left;border-radius:14px;font:inherit;cursor:pointer}' +
    '.bmn-shr .person:active{background:rgb(255 255 255 / .08)}' +
    '.bmn-shr .av{width:42px;height:42px;border-radius:50%;flex:none;display:grid;place-items:center;overflow:hidden;font-weight:700;background:linear-gradient(135deg,#58aaff,#9b6bff)}' +
    '.bmn-shr .av img{width:100%;height:100%;object-fit:cover}' +
    '.bmn-shr .nm{flex:1;min-width:0}.bmn-shr .nm b{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.bmn-shr .nm small{opacity:.6}' +
    '.bmn-shr .chk{width:24px;height:24px;border-radius:50%;border:2px solid currentColor;opacity:.4;display:grid;place-items:center;flex:none;font-size:14px;transition:transform .3s cubic-bezier(.2,1.4,.3,1),background .15s}' +
    '.bmn-shr .person.sel .chk{opacity:1;border-color:#59f1e6;background:#59f1e6;color:#06222a;transform:scale(1.1)}' +
    '.bmn-shr input[type=search]{width:100%;box-sizing:border-box;padding:11px 14px;margin:0 0 8px;border-radius:14px;border:0;font:inherit;color:inherit;background:rgb(255 255 255 / .12);outline:none}' +
    'html[data-bmn-theme="light"] .bmn-shr input[type=search]{background:rgb(20 30 60 / .07)}' +
    '.bmn-shr .btn{display:flex;align-items:center;justify-content:center;gap:8px;width:100%;box-sizing:border-box;padding:14px;margin-top:10px;border:0;border-radius:16px;font-weight:700;font-size:15px;line-height:1;font-family:inherit;color:inherit;background:rgb(255 255 255 / .12);cursor:pointer;transition:transform .3s cubic-bezier(.2,1.4,.3,1)}' +
    'html[data-bmn-theme="light"] .bmn-shr .btn{background:rgb(20 30 60 / .08)}' +
    '.bmn-shr .btn:active{transform:scale(.97)}.bmn-shr .btn.pri{background:linear-gradient(135deg,#ff4d6d,#ff8a3d);color:#fff}' +
    '.bmn-shr .btn[disabled]{opacity:.5}' +
    '.bmn-shr .empty{padding:18px 4px;opacity:.7;text-align:center}' +
    '.bmn-shr .snd{display:flex;align-items:center;gap:14px;padding:6px 0 4px}.bmn-shr .snd .disc{width:60px;height:60px;border-radius:50%;flex:none;display:grid;place-items:center;font-size:26px;background:conic-gradient(from 200deg,#ff4d6d,#ff8a3d,#9b6bff,#58aaff,#ff4d6d);box-shadow:0 8px 24px rgb(255 77 109 / .35)}' +
    '.bmn-shr .note{margin:10px 2px 0;font-size:12px;opacity:.6}' +
    '#bmnTagRowV1{display:flex;gap:8px;align-items:center;flex-wrap:wrap}#bmnTagRowV1 .lgtt-btn{justify-content:center}' +
    '@media (prefers-reduced-motion:reduce){.bmn-shr,.bmn-shr-scrim{transition:none}}';
  D.head.appendChild(css);

  function sheet(html, mount) {
    var scrim = D.createElement('div'); scrim.className = 'bmn-shr-scrim';
    scrim.innerHTML = '<section class="bmn-shr" role="dialog" aria-modal="true"><div class="grab"></div>' + html + '</section>';
    host().appendChild(scrim);
    function close() { scrim.classList.remove('on'); setTimeout(function () { scrim.remove(); }, 300); }
    scrim.addEventListener('click', function (e) { if (e.target === scrim || e.target.closest('[data-x]')) close(); });
    requestAnimationFrame(function () { requestAnimationFrame(function () { scrim.classList.add('on'); }); });
    mount && mount(scrim.firstChild, close);
    return close;
  }
  function personHTML(p, selected) {
    var ini = esc((String(p.name).trim()[0] || 'B').toUpperCase());
    return '<button type="button" class="person' + (selected ? ' sel' : '') + '" data-id="' + esc(p.id) + '" data-q="' + esc((p.name + ' ' + p.handle).toLowerCase()) + '"><span class="av">' + (p.avatar ? '<img src="' + esc(p.avatar) + '" alt="" loading="lazy" onerror="this.remove()">' : ini) + '</span><span class="nm"><b>' + esc(p.name) + '</b><small>' + (p.handle ? '@' + esc(p.handle) : '') + '</small></span><span class="chk" aria-hidden="true">' + (selected ? '\u2713' : '') + '</span></button>';
  }
  function renderList(host, rows, sel) {
    var out = '', last = '';
    rows.forEach(function (p) { if (p.group !== last) { out += '<div class="sec">' + esc(p.group) + '</div>'; last = p.group; } out += personHTML(p, sel.has(p.id)); });
    host.innerHTML = out || '<div class="empty">No one here yet. When you follow people or they follow you, they show up here.</div>';
  }
  /* shared people picker: returns when the person taps the action button */
  function picker(opts) {
    sheet('<h3>' + esc(opts.title) + '</h3><p class="sub">' + esc(opts.sub || '') + '</p><input type="search" placeholder="Search people" aria-label="Search people" autocomplete="off" enterkeyhint="search"><div class="list" data-list><div class="empty">Loading\u2026</div></div><button type="button" class="btn pri" data-go disabled>' + esc(opts.action) + '</button>', function (box, close) {
      var list = $('[data-list]', box), go = $('[data-go]', box), q = $('input', box), sel = new Set(), rows = [];
      function paint() {
        var t = q.value.trim().toLowerCase();
        var vis = t ? rows.filter(function (p) { return (p.name + ' ' + p.handle).toLowerCase().indexOf(t) >= 0; }) : rows;
        renderList(list, vis, sel);
        go.disabled = sel.size === 0; go.textContent = sel.size ? opts.action + ' (' + sel.size + ')' : opts.action;
      }
      people().then(function (r) { rows = opts.needHandle ? r.filter(function (p) { return p.handle; }) : r; paint(); });
      q.addEventListener('input', paint);
      list.addEventListener('click', function (e) { var b = e.target.closest('.person'); if (!b) return; var id = b.dataset.id; sel.has(id) ? sel.delete(id) : sel.add(id); paint(); try { if (navigator.vibrate) navigator.vibrate(8); } catch (_) {} });
      go.addEventListener('click', async function () {
        var chosen = rows.filter(function (p) { return sel.has(p.id); }); go.disabled = true;
        try { await opts.onDone(chosen); } finally { close(); }
      });
    });
  }

  /* ---------------------------------------------------------------- Share to friends */
  function shareToFriends(post, url) {
    if (!signedIn('Sign in to send videos to your friends.')) return;
    picker({
      title: 'Send to friends', sub: 'They get it in their BMN inbox.', action: 'Send',
      onDone: async function (chosen) {
        var r = await send(chosen.map(function (p) { return p.id; }), { caption: post.cap, url: url });
        if (r.sent && !r.failed) toast('Sent to ' + r.sent + (r.sent === 1 ? ' friend' : ' friends'), 'send');
        else if (r.sent) toast('Sent to ' + r.sent + ', ' + r.failed + ' could not be sent', 'info');
        else toast('Could not send. Check your connection and try again.', 'info');
      }
    });
  }

  /* ---------------------------------------------------------------- Sound */
  function soundTag(handle) { return SOUND_MARK + String(handle || '').replace(/^@/, ''); }
  async function soundCount(handle) {
    var c = sb(); if (!c || !handle) return null;
    try {
      var pat = '%' + soundTag(handle).replace(/[\\%_]/g, function (m) { return '\\' + m; }) + '%';
      var r = await c.from('posts').select('id', { count: 'exact', head: true }).ilike('content', pat);
      return r.error ? null : (r.count || 0);
    } catch (_) { return null; }
  }
  function openCreateWithSound(handle) {
    try { if (typeof window.bmnShowCreateComposer === 'function') window.bmnShowCreateComposer(); else if (window.LGTT && window.LGTT.openCreate) window.LGTT.openCreate(); } catch (_) {}
    var tries = 0, t = setInterval(function () {
      tries++; var cap = $('#bmnOverlayCaptionV17');
      if (cap) { clearInterval(t); if (cap.value.indexOf(SOUND_MARK) < 0) { cap.value = (cap.value ? cap.value.trim() + '\n' : '') + soundTag(handle) + ' '; cap.dispatchEvent(new Event('input', { bubbles: true })); } try { cap.focus(); } catch (_) {} }
      else if (tries > 30) clearInterval(t);
    }, 100);
  }
  function soundSheet(post) {
    var handle = String(post.handle || '').replace(/^@/, '') || 'creator';
    sheet('<h3>Original sound</h3><div class="snd"><div class="disc" aria-hidden="true">\u266B</div><div class="nm"><b>Original sound \u00B7 @' + esc(handle) + '</b><small data-count>Checking\u2026</small></div></div>' +
      '<button type="button" class="btn pri" data-use>Use this sound</button><button type="button" class="btn" data-x>Close</button>' +
      '<p class="note">Your new video credits @' + esc(handle) + ' as the sound\u2019s owner. The audio itself is not copied yet: that needs sound licensing, which comes later. To use the real audio today, record it with your own video.</p>', function (box, close) {
      soundCount(handle).then(function (n) { var el = $('[data-count]', box); if (el) el.textContent = n == null ? 'Made by @' + handle : (n === 0 ? 'No videos use this sound yet' : n + (n === 1 ? ' video uses' : ' videos use') + ' this sound'); });
      $('[data-use]', box).addEventListener('click', function () {
        if (!signedIn('Sign in to create a video with this sound.')) { close(); return; }
        close(); setTimeout(function () { openCreateWithSound(handle); }, 260);
      });
    });
  }

  /* ---------------------------------------------------------------- Tag people (Create sheet) */
  function enhanceCreate() {
    var cap = $('#bmnOverlayCaptionV17'); if (!cap || $('#bmnTagRowV1')) return;
    var row = D.createElement('div'); row.id = 'bmnTagRowV1';
    row.innerHTML = '<button type="button" class="lgtt-btn lgtt-pill" id="bmnTagBtnV1" aria-label="Tag people in this video">@ Tag people</button><span id="bmnTagNoteV1" style="font-size:12px;opacity:.7" role="status"></span>';
    cap.insertAdjacentElement('afterend', row);
    $('#bmnTagBtnV1').addEventListener('click', function () {
      if (!signedIn('Sign in to tag people.')) return;
      picker({
        title: 'Tag people', sub: 'Their @name is added to your caption so everyone can see who is in the video.', action: 'Add tags', needHandle: true,
        onDone: async function (chosen) {
          var add = chosen.map(function (p) { return '@' + p.handle; }).filter(function (t) { return cap.value.indexOf(t + ' ') < 0 && !new RegExp(t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(\\s|$)').test(cap.value); });
          if (add.length) { cap.value = (cap.value && !/\s$/.test(cap.value) ? cap.value + ' ' : cap.value) + add.join(' ') + ' '; cap.dispatchEvent(new Event('input', { bubbles: true })); }
          var n = $('#bmnTagNoteV1'); if (n) n.textContent = add.length ? 'Tagged ' + add.length + (add.length === 1 ? ' person' : ' people') : 'Already tagged';
        }
      });
    });
  }
  var raf = 0;
  new MutationObserver(function () { if (raf) return; raf = requestAnimationFrame(function () { raf = 0; enhanceCreate(); }); }).observe(D.documentElement, { childList: true, subtree: true });

  window.BMNShare = { people: people, send: send, toFriends: shareToFriends, sound: soundSheet, soundTag: soundTag, _picker: picker };
})();
