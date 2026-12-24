/* BMN settings sync + profile extras.
   1) Privacy choices (private account, suggest, activity status, downloads, who can comment, who can message) are stored on the account
      in public.user_settings, so they follow you to every device. "Who can message me" is enforced for everyone by the database already.
   2) Shop on profile: shown by default, can be removed and added back (Settings -> Account -> Shop & links). Stored in profiles.show_shop.
   3) Profile links (up to 5) stored in profiles.profile_links, shown under the bio.
   Items 2-3 need the two additive columns in supabase/migrations/20261222_profile_shop_links.sql. Until that migration is applied the
   module notices the missing columns and the app behaves exactly as before (Shop button shown, no links) - nothing breaks. */
(function () {
  'use strict';
  if (window.BMNSettingsSync) return;
  var D = document, W = window, ready = false, uid = null, xcache = {}, mine = { show_shop: true, links: [], cols: null };
  function sb() { return W.bmnSupabase || null; }
  function me() { var s = W.bmnSession; return s && s.user && s.user.id || null; }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function toast(m, k) { try { W.LGTT && W.LGTT.toast && W.LGTT.toast(m, k || 'info'); } catch (_) { } }

  /* UI value <-> database value. The database reads followers/nobody for who_can_message (bmn_msg_mode). */
  var TO_DB = { everyone: 'everyone', friends: 'followers', none: 'nobody' };
  function fromDb(v) { v = String(v || 'everyone').toLowerCase(); return /^(followers|following|friends)$/.test(v) ? 'friends' : /^(nobody|none|no_one)$/.test(v) ? 'none' : 'everyone'; }
  var MAP = {
    private: { col: 'private_account', def: false },
    suggest: { col: 'suggest_account', def: true },
    activity: { col: 'show_activity_status', def: true },
    downloads: { col: 'allow_downloads', def: true },
    whoComment: { col: 'allow_comments', def: 'everyone', to: function (v) { return TO_DB[v] || 'everyone'; }, from: fromDb },
    whoMessage: { col: 'who_can_message', def: 'everyone', to: function (v) { return TO_DB[v] || 'everyone'; }, from: fromDb }
  };
  var COLS = Object.keys(MAP).map(function (k) { return MAP[k].col; }).join(',');

  async function pull() {
    var c = sb(), id = me(); if (!c || !id) return false;
    uid = id;
    try {
      var r = await c.from('user_settings').select(COLS).eq('user_id', id).maybeSingle();
      if (r.error) return false;
      var row = r.data || {};   /* no row yet = the database treats you as the defaults, so the screen shows the same */
      Object.keys(MAP).forEach(function (k) {
        var m = MAP[k], v = row[m.col] == null ? m.def : row[m.col];
        W.LGTT && W.LGTT.setSetting && W.LGTT.setSetting(k, m.from ? m.from(v) : !!v);
      });
      return true;
    } catch (_) { return false; }
  }
  var pending = {}, pt = 0;
  function push(key, value) {
    var m = MAP[key]; if (!m) return;
    pending[m.col] = m.to ? m.to(value) : !!value;
    clearTimeout(pt); pt = setTimeout(flush, 350);
  }
  async function flush() {
    var c = sb(), id = me(); if (!c || !id || !Object.keys(pending).length) return;
    var patch = pending; pending = {}; patch.user_id = id; patch.updated_at = new Date().toISOString();
    try {
      var r = await c.from('user_settings').upsert(patch, { onConflict: 'user_id' });
      if (r.error) { toast('Could not save that choice. Check your connection and try again.', 'error'); }
    } catch (_) { toast('Could not save that choice. Check your connection and try again.', 'error'); }
  }

  /* ---- profile extras (profiles.show_shop, profiles.profile_links) ---- */
  function missingCol(e) { return e && (e.code === '42703' || e.code === 'PGRST204' || /column .* does not exist|schema cache/i.test(e.message || '')); }
  function cleanLinks(a) {
    var out = []; (Array.isArray(a) ? a : []).forEach(function (l) {
      if (!l || out.length >= 5) return; var u = String(l.url || '').trim(), t = String(l.title || '').trim().slice(0, 40);
      if (!u) return; if (!/^https?:\/\//i.test(u)) u = 'https://' + u; try { var x = new URL(u); if (!/^https?:$/.test(x.protocol) || !/\./.test(x.hostname)) return; u = x.href; } catch (_) { return; }
      out.push({ title: t || u.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '').slice(0, 40), url: u });
    }); return out;
  }
  async function pullMine() {
    var c = sb(), id = me(); if (!c || !id) return;
    try {
      var r = await c.from('profiles').select('id,show_shop,profile_links').eq('id', id).maybeSingle();
      if (r.error) { mine.cols = !missingCol(r.error) ? mine.cols : false; return; }
      mine.cols = true; var d = r.data || {};
      mine.show_shop = d.show_shop !== false; mine.links = cleanLinks(d.profile_links);
      W.LGTT && W.LGTT.setSetting && W.LGTT.setSetting('shopOnProfile', mine.show_shop);
      xcache[id] = { show_shop: mine.show_shop, links: mine.links, t: Date.now() };
    } catch (_) { }
  }
  async function saveMine(patch) {
    var c = sb(), id = me(); if (!c || !id) { toast('Sign in first.', 'error'); return false; }
    if (mine.cols === false) { toast('This needs a one-time database update first. Ask the app owner to apply it.', 'error'); return false; }
    try {
      patch.updated_at = new Date().toISOString();
      var r = await c.from('profiles').update(patch).eq('id', id);
      if (r.error) { if (missingCol(r.error)) { mine.cols = false; toast('This needs a one-time database update first. Ask the app owner to apply it.', 'error'); } else toast('Could not save. Try again.', 'error'); return false; }
      return true;
    } catch (_) { toast('Could not save. Try again.', 'error'); return false; }
  }
  async function extrasFor(pid) {
    if (!pid) return null; var hit = xcache[pid]; if (hit && Date.now() - hit.t < 60000) return hit;
    var c = sb(); if (!c || !/^[0-9a-f-]{36}$/i.test(String(pid))) return null;
    try {
      var r = await c.from('profiles').select('id,show_shop,profile_links').eq('id', pid).maybeSingle();
      if (r.error || !r.data) return null;
      return (xcache[pid] = { show_shop: r.data.show_shop !== false, links: cleanLinks(r.data.profile_links), t: Date.now() });
    } catch (_) { return null; }
  }

  /* ---- apply to the profile page (the profile repaints often, so this runs on every repaint) ---- */
  var busy = false;
  async function paint() {
    if (busy) return; var head = D.getElementById('lgttProfHead') || D.querySelector('#lgttProfScroll .lgtt-prof-head, #lgttProfScroll'); if (!head) return;
    busy = true;
    try {
      var pid = W.LGTT && W.LGTT.profileId && W.LGTT.profileId(), isMe = pid === me() || pid === 'me' || !!head.querySelector('[data-act="edit-profile"]');
      var ex = isMe ? { show_shop: mine.show_shop, links: mine.links } : await extrasFor(pid);
      var shop = head.querySelector('.bp-shop');
      if (shop && ex && ex.show_shop === false) shop.remove();
      var old = head.querySelector('.bmn-plinks'); var want = ex && ex.links && ex.links.length;
      if (!want) { if (old) old.remove(); return; }
      var key = JSON.stringify(ex.links); if (old && old.dataset.k === key) return; if (old) old.remove();
      var host = head.querySelector('.bp-bio, .lgtt-prof-bio, .bp-info') || head.querySelector('.lgtt-prof-actions'); if (!host) return;
      var el = D.createElement('div'); el.className = 'bmn-plinks'; el.dataset.k = key;
      el.innerHTML = ex.links.map(function (l) { return '<a href="' + esc(l.url) + '" target="_blank" rel="noopener noreferrer nofollow ugc"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3A4 4 0 0 0 11 18.7l1-1"/></svg><span>' + esc(l.title) + '</span></a>'; }).join('');
      host.parentNode.insertBefore(el, host.nextSibling);
    } finally { busy = false; }
  }
  var pto = 0; function soon() { clearTimeout(pto); pto = setTimeout(paint, 120); }
  function watch() {
    var root = D.getElementById('lgtt') || D.body; if (!root) return;
    new MutationObserver(function (ms) { for (var i = 0; i < ms.length; i++) { var t = ms[i].target; if (t && t.closest && t.closest('#lgttProfScroll') && !(t.classList && t.classList.contains('bmn-plinks')) && !(t.closest('.bmn-plinks'))) { soon(); return; } } }).observe(root, { childList: true, subtree: true });
  }

  /* ---- Settings rows + the links sheet ---- */
  function rows(L, T) {
    return [{ h: 'Shop & links', rows: [
      T('shopOnProfile', 'bag', '#ffd166', '#ff8a5c', 'Show Shop on my profile', 'On by default. Turn it off to hide the Shop button, and back on whenever you like.'),
      L('myshop', 'bag', '#58aaff', '#9b6bff', 'Open my Shop', 'Your listings and shop details', ''),
      L('proflinks', 'link', '#59f1e6', '#58aaff', 'Profile links', 'Add up to 5 links under your bio', mine.links.length ? String(mine.links.length) : '')
    ] }];
  }
  function sheet() {
    if (!W.bmnSheet) return;
    var cur = mine.links.slice(); while (cur.length < 5) cur.push({ title: '', url: '' });
    var h = '<button class="bmn-sh-x" data-close type="button" aria-label="Close">\u2715</button><h2>Profile links</h2><p>Your website, music, shop or other pages. They show under your bio. Up to 5.</p><div class="bmn-plk-f">' +
      cur.map(function (l, i) { return '<div class="bmn-plk-r"><input data-k="title" maxlength="40" placeholder="Name (e.g. Instagram)" value="' + esc(l.title) + '" autocomplete="off"><input data-k="url" inputmode="url" autocapitalize="off" autocorrect="off" placeholder="https://" value="' + esc(l.url) + '" autocomplete="off"></div>'; }).join('') +
      '</div><button type="button" class="bmn-plk-save" id="bmnPlkSave">Save links</button>';
    W.bmnSheet(h, function (root) {
      var b = root.querySelector('#bmnPlkSave'); if (!b) return;
      b.addEventListener('click', async function () {
        var list = [].map.call(root.querySelectorAll('.bmn-plk-r'), function (r) { return { title: r.querySelector('[data-k=title]').value, url: r.querySelector('[data-k=url]').value }; });
        var clean = cleanLinks(list); b.disabled = true; b.textContent = 'Saving\u2026';
        var ok = await saveMine({ profile_links: clean });
        b.disabled = false; b.textContent = 'Save links';
        if (ok) { mine.links = clean; xcache[me()] = { show_shop: mine.show_shop, links: clean, t: Date.now() }; toast('Links saved', 'success'); var x = root.querySelector('[data-close]'); x && x.click(); soon(); }
      });
    });
  }
  D.addEventListener('click', function (e) {
    var r = e.target.closest && e.target.closest('.lgtt-set-row[data-link]'); if (!r) return; var id = r.getAttribute('data-link');
    if (id === 'proflinks') { e.preventDefault(); e.stopPropagation(); sheet(); }
    else if (id === 'myshop') { e.preventDefault(); e.stopPropagation(); try { W.LGTT.closeAll(); } catch (_) { } setTimeout(function () { W.BMNShop && W.BMNShop.open({ seller: 'me', sellerName: '' }); }, 380); }
  }, true);

  W.addEventListener('bmn:setting', function (e) {
    var d = e.detail || {}; if (!d.key) return;
    if (MAP[d.key]) push(d.key, d.value);
    else if (d.key === 'shopOnProfile') { mine.show_shop = !!d.value; saveMine({ show_shop: !!d.value }).then(function (ok) { if (!ok) { mine.show_shop = !d.value; W.LGTT && W.LGTT.setSetting('shopOnProfile', !d.value); } else { xcache[me()] = { show_shop: mine.show_shop, links: mine.links, t: Date.now() }; toast(d.value ? 'Shop is back on your profile' : 'Shop hidden from your profile', 'info'); } soon(); }); }
  });
  W.addEventListener('pagehide', flush); D.addEventListener('visibilitychange', function () { if (D.visibilityState === 'hidden') flush(); });

  function start() {
    var n = 0, iv = setInterval(async function () {
      n++; if (me() && sb() && W.LGTT && W.LGTT.setSetting) { clearInterval(iv); if (me() !== uid || !ready) { ready = true; await pull(); await pullMine(); soon(); } }
      else if (n > 80) clearInterval(iv);
    }, 500);
    watch();
  }
  if (D.readyState === 'loading') D.addEventListener('DOMContentLoaded', start); else start();
  W.BMNSettingsSync = { pull: pull, pullMine: pullMine, rows: rows, links: function () { return mine.links.slice(); }, shopShown: function () { return mine.show_shop; }, paint: paint };
})();
