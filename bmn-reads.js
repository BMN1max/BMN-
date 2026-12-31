/* BMN Reads: authors publish books (cover, title, about, tags, chapters); readers browse by tag, read chapter by chapter, keep a library,
 * like books and save a book to read OFFLINE on their phone.
 *  - Lives in its own full-screen layer. Opened from Settings > Content > Reads and from Spotlight (Discover). It does not touch the Board, For You or Profile.
 *  - Real data only (tables reads_books, reads_chapters, reads_library, reads_likes from supabase/migrations/proposed/V3_reads.sql).
 *    Until that migration is applied nothing is shown anywhere: BMNReads.known() stays false and the entry points stay hidden.
 *  - Offline: "Save for offline" copies the cover (small) and every published chapter into this phone's IndexedDB. Saved books open with no connection.
 *    Reading position is kept on the phone too, and synced to your library when you are online and signed in.
 *  - Row-level security in the database decides who can see drafts (only the author) and who can change a book (only the author). */
(function () {
  'use strict';
  if (window.BMNReads) return;
  var W = window, D = document, TAGS = ['romance', 'fantasy', 'sci-fi', 'science', 'mystery', 'thriller', 'horror', 'adventure', 'drama', 'comedy', 'teen', 'poetry', 'historical', 'non-fiction', 'faith', 'life'];
  var sb = function () { return W.bmnSupabase || null; };
  var meId = function () { return (W.bmnSession && W.bmnSession.user && W.bmnSession.user.id) || null; };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var toast = function (m, i) { try { W.LGTT && W.LGTT.toast && W.LGTT.toast(m, i || 'info'); } catch (_) {} };
  var isMissing = function (e) { var c = e && (e.code || e.status), m = String(e && e.message || ''); return c === '42P01' || c === 'PGRST205' || c === 404 || /does not exist|schema cache|could not find the (table|function)/i.test(m); };
  var S = { ok: null, probing: null, books: [], prof: {}, likes: {}, mine: {}, tag: 'all', q: '', lib: {}, saved: {}, offline: false };
  var V = null, nav = [], cur = null;

  /* ---------------------------------------------------------------- small stores (phone only) */
  var lsGet = function (k, d) { try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (_) { return d; } };
  var lsSet = function (k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) {} };
  var progKey = function () { return 'bmn.reads.v1.progress.' + (meId() || 'guest'); };
  var progress = function () { return lsGet(progKey(), {}); };
  var setProgress = function (bid, no) { var p = progress(); p[bid] = { no: no, ts: Date.now() }; lsSet(progKey(), p); };
  var fontSize = function () { return Math.min(26, Math.max(14, Number(lsGet('bmn.reads.v1.font', 18)) || 18)); };

  var idbP = null;
  function idb() {
    if (idbP) return idbP;
    idbP = new Promise(function (res, rej) {
      try {
        var r = indexedDB.open('bmn-reads', 1);
        r.onupgradeneeded = function () { r.result.createObjectStore('books', { keyPath: 'id' }); };
        r.onsuccess = function () { res(r.result); }; r.onerror = function () { rej(r.error); };
      } catch (e) { rej(e); }
    });
    return idbP;
  }
  function tx(mode, fn) {
    return idb().then(function (db) { return new Promise(function (res, rej) { var t = db.transaction('books', mode), st = t.objectStore('books'), out = fn(st); t.oncomplete = function () { res(out && 'result' in out ? out.result : undefined); }; t.onerror = t.onabort = function () { rej(t.error); }; }); });
  }
  var savedAll = function () { return tx('readonly', function (s) { return s.getAll(); }).catch(function () { return []; }); };
  var savedGet = function (id) { return tx('readonly', function (s) { return s.get(id); }).catch(function () { return null; }); };
  var savedPut = function (rec) { return tx('readwrite', function (s) { return s.put(rec); }); };
  var savedDel = function (id) { return tx('readwrite', function (s) { return s.delete(id); }); };
  async function refreshSaved() { var a = await savedAll(); S.saved = {}; a.forEach(function (b) { S.saved[b.id] = b; }); return a; }

  /* ---------------------------------------------------------------- data */
  function probe() {
    if (S.ok === true) return Promise.resolve(true); if (S.probing) return S.probing;
    var c = sb(); if (!c) return Promise.resolve(false);
    /* A normal GET (not HEAD): a HEAD request that fails comes back with an empty error, which used to look like success. Ready only when the table answers, or answers 'permission denied' (the table exists, RLS says no). */
    S.probing = Promise.resolve(c.from('reads_books').select('id').limit(1)).then(function (r) { S.ok = !!r && (!r.error || r.error.code === '42501'); return S.ok; }, function () { return false; }).then(function (v) { S.probing = null; if (v) try { D.dispatchEvent(new CustomEvent('bmn:reads-ready')); } catch (_) {} return v; });
    return S.probing;
  }
  async function url(ref) { if (!ref) return ''; if (/^(data:|blob:|https?:)/.test(ref)) return ref; try { if (W.resolveStorageUrl) return await W.resolveStorageUrl(ref); } catch (_) {} return ''; }
  async function loadProfiles(ids) {
    var c = sb(), need = ids.filter(function (i) { return i && !S.prof[i]; }); if (!c || !need.length) return;
    try { var r = await c.from('profiles').select('id,username,display_name').in('id', need); (r.data || []).forEach(function (p) { S.prof[p.id] = p; }); } catch (_) {}
    need.forEach(function (i) { if (!S.prof[i] && W.bmnProfiles && W.bmnProfiles[i]) S.prof[i] = W.bmnProfiles[i]; });
  }
  var authorOf = function (b) { var p = S.prof[b.author_id]; return (p && (p.display_name || p.username)) || b.authorName || 'An author'; };
  async function loadBooks() {
    var c = sb(); if (!c) return [];
    var r = await c.from('reads_books').select('id,author_id,title,about,cover_url,tags,status,created_at,updated_at,published_at').eq('status', 'published').order('published_at', { ascending: false }).limit(200);
    if (r.error) throw r.error; S.books = r.data || [];
    await loadProfiles(S.books.map(function (b) { return b.author_id; }));
    await loadLikeCounts(S.books.map(function (b) { return b.id; })); return S.books;
  }
  async function loadLikeCounts(ids) {
    var c = sb(); if (!c || !ids.length) return;
    try { var r = await c.rpc('reads_like_counts', { ids: ids }); if (r && !r.error) (r.data || []).forEach(function (x) { S.likes[x.book_id] = Number(x.likes) || 0; }); } catch (_) {}
  }
  async function loadMine() {
    var c = sb(), me = meId(); if (!c || !me) return [];
    var r = await c.from('reads_books').select('id,author_id,title,about,cover_url,tags,status,created_at,updated_at,published_at').eq('author_id', me).order('updated_at', { ascending: false }).limit(100);
    if (r.error) throw r.error; return r.data || [];
  }
  async function loadLibrary() {
    var c = sb(), me = meId(); S.lib = {}; if (!c || !me) return;
    try { var r = await c.from('reads_library').select('book_id,last_no,updated_at').eq('user_id', me).order('updated_at', { ascending: false }).limit(100); (r.data || []).forEach(function (x) { S.lib[x.book_id] = x; }); } catch (_) {}
  }
  async function loadChapters(bid, mine) {
    var c = sb(); var q = c.from('reads_chapters').select(mine ? 'id,book_id,no,title,status,updated_at' : 'id,book_id,no,title,status').eq('book_id', bid).order('no', { ascending: true }).limit(500);
    var r = await q; if (r.error) throw r.error; return (r.data || []).filter(function (x) { return mine || x.status === 'published'; });
  }
  var online = function () { return navigator.onLine !== false; };

  /* ---------------------------------------------------------------- layer */
  var CSS = '#rdView{position:fixed;inset:0;z-index:2147483200;display:none;flex-direction:column;background:#0e0f13;color:#f4f5f8;font:15px/1.45 -apple-system,BlinkMacSystemFont,"SF Pro Text",Inter,system-ui,sans-serif}#rdView.on{display:flex;animation:rdIn .26s cubic-bezier(.16,1,.3,1) both}@keyframes rdIn{from{opacity:0;transform:translateY(14px)}to{opacity:1;transform:none}}'
    + 'html.bmn-community-app body>#rdView.on{display:flex!important;visibility:visible!important;pointer-events:auto!important;opacity:1!important}'
    + '#rdView .rd-top{flex:none;display:flex;align-items:center;gap:8px;padding:calc(10px + env(safe-area-inset-top,0px)) 12px 8px}#rdView .rd-top b{flex:1;min-width:0;font-size:19px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
    + '#rdView .rd-ib{flex:none;border:0;background:rgba(255,255,255,.1);color:inherit;min-width:38px;height:38px;border-radius:19px;font:inherit;font-size:17px;padding:0 12px;cursor:pointer}'
    + '#rdView .rd-body{flex:1;min-height:0;overflow-y:auto;-webkit-overflow-scrolling:touch;padding:4px 14px calc(28px + env(safe-area-inset-bottom,0px))}'
    + '#rdView .rd-tabs{display:flex;gap:6px;padding:0 12px 6px}#rdView .rd-tabs button,#rdView .rd-chip{border:0;background:rgba(255,255,255,.08);color:inherit;border-radius:16px;padding:8px 14px;font:inherit;font-size:14px;cursor:pointer;white-space:nowrap}#rdView .rd-tabs button{flex:1}#rdView .rd-tabs button.on,#rdView .rd-chip.on{background:#5e8cff;color:#fff}'
    + '#rdView .rd-chips{display:flex;gap:6px;overflow-x:auto;padding:6px 0 10px;-webkit-overflow-scrolling:touch}'
    + '#rdView .rd-in,#rdView .rd-ta{width:100%;box-sizing:border-box;border:1px solid rgba(255,255,255,.16);background:rgba(255,255,255,.06);color:inherit;border-radius:12px;padding:11px 12px;font:inherit;font-size:16px}#rdView .rd-ta{min-height:46vh;line-height:1.55;resize:vertical}'
    + '#rdView .rd-grid{display:grid;grid-template-columns:repeat(2,1fr);gap:14px}@media(min-width:560px){#rdView .rd-grid{grid-template-columns:repeat(4,1fr)}}'
    + '#rdView .rd-card{border:0;background:none;color:inherit;text-align:left;padding:0;font:inherit;cursor:pointer;min-width:0}#rdView .rd-cov{aspect-ratio:2/3;border-radius:12px;background:linear-gradient(160deg,#3b4a8f,#7d2cff);display:grid;place-items:center;overflow:hidden;font-size:34px;font-weight:800;color:rgba(255,255,255,.85);box-shadow:0 6px 20px rgba(0,0,0,.35)}#rdView .rd-cov img{width:100%;height:100%;object-fit:cover;display:block}'
    + '#rdView .rd-card strong{display:block;margin-top:7px;font-weight:600;font-size:14.5px;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}#rdView .rd-card small,#rdView .rd-sub{opacity:.62;font-size:12.5px}'
    + '#rdView .rd-badge{display:inline-block;font-size:11px;padding:2px 7px;border-radius:9px;background:rgba(94,140,255,.25);color:#b8ccff;margin-left:4px}#rdView .rd-badge.d{background:rgba(255,200,80,.2);color:#ffd88a}'
    + '#rdView .rd-hero{display:flex;gap:14px;margin:6px 0 12px}#rdView .rd-hero .rd-cov{width:112px;flex:none}#rdView .rd-hero h2{margin:0 0 4px;font-size:21px;line-height:1.2}'
    + '#rdView .rd-btns{display:flex;gap:8px;flex-wrap:wrap;margin:10px 0}#rdView .rd-btn{border:0;border-radius:14px;padding:12px 16px;font:inherit;font-weight:600;background:rgba(255,255,255,.1);color:inherit;cursor:pointer}#rdView .rd-btn.p{background:#5e8cff;color:#fff}#rdView .rd-btn.d{color:#ff7a7a}#rdView .rd-btn:disabled{opacity:.5}'
    + '#rdView .rd-row{display:flex;align-items:center;gap:10px;width:100%;text-align:left;border:0;background:rgba(255,255,255,.06);color:inherit;border-radius:14px;padding:12px 14px;margin-bottom:7px;font:inherit;cursor:pointer}#rdView .rd-row>span{flex:1;min-width:0}#rdView .rd-row small{display:block;opacity:.6}'
    + '#rdView .rd-lbl{display:block;font-size:13px;opacity:.65;margin:14px 2px 6px}#rdView .rd-note{padding:10px 12px;border-radius:12px;background:rgba(255,200,80,.12);font-size:13.5px;margin:6px 0}#rdView .rd-empty{padding:40px 16px;text-align:center;opacity:.65}'
    + '#rdView .rd-text{max-width:680px;margin:0 auto;line-height:1.7}#rdView .rd-text p{margin:0 0 1.05em}#rdView .rd-text h2{font-size:1.35em;margin:.3em 0 .8em}'
    + '#rdView .rd-pn{display:flex;gap:8px;max-width:680px;margin:22px auto 0}#rdView .rd-pn .rd-btn{flex:1}'
    + '#rdView .rd-msg{min-height:20px;color:#ff8a8a;font-size:13.5px;margin-top:8px}'
    /* iPhone / iPad glass tier: Reads wears the same Liquid Glass as the rest of the app (rim light + backdrop blur); Android stays flat */
    + 'html[data-bmn-glass-tier="ios"] #rdView .rd-ib,html[data-bmn-glass-tier="ios"] #rdView .rd-tabs button,html[data-bmn-glass-tier="ios"] #rdView .rd-chip{background:rgba(255,255,255,.09);-webkit-backdrop-filter:blur(14px) saturate(1.6);backdrop-filter:blur(14px) saturate(1.6);box-shadow:inset 0 0 0 .5px rgba(255,255,255,.2),inset .7px .9px 0 -.35px rgba(255,255,255,.55),inset -.7px -.9px 0 -.35px rgba(255,255,255,.3),0 8px 22px rgba(0,0,0,.3);transition:transform .35s cubic-bezier(.34,1.56,.64,1)}'
    + 'html[data-bmn-glass-tier="ios"] #rdView .rd-tabs button.on{background:rgba(255,255,255,.2)}'
    + 'html[data-bmn-glass-tier="ios"] #rdView .rd-ib:active,html[data-bmn-glass-tier="ios"] #rdView .rd-tabs button:active,html[data-bmn-glass-tier="ios"] #rdView .rd-chip:active{transform:scale(.93)}'
    + 'html[data-bmn-theme="light"] #rdView{background:#fff;color:#111}html[data-bmn-theme="light"] #rdView .rd-ib,html[data-bmn-theme="light"] #rdView .rd-tabs button,html[data-bmn-theme="light"] #rdView .rd-chip,html[data-bmn-theme="light"] #rdView .rd-btn,html[data-bmn-theme="light"] #rdView .rd-row{background:#eef0f4}html[data-bmn-theme="light"] #rdView .rd-tabs button.on,html[data-bmn-theme="light"] #rdView .rd-chip.on,html[data-bmn-theme="light"] #rdView .rd-btn.p{background:#3b6cff;color:#fff}html[data-bmn-theme="light"] #rdView .rd-in,html[data-bmn-theme="light"] #rdView .rd-ta{border-color:rgba(0,0,0,.18);background:#f6f7fa}';
  function css() { if (D.getElementById('rdCss')) return; var s = D.createElement('style'); s.id = 'rdCss'; s.textContent = CSS; D.head.appendChild(s); }
  function ensure() {
    css(); if (V && V.isConnected) return V; V = D.createElement('div'); V.id = 'rdView'; V.setAttribute('role', 'dialog'); V.setAttribute('aria-modal', 'true'); V.setAttribute('aria-label', 'Reads');
    V.innerHTML = '<div class="rd-top"><button type="button" class="rd-ib" data-rd="back" aria-label="Back">\u2039</button><b id="rdTitle">Reads</b><span id="rdTopR"></span><button type="button" class="rd-ib" data-rd="close" aria-label="Close">\u2715</button></div><div class="rd-body" id="rdBody"></div>';
    (D.getElementById('lgtt') || D.body).appendChild(V); wire(); return V;
  }
  var $b = function () { return D.getElementById('rdBody'); };
  var setTitle = function (t, right) { var e = D.getElementById('rdTitle'); if (e) e.textContent = t; var r = D.getElementById('rdTopR'); if (r) r.innerHTML = right || ''; };
  function close() { if (!V) return; V.classList.remove('on'); nav = []; cur = null; try { D.body.style.overflow = ''; } catch (_) {} }
  function go(name, arg, replace) { if (cur && !replace) nav.push(cur); cur = { name: name, arg: arg }; render(); }
  function back() { if (!nav.length) return close(); cur = nav.pop(); render(); }
  function render() {
    var b = $b(); if (!b || !cur) return; var f = SCREENS[cur.name]; b.scrollTop = 0; if (cur.name !== 'home') { var tb = V.querySelector('.rd-tabs'); if (tb) tb.remove(); }
    try { var p = f(cur.arg); if (p && p.catch) p.catch(function (e) { b.innerHTML = '<div class="rd-empty">' + esc(e && e.message || 'Something went wrong. Try again.') + '</div>'; }); } catch (e) { b.innerHTML = '<div class="rd-empty">Something went wrong. Try again.</div>'; }
  }
  async function open(arg) {
    if (!(await probe())) { toast('Reads is not available yet', 'info'); return false; }
    ensure(); V.classList.add('on'); try { D.body.style.overflow = 'hidden'; } catch (_) {}
    nav = []; cur = null; await refreshSaved(); go('home', arg && arg.tab ? arg.tab : (online() ? 'browse' : 'library')); return true;
  }

  /* ---------------------------------------------------------------- screens */
  var coverHTML = function (b, big) { return '<div class="rd-cov" data-cover="' + esc(b.id) + '">' + (b.coverData ? '<img alt="" src="' + esc(b.coverData) + '">' : esc((b.title || '?').trim().charAt(0).toUpperCase())) + '</div>'; };
  async function fillCovers(list) {
    var b = $b(); if (!b) return;
    await Promise.all(list.map(async function (bk) {
      var el = b.querySelector('[data-cover="' + bk.id + '"]'); if (!el || el.querySelector('img')) return;
      var u = bk.coverData || (S.saved[bk.id] && S.saved[bk.id].cover) || (online() ? await url(bk.cover_url) : ''); if (!u) return;
      var img = D.createElement('img'); img.alt = ''; img.loading = 'lazy'; img.src = u; img.onerror = function () { img.remove(); }; el.textContent = ''; el.appendChild(img);
    }));
  }
  var card = function (b, extra) { return '<button type="button" class="rd-card" data-rd="book" data-id="' + esc(b.id) + '">' + coverHTML(b) + '<strong>' + esc(b.title) + (extra || '') + '</strong><small>' + esc(authorOf(b)) + '</small></button>'; };
  var tabsHTML = function (t) { return '<div class="rd-tabs" role="tablist">' + [['browse', 'Browse'], ['library', 'Library'], ['write', 'Write']].map(function (x) { return '<button type="button" role="tab" data-rd="tab" data-t="' + x[0] + '" class="' + (t === x[0] ? 'on' : '') + '" aria-selected="' + (t === x[0]) + '">' + x[1] + '</button>'; }).join('') + '</div>'; };

  var SCREENS = {
    home: async function (tab) {
      setTitle('Reads'); var b = $b(); S.tab = tab;
      var shell = V.querySelector('.rd-tabs'); if (shell) shell.remove(); V.querySelector('.rd-top').insertAdjacentHTML('afterend', tabsHTML(tab));
      if (tab === 'browse') return browse(b); if (tab === 'library') return library(b); return write(b);
    },
    book: async function (id) { return bookScreen(id); },
    read: async function (a) { return reader(a.id, a.no); },
    edit: async function (id) { return editBook(id); },
    manage: async function (id) { return manage(id); },
    chapter: async function (a) { return editChapter(a.bookId, a.id); }
  };

  async function browse(b) {
    if (!online()) { b.innerHTML = '<div class="rd-note">You are offline. Books you saved are in your Library.</div>'; return; }
    b.innerHTML = '<div class="rd-empty">Loading\u2026</div>';
    try { await loadBooks(); } catch (e) { b.innerHTML = '<div class="rd-empty">' + esc(isMissing(e) ? 'Reads needs a one-time update first.' : 'Could not load books. Check your connection.') + '</div>'; return; }
    var tags = TAGS.slice(); S.books.forEach(function (x) { (x.tags || []).forEach(function (t) { if (tags.indexOf(t) < 0) tags.push(t); }); });
    var q = S.q.trim().toLowerCase(), list = S.books.filter(function (x) { return (S.tag === 'all' || (x.tags || []).indexOf(S.tag) >= 0) && (!q || (x.title + ' ' + (x.tags || []).join(' ') + ' ' + authorOf(x)).toLowerCase().indexOf(q) >= 0); });
    b.innerHTML = '<input class="rd-in" id="rdQ" type="search" placeholder="Search title, author or tag" value="' + esc(S.q) + '" enterkeyhint="search"><div class="rd-chips" id="rdChips">' + ['all'].concat(tags).map(function (t) { return '<button type="button" class="rd-chip' + (S.tag === t ? ' on' : '') + '" data-rd="tag" data-t="' + esc(t) + '">' + (t === 'all' ? 'All' : '#' + esc(t)) + '</button>'; }).join('') + '</div>'
      + (list.length ? '<div class="rd-grid" id="rdGrid">' + list.map(function (x) { return card(x); }).join('') + '</div>' : '<div class="rd-empty">' + (S.books.length ? 'No books match. Try another tag.' : 'No books have been published yet. Be the first: open the Write tab.') + '</div>');
    fillCovers(list);
  }
  async function library(b) {
    var saved = await refreshSaved(), me = meId(), prog = progress(); b.innerHTML = '<div class="rd-empty">Loading\u2026</div>';
    var items = {}; saved.forEach(function (s) { items[s.id] = { b: s, off: true }; });
    if (me && online()) { await loadLibrary(); var ids = Object.keys(S.lib).filter(function (i) { return !items[i]; });
      if (ids.length) { try { var r = await sb().from('reads_books').select('id,author_id,title,about,cover_url,tags,status').in('id', ids); (r.data || []).forEach(function (x) { items[x.id] = { b: x, off: false }; }); await loadProfiles((r.data || []).map(function (x) { return x.author_id; })); } catch (_) {} } }
    Object.keys(prog).forEach(function (i) { if (!items[i] && S.books.some(function (x) { return x.id === i; })) items[i] = { b: S.books.filter(function (x) { return x.id === i; })[0], off: false }; });
    var arr = Object.keys(items).map(function (i) { return items[i]; });
    arr.sort(function (a, c) { return ((prog[c.b.id] || {}).ts || 0) - ((prog[a.b.id] || {}).ts || 0); });
    if (!arr.length) { b.innerHTML = '<div class="rd-empty">Your library is empty.<br>Open a book and tap <b>Save for offline</b>, or just start reading and it appears here.</div>'; return; }
    b.innerHTML = (online() ? '' : '<div class="rd-note">You are offline. These books are saved on this phone.</div>') + '<div class="rd-grid">' + arr.map(function (x) { var p = prog[x.b.id]; return card(x.b, x.off ? '<span class="rd-badge">Offline</span>' : ''); }).join('') + '</div>';
    fillCovers(arr.map(function (x) { return x.b; }));
  }
  async function write(b) {
    if (!meId()) { b.innerHTML = '<div class="rd-empty">Sign in to write and publish your own books.</div><div class="rd-btns" style="justify-content:center"><button class="rd-btn p" data-rd="signin" type="button">Sign in</button></div>'; return; }
    if (!online()) { b.innerHTML = '<div class="rd-note">Writing needs a connection. Your saved books are in the Library tab.</div>'; return; }
    b.innerHTML = '<div class="rd-empty">Loading\u2026</div>'; var mine; try { mine = await loadMine(); } catch (e) { b.innerHTML = '<div class="rd-empty">Could not load your books.</div>'; return; }
    S.mine = {}; mine.forEach(function (x) { S.mine[x.id] = x; });
    b.innerHTML = '<div class="rd-btns"><button type="button" class="rd-btn p" data-rd="new">+ New book</button></div>' + (mine.length ? mine.map(function (x) { return '<button type="button" class="rd-row" data-rd="manage" data-id="' + esc(x.id) + '"><span><b>' + esc(x.title) + '</b><span class="rd-badge' + (x.status === 'draft' ? ' d' : '') + '">' + (x.status === 'draft' ? 'Draft' : 'Published') + '</span><small>' + esc((x.tags || []).map(function (t) { return '#' + t; }).join(' ') || 'No tags yet') + '</small></span><span style="flex:none;opacity:.5">\u203A</span></button>'; }).join('') : '<div class="rd-empty">You have not written a book yet.<br>Tap <b>New book</b> to start: a cover, a title, a short description, tags, then your chapters.</div>');
  }

  async function getBook(id) {
    var s = await savedGet(id), mem = S.books.filter(function (x) { return x.id === id; })[0] || S.mine[id]; var bk = mem || null;
    if (!bk && online() && sb()) { try { var r = await sb().from('reads_books').select('id,author_id,title,about,cover_url,tags,status,published_at').eq('id', id).maybeSingle(); bk = r.data || null; if (bk) await loadProfiles([bk.author_id]); } catch (_) {} }
    if (!bk && s) bk = { id: s.id, author_id: s.author_id, title: s.title, about: s.about, tags: s.tags, authorName: s.authorName, status: 'published' };
    return { bk: bk, saved: s };
  }
  async function bookScreen(id) {
    var b = $b(); b.innerHTML = '<div class="rd-empty">Loading\u2026</div>'; var g = await getBook(id), bk = g.bk, sv = g.saved;
    if (!bk) { b.innerHTML = '<div class="rd-empty">This book is not available.</div>'; return; }
    setTitle(bk.title); var chs = [], note = '';
    if (online() && sb()) { try { chs = await loadChapters(id, bk.author_id === meId()); } catch (_) { note = 'Could not load the chapter list.'; } }
    if (!chs.length && sv) chs = sv.chapters.map(function (c) { return { id: 'o' + c.no, no: c.no, title: c.title, status: 'published' }; });
    if (!online() && sv) note = 'Offline: reading the copy saved on this phone.';
    var pub = chs.filter(function (c) { return c.status === 'published'; }), p = progress()[id], mineBook = bk.author_id === meId(), liked = !!S.likedBy && S.likedBy[id];
    if (online() && meId() && !(S.likedBy && id in S.likedBy)) { try { var lr = await sb().from('reads_likes').select('book_id').eq('book_id', id).eq('user_id', meId()); S.likedBy = S.likedBy || {}; S.likedBy[id] = !!(lr.data && lr.data.length); liked = S.likedBy[id]; } catch (_) {} }
    await loadLikeCounts([id]);
    var startNo = p && pub.some(function (c) { return c.no === p.no; }) ? p.no : (pub[0] && pub[0].no);
    b.innerHTML = (note ? '<div class="rd-note">' + esc(note) + '</div>' : '')
      + '<div class="rd-hero">' + coverHTML(Object.assign({}, bk, { coverData: sv && sv.cover })) + '<div><h2>' + esc(bk.title) + '</h2><div class="rd-sub">by ' + esc(authorOf(bk)) + '</div><div class="rd-sub" style="margin-top:6px">' + pub.length + ' chapter' + (pub.length === 1 ? '' : 's') + (S.likes[id] ? ' \u00B7 \u2665 ' + S.likes[id] : '') + '</div></div></div>'
      + '<div class="rd-chips">' + (bk.tags || []).map(function (t) { return '<button type="button" class="rd-chip" data-rd="tagjump" data-t="' + esc(t) + '">#' + esc(t) + '</button>'; }).join('') + '</div>'
      + '<p style="white-space:pre-wrap;margin:8px 0 4px">' + esc(bk.about || '') + '</p>'
      + '<div class="rd-btns">' + (pub.length ? '<button type="button" class="rd-btn p" data-rd="read" data-id="' + esc(id) + '" data-no="' + startNo + '">' + (p ? 'Continue reading \u00B7 Ch ' + startNo : 'Start reading') + '</button>' : '')
      + (bk.status === 'published' && pub.length ? '<button type="button" class="rd-btn" data-rd="' + (sv ? 'unsave' : 'save') + '" data-id="' + esc(id) + '"' + (!sv && !online() ? ' disabled' : '') + '>' + (sv ? 'Saved offline \u2713 Remove' : 'Save for offline') + '</button>' : '')
      + (bk.status === 'published' ? '<button type="button" class="rd-btn" data-rd="like" data-id="' + esc(id) + '"' + (!online() ? ' disabled' : '') + '>' + (liked ? '\u2665 Liked' : '\u2661 Like') + '</button>' : '')
      + (mineBook ? '<button type="button" class="rd-btn" data-rd="manage" data-id="' + esc(id) + '">Edit your book</button>' : '') + '</div>'
      + '<span class="rd-lbl">Chapters</span>' + (pub.length ? pub.map(function (c) { return '<button type="button" class="rd-row" data-rd="read" data-id="' + esc(id) + '" data-no="' + c.no + '"><span><b>' + c.no + '. ' + esc(c.title) + '</b></span><span style="flex:none;opacity:.5">\u203A</span></button>'; }).join('') : '<div class="rd-empty">No chapters yet.</div>');
    fillCovers([bk]);
  }

  var chCache = {};
  async function fetchChapter(id, no) {
    var s = await savedGet(id); if (s) { var c0 = s.chapters.filter(function (c) { return c.no === no; })[0]; if (c0) return { ch: c0, total: s.chapters.map(function (c) { return c.no; }), title: s.title, off: true }; }
    if (!online() || !sb()) throw new Error('You are offline. Save the book for offline reading while you are connected.');
    var k = id + ':' + no; var r = await sb().from('reads_chapters').select('id,no,title,body,status').eq('book_id', id).eq('no', no).maybeSingle(); if (r.error) throw r.error; if (!r.data) throw new Error('This chapter is not available.');
    var nos = (await loadChapters(id, false)).map(function (c) { return c.no; }); var bk = (await getBook(id)).bk;
    return { ch: r.data, total: nos, title: bk ? bk.title : 'Book', off: false };
  }
  async function reader(id, no) {
    var b = $b(); b.innerHTML = '<div class="rd-empty">Loading\u2026</div>'; no = Number(no);
    var x = await fetchChapter(id, no), i = x.total.indexOf(no), prev = x.total[i - 1], next = x.total[i + 1], fs = fontSize();
    setTitle(x.title, '<button type="button" class="rd-ib" data-rd="fs" data-d="-1" aria-label="Smaller text">A\u2212</button><button type="button" class="rd-ib" data-rd="fs" data-d="1" aria-label="Larger text">A+</button>');
    var paras = String(x.ch.body || '').split(/\n{2,}/).map(function (p) { return '<p>' + esc(p).replace(/\n/g, '<br>') + '</p>'; }).join('');
    b.innerHTML = '<article class="rd-text" id="rdText" style="font-size:' + fs + 'px"><h2>Chapter ' + no + ': ' + esc(x.ch.title) + '</h2>' + (paras || '<p class="rd-sub">This chapter is empty.</p>') + '</article>'
      + '<div class="rd-pn"><button type="button" class="rd-btn" data-rd="read" data-id="' + esc(id) + '" data-no="' + (prev || '') + '"' + (prev ? '' : ' disabled') + '>\u2039 Previous</button><button type="button" class="rd-btn p" data-rd="read" data-id="' + esc(id) + '" data-no="' + (next || '') + '"' + (next ? '' : ' disabled') + '>' + (next ? 'Next chapter \u203A' : 'The end') + '</button></div>';
    setProgress(id, no); cur = { name: 'read', arg: { id: id, no: no } };
    if (online() && meId() && sb()) { try { sb().from('reads_library').upsert({ user_id: meId(), book_id: id, last_no: no, updated_at: new Date().toISOString() }, { onConflict: 'user_id,book_id' }).then(function () {}, function () {}); } catch (_) {} }
  }

  /* ---- save for offline ---- */
  async function shrinkCover(u) {
    try { var im = new Image(); im.crossOrigin = 'anonymous'; await new Promise(function (res, rej) { im.onload = res; im.onerror = rej; im.src = u; });
      var k = Math.min(1, 360 / Math.max(im.naturalWidth, 1)), cv = D.createElement('canvas'); cv.width = Math.max(1, Math.round(im.naturalWidth * k)); cv.height = Math.max(1, Math.round(im.naturalHeight * k)); cv.getContext('2d').drawImage(im, 0, 0, cv.width, cv.height); return cv.toDataURL('image/jpeg', 0.8); } catch (_) { return ''; }
  }
  async function saveOffline(id, btn) {
    if (!online()) return toast('Connect to the internet to save this book', 'info');
    var g = await getBook(id), bk = g.bk; if (!bk) return; if (btn) { btn.disabled = true; btn.textContent = 'Saving\u2026'; }
    try {
      var r = await sb().from('reads_chapters').select('no,title,body,status').eq('book_id', id).eq('status', 'published').order('no', { ascending: true }).limit(500); if (r.error) throw r.error;
      var chapters = (r.data || []).map(function (c) { return { no: c.no, title: c.title, body: c.body || '' }; }); if (!chapters.length) throw new Error('This book has no chapters yet.');
      var cu = bk.cover_url ? await url(bk.cover_url) : '', cover = cu ? await shrinkCover(cu) : '';
      await savedPut({ id: id, author_id: bk.author_id, authorName: authorOf(bk), title: bk.title, about: bk.about || '', tags: bk.tags || [], cover: cover, chapters: chapters, savedAt: Date.now() });
      toast('Saved for offline reading', 'check');
    } catch (e) { toast((e && e.message) || 'Could not save this book', 'error'); }
    await refreshSaved(); if (cur && cur.name === 'book') render();
  }

  /* ---- author: edit book ---- */
  function normTags(str) { var seen = {}, out = []; String(str || '').split(/[,\s#]+/).forEach(function (t) { t = t.toLowerCase().replace(/[^a-z0-9\-]/g, '').slice(0, 24); if (t && !seen[t]) { seen[t] = 1; out.push(t); } }); return out.slice(0, 8); }
  async function editBook(id) {
    if (!meId()) { toast('Sign in to write', 'info'); return back(); }
    var bk = id ? S.mine[id] : null; setTitle(bk ? 'Edit book' : 'New book'); var b = $b(); var st = { file: null, tags: bk ? (bk.tags || []).slice() : [] };
    b.innerHTML = '<span class="rd-lbl">Cover (any picture)</span><div class="rd-hero"><div class="rd-cov" id="rdCovPrev" style="width:112px">' + (bk ? esc(bk.title.charAt(0).toUpperCase()) : '+') + '</div><div><button type="button" class="rd-btn" id="rdPick">Choose cover</button><div class="rd-sub" style="margin-top:8px">PNG, JPG or any image. Tall pictures look best.</div></div></div>'
      + '<span class="rd-lbl">Book name</span><input class="rd-in" id="rdT" maxlength="120" value="' + esc(bk ? bk.title : '') + '" placeholder="Book name">'
      + '<span class="rd-lbl">About this book</span><textarea class="rd-in" id="rdA" rows="5" maxlength="2000" placeholder="What is it about?">' + esc(bk ? bk.about || '' : '') + '</textarea>'
      + '<span class="rd-lbl">Tags (up to 8) so readers can find it</span><div class="rd-chips" style="flex-wrap:wrap" id="rdTagPick"></div><input class="rd-in" id="rdTi" placeholder="Add your own tags, separated by spaces or commas" autocapitalize="none">'
      + '<div class="rd-msg" id="rdMsg" role="alert"></div><div class="rd-btns"><button type="button" class="rd-btn p" id="rdSave">' + (bk ? 'Save changes' : 'Create book') + '</button></div>';
    var paint = function () { var all = TAGS.concat(st.tags.filter(function (t) { return TAGS.indexOf(t) < 0; })); $('#rdTagPick').innerHTML = all.map(function (t) { return '<button type="button" class="rd-chip' + (st.tags.indexOf(t) >= 0 ? ' on' : '') + '" data-tg="' + esc(t) + '">#' + esc(t) + '</button>'; }).join(''); };
    var $ = function (s) { return b.querySelector(s); }; paint();
    $('#rdTagPick').onclick = function (e) { var x = e.target.closest('[data-tg]'); if (!x) return; var t = x.dataset.tg, i = st.tags.indexOf(t); if (i >= 0) st.tags.splice(i, 1); else if (st.tags.length < 8) st.tags.push(t); else toast('Up to 8 tags', 'info'); paint(); };
    $('#rdTi').onkeydown = function (e) { if (e.key === 'Enter' || e.key === ',' || e.key === ' ') { e.preventDefault(); normTags(e.target.value).forEach(function (t) { if (st.tags.indexOf(t) < 0 && st.tags.length < 8) st.tags.push(t); }); e.target.value = ''; paint(); } };
    if (bk && bk.cover_url) url(bk.cover_url).then(function (u) { if (u && !st.file) $('#rdCovPrev').innerHTML = '<img alt="" src="' + esc(u) + '">'; });
    $('#rdPick').onclick = function () {
      var inp = D.createElement('input'); inp.type = 'file'; inp.accept = 'image/*'; inp.style.display = 'none'; V.appendChild(inp);
      inp.onchange = function () { var f = inp.files && inp.files[0]; inp.remove(); if (!f) return; if (!/^image\//.test(f.type)) { $('#rdMsg').textContent = 'Choose a picture.'; return; } var max = W.bmnMaxUploadBytes ? W.bmnMaxUploadBytes(f, 'stories') : 20 * 1048576; if (f.size > max) { $('#rdMsg').textContent = 'That picture is too large.'; return; } st.file = f; $('#rdMsg').textContent = ''; $('#rdCovPrev').innerHTML = '<img alt="" src="' + URL.createObjectURL(f) + '">'; };
      inp.click();
    };
    $('#rdSave').onclick = async function () {
      var btn = this, title = $('#rdT').value.trim(), msg = $('#rdMsg'); if (!title) { msg.textContent = 'Give your book a name.'; return; }
      normTags($('#rdTi').value).forEach(function (t) { if (st.tags.indexOf(t) < 0 && st.tags.length < 8) st.tags.push(t); });
      btn.disabled = true; btn.textContent = 'Saving\u2026'; msg.textContent = '';
      try {
        var row = { title: title, about: $('#rdA').value.trim() || null, tags: st.tags, updated_at: new Date().toISOString() };
        if (st.file) { if (!W.uploadCommunityFile) throw new Error('Uploads are not ready yet. Try again in a moment.'); row.cover_url = await W.uploadCommunityFile(st.file, 'stories'); if (!row.cover_url) throw new Error('The cover did not upload. Try again.'); }
        var r; if (bk) r = await sb().from('reads_books').update(row).eq('id', bk.id).eq('author_id', meId()).select().maybeSingle(); else { row.author_id = meId(); row.status = 'draft'; r = await sb().from('reads_books').insert(row).select().maybeSingle(); }
        if (r.error) throw r.error; var saved = r.data || Object.assign({}, bk || {}, row); S.mine[saved.id] = saved; toast(bk ? 'Saved' : 'Book created. Now add chapters', 'check'); if (bk) back(); else go('manage', saved.id, true);
      } catch (e) { msg.textContent = isMissing(e) ? 'Reads needs a one-time update first.' : (e && e.message) || 'Could not save. Try again.'; btn.disabled = false; btn.textContent = bk ? 'Save changes' : 'Create book'; }
    };
  }
  async function manage(id) {
    var b = $b(); b.innerHTML = '<div class="rd-empty">Loading\u2026</div>'; var bk = S.mine[id];
    if (!bk) { try { var r = await sb().from('reads_books').select('id,author_id,title,about,cover_url,tags,status,published_at').eq('id', id).eq('author_id', meId()).maybeSingle(); bk = r.data; if (bk) S.mine[id] = bk; } catch (_) {} }
    if (!bk) { b.innerHTML = '<div class="rd-empty">Book not found.</div>'; return; }
    setTitle(bk.title); var chs = await loadChapters(id, true), isPub = bk.status === 'published', nPub = chs.filter(function (c) { return c.status === 'published'; }).length;
    b.innerHTML = '<div class="rd-btns"><button type="button" class="rd-btn" data-rd="edit" data-id="' + esc(id) + '">Edit name, cover, tags</button><button type="button" class="rd-btn p" data-rd="addch" data-id="' + esc(id) + '">+ Add chapter</button></div>'
      + '<div class="rd-note">' + (isPub ? 'This book is <b>published</b>. Readers see chapters marked Published.' : 'This book is a <b>draft</b>. Only you can see it. Publish it when your first chapter is ready.') + '</div>'
      + '<div class="rd-btns"><button type="button" class="rd-btn' + (isPub ? '' : ' p') + '" data-rd="pubbook" data-id="' + esc(id) + '"' + (!isPub && !nPub ? ' disabled title="Publish a chapter first"' : '') + '>' + (isPub ? 'Unpublish book' : 'Publish book') + '</button><button type="button" class="rd-btn" data-rd="book" data-id="' + esc(id) + '">Preview</button><button type="button" class="rd-btn d" data-rd="delbook" data-id="' + esc(id) + '">Delete book</button></div>'
      + (!isPub && !nPub ? '<div class="rd-sub">To publish the book, add a chapter and set it to Published.</div>' : '')
      + '<span class="rd-lbl">Chapters</span>' + (chs.length ? chs.map(function (c) { return '<button type="button" class="rd-row" data-rd="editch" data-book="' + esc(id) + '" data-id="' + esc(c.id) + '"><span><b>' + c.no + '. ' + esc(c.title) + '</b><span class="rd-badge' + (c.status === 'draft' ? ' d' : '') + '">' + (c.status === 'draft' ? 'Draft' : 'Published') + '</span></span><span style="flex:none;opacity:.5">\u203A</span></button>'; }).join('') : '<div class="rd-empty">No chapters yet. Tap Add chapter.</div>');
    cur.chs = chs;
  }
  async function editChapter(bookId, id) {
    var b = $b(), ch = null; if (id) { var r = await sb().from('reads_chapters').select('id,no,title,body,status').eq('id', id).maybeSingle(); ch = r.data; }
    setTitle(ch ? 'Chapter ' + ch.no : 'New chapter'); var $ = function (s) { return b.querySelector(s); };
    b.innerHTML = '<span class="rd-lbl">Chapter title</span><input class="rd-in" id="rdCt" maxlength="120" value="' + esc(ch ? ch.title : '') + '" placeholder="e.g. The night it began">'
      + '<span class="rd-lbl">Write your chapter (leave a blank line between paragraphs)</span><textarea class="rd-ta" id="rdCb" maxlength="60000" placeholder="Start writing\u2026">' + esc(ch ? ch.body : '') + '</textarea><div class="rd-sub" id="rdCnt" style="margin-top:4px"></div>'
      + '<span class="rd-lbl">Who can read it</span><div class="rd-chips"><button type="button" class="rd-chip' + (!ch || ch.status === 'draft' ? ' on' : '') + '" data-st="draft">Draft (only me)</button><button type="button" class="rd-chip' + (ch && ch.status === 'published' ? ' on' : '') + '" data-st="published">Published</button></div>'
      + '<div class="rd-msg" id="rdMsg" role="alert"></div><div class="rd-btns"><button type="button" class="rd-btn p" id="rdCs">Save chapter</button>' + (ch ? '<button type="button" class="rd-btn d" id="rdCd">Delete chapter</button>' : '') + '</div>';
    var status = ch ? ch.status : 'draft', cnt = function () { var w = ($('#rdCb').value.trim().match(/\S+/g) || []).length; $('#rdCnt').textContent = w + ' word' + (w === 1 ? '' : 's'); }; cnt(); $('#rdCb').oninput = cnt;
    b.querySelectorAll('[data-st]').forEach(function (x) { x.onclick = function () { status = x.dataset.st; b.querySelectorAll('[data-st]').forEach(function (y) { y.classList.toggle('on', y === x); }); }; });
    $('#rdCs').onclick = async function () {
      var btn = this, t = $('#rdCt').value.trim(), msg = $('#rdMsg'); if (!t) { msg.textContent = 'Give the chapter a title.'; return; } btn.disabled = true; btn.textContent = 'Saving\u2026'; msg.textContent = '';
      try {
        var row = { title: t, body: $('#rdCb').value, status: status, updated_at: new Date().toISOString() }, r2;
        if (ch) r2 = await sb().from('reads_chapters').update(row).eq('id', ch.id); else {
          var ex = await loadChapters(bookId, true), no = ex.reduce(function (m, c) { return Math.max(m, c.no); }, 0) + 1; row.book_id = bookId; row.no = no; r2 = await sb().from('reads_chapters').insert(row); }
        if (r2.error) throw r2.error; toast('Chapter saved', 'check'); back();
      } catch (e) { msg.textContent = (e && e.message) || 'Could not save. Try again.'; btn.disabled = false; btn.textContent = 'Save chapter'; }
    };
    if (ch) $('#rdCd').onclick = async function () { if (!W.confirm('Delete this chapter? This cannot be undone.')) return; var r3 = await sb().from('reads_chapters').delete().eq('id', ch.id); if (r3.error) { $('#rdMsg').textContent = r3.error.message || 'Could not delete.'; return; } toast('Chapter deleted', 'check'); back(); };
  }

  /* ---------------------------------------------------------------- clicks */
  function wire() {
    V.addEventListener('click', async function (e) {
      var t = e.target.closest('[data-rd]'); if (!t) return; var a = t.dataset.rd, id = t.dataset.id, c = sb();
      if (a === 'close') return close(); if (a === 'back') return back();
      if (a === 'tab') { cur = { name: 'home', arg: t.dataset.t }; nav = []; return render(); }
      if (a === 'tag') { S.tag = t.dataset.t; return render(); }
      if (a === 'tagjump') { S.tag = t.dataset.t; nav = []; cur = { name: 'home', arg: 'browse' }; return render(); }
      if (a === 'book') return go('book', id);
      if (a === 'read') { if (!t.dataset.no) return; return go('read', { id: id, no: Number(t.dataset.no) }, cur && cur.name === 'read'); }
      if (a === 'fs') { var n = Math.min(26, Math.max(14, fontSize() + Number(t.dataset.d) * 2)); lsSet('bmn.reads.v1.font', n); var tx = D.getElementById('rdText'); if (tx) tx.style.fontSize = n + 'px'; return; }
      if (a === 'signin') { try { W.requestCommunityAuth && W.requestCommunityAuth('reads'); } catch (_) {} return; }
      if (a === 'save') return saveOffline(id, t);
      if (a === 'unsave') { await savedDel(id); await refreshSaved(); toast('Removed from this phone', 'check'); return render(); }
      if (a === 'like') {
        if (!meId()) { try { W.requestCommunityAuth && W.requestCommunityAuth('reads'); } catch (_) {} return; }
        S.likedBy = S.likedBy || {}; var was = !!S.likedBy[id]; t.disabled = true;
        var r = was ? await c.from('reads_likes').delete().eq('book_id', id).eq('user_id', meId()) : await c.from('reads_likes').insert({ book_id: id, user_id: meId() });
        if (r && r.error) { t.disabled = false; return toast('Could not update your like', 'error'); } S.likedBy[id] = !was; return render();
      }
      if (a === 'new') return go('edit', null);
      if (a === 'edit') return go('edit', id);
      if (a === 'manage') return go('manage', id);
      if (a === 'addch') return go('chapter', { bookId: id, id: null });
      if (a === 'editch') return go('chapter', { bookId: t.dataset.book, id: id });
      if (a === 'pubbook') { var bk = S.mine[id], to = bk && bk.status === 'published' ? 'draft' : 'published'; t.disabled = true; var up = await c.from('reads_books').update({ status: to, published_at: to === 'published' ? new Date().toISOString() : null, updated_at: new Date().toISOString() }).eq('id', id).eq('author_id', meId()); if (up.error) { t.disabled = false; return toast(up.error.message || 'Could not update', 'error'); } if (bk) bk.status = to; toast(to === 'published' ? 'Your book is published' : 'Book is now a draft', 'check'); return render(); }
      if (a === 'delbook') { if (!W.confirm('Delete this book and all its chapters? This cannot be undone.')) return; var d = await c.from('reads_books').delete().eq('id', id).eq('author_id', meId()); if (d.error) return toast(d.error.message || 'Could not delete', 'error'); delete S.mine[id]; await savedDel(id).catch(function () {}); toast('Book deleted', 'check'); nav = []; cur = { name: 'home', arg: 'write' }; return render(); }
    });
    V.addEventListener('input', function (e) { if (e.target && e.target.id === 'rdQ') { S.q = e.target.value; clearTimeout(wire.t); wire.t = setTimeout(function () { var g = D.getElementById('rdGrid'); if (cur && cur.name === 'home' && S.tab === 'browse') { var pos = e.target.selectionStart; render(); setTimeout(function () { var q = D.getElementById('rdQ'); if (q) { q.focus(); try { q.setSelectionRange(pos, pos); } catch (_) {} } }, 30); } }, 260); } });
    D.addEventListener('keydown', function (e) { if (e.key === 'Escape' && V && V.classList.contains('on')) { if (nav.length) back(); else close(); } });
  }
  /* entry points that live elsewhere (Spotlight) just carry data-reads-open */
  D.addEventListener('click', function (e) { var t = e.target.closest && e.target.closest('[data-reads-open]'); if (t) { e.preventDefault(); open(); } });
  if (/[#&?]reads(\b|=)/.test(location.hash + location.search)) setTimeout(function () { open(); }, 2500);

  W.__bmnReadsStepBack = function () { if (V && V.classList.contains('on')) { back(); return true; } return false; };   /* browser Back / edge swipe (bmn-backguard.js): one step back, then close */
  W.BMNReads = { open: open, close: close, known: function () { return S.ok === true; }, probe: probe, _reset: function () { S.ok = null; S.probing = null; S.books = []; S.likedBy = {}; S.mine = {}; }, _state: S, normTags: normTags };
  setTimeout(probe, 3500);
})();
