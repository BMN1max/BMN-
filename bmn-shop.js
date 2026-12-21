/* BMN Shop (free for now).
 *
 * A full-screen Shop: search, category chips, link-type chips (WhatsApp, Telegram, Instagram, Website...), a two-column grid,
 * a detail sheet, a Sell sheet and "My listings". Opened from the "Shop" button on a profile:
 *   - on your own profile it shows every listing and lets you sell,
 *   - on someone else's profile it shows only that seller's listings.
 * Everything goes through the BMN API (/api/shop/*): listings are checked there (words, links, photo, reports), never only here.
 * Buying happens outside BMN through the seller's link, so the "Open link" button always asks first.
 * If the database tables are not created yet the API answers "shop_not_ready" and this screen shows "The Shop is opening soon".
 * Nothing here is demo data.
 */
(function () {
  'use strict';
  if (window.BMNShop) return;
  var D = document, root = null, S = null;
  var LINK_NAMES = { whatsapp: 'WhatsApp', telegram: 'Telegram', instagram: 'Instagram', facebook: 'Facebook', tiktok: 'TikTok', x: 'X', youtube: 'YouTube', website: 'Website' };
  var CAT_FALLBACK = [['fashion', 'Fashion'], ['electronics', 'Electronics'], ['beauty', 'Beauty'], ['home', 'Home and garden'], ['food', 'Food and drinks'], ['services', 'Services'], ['art', 'Art and crafts'], ['books', 'Books and courses'], ['sports', 'Sports and fitness'], ['vehicles', 'Vehicles'], ['digital', 'Digital goods'], ['kids', 'Kids and baby'], ['other', 'Other']];
  var CURRENCIES = ['NGN', 'USD', 'GBP', 'EUR', 'GHS', 'KES', 'ZAR', 'XOF', 'CAD', 'INR', 'AED'];

  /* the app hides every direct child of <body> except #lgtt while it is running, so overlays must live inside #lgtt */
  function host() { return D.getElementById('lgtt') || D.body; }
  function $(s, r) { return (r || D).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || D).querySelectorAll(s)); }
  function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function base() { return String(window.BMN_API_BASE_URL || '').replace(/\/+$/, ''); }
  function me() { var s = window.bmnSession; return s && s.user && s.user.id || null; }
  function token() { var s = window.bmnSession; return s && s.access_token || ''; }
  function toast(m, t) { try { if (window.LGTT && window.LGTT.toast) return window.LGTT.toast(m, t || 'info'); } catch (_) {} }
  function reduced() { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (_) { return false; } }
  function lsGet(k) { try { return localStorage.getItem(k); } catch (_) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (_) {} }

  function money(price, cur) {
    var n = Number(price); if (!isFinite(n)) return '';
    if (n === 0) return 'Free';
    try { return new Intl.NumberFormat(undefined, { style: 'currency', currency: cur || 'NGN', maximumFractionDigits: n % 1 ? 2 : 0 }).format(n); } catch (_) { return (cur || '') + ' ' + n; }
  }
  function hostOf(u) { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (_) { return ''; } }

  async function api(path, o) {
    o = o || {};
    var h = { Accept: 'application/json' };
    if (o.body) h['Content-Type'] = 'application/json';
    var t = token(); if (t) h.Authorization = 'Bearer ' + t;
    var res, data = null;
    try { res = await fetch(base() + '/api/shop' + path, { method: o.method || 'GET', headers: h, body: o.body ? JSON.stringify(o.body) : undefined, cache: 'no-store' }); }
    catch (_) { var e0 = new Error('No connection. Check your internet and try again.'); e0.offline = true; throw e0; }
    try { data = await res.json(); } catch (_) {}
    if (!res.ok) { var e = new Error((data && data.error) || 'Something went wrong. Please try again.'); e.status = res.status; e.code = data && data.code; e.reasons = data && data.reasons || []; throw e; }
    return data || {};
  }

  /* ------------------------------------------------------------------ style */
  var css = D.createElement('style');
  css.textContent =
    '#bmnShop{position:fixed;inset:0;z-index:2147483100;display:flex;flex-direction:column;color:#fff;background:#0c0e16;font:500 15px/1.35 -apple-system,BlinkMacSystemFont,"SF Pro Text",Inter,system-ui,sans-serif;transform:translate3d(0,26px,0) scale(.985);opacity:0;transition:transform .46s cubic-bezier(.2,1.1,.3,1),opacity .24s ease;-webkit-tap-highlight-color:transparent}' +
    '#bmnShop.on{transform:none;opacity:1}' +
    'html[data-bmn-theme="light"] #bmnShop{color:#10131c;background:#f4f6fb}' +
    '#bmnShop .sh-top{flex:none;padding:calc(env(safe-area-inset-top,0px) + 8px) 12px 8px;display:flex;flex-direction:column;gap:8px;background:rgb(12 14 22 / .78);-webkit-backdrop-filter:blur(22px) saturate(1.6);backdrop-filter:blur(22px) saturate(1.6);border-bottom:1px solid rgb(255 255 255 / .08);z-index:2}' +
    'html[data-bmn-theme="light"] #bmnShop .sh-top{background:rgb(255 255 255 / .84);border-bottom-color:rgb(20 30 60 / .08)}' +
    '#bmnShop .sh-row{display:flex;align-items:center;gap:8px}' +
    '#bmnShop h2{flex:1;margin:0;font-size:20px;line-height:1.1;font-weight:800;letter-spacing:-.01em}#bmnShop h2 small{display:block;margin-top:3px;font-size:12px;font-weight:600;opacity:.6;letter-spacing:0}' +
    '#bmnShop .ic{width:40px;height:40px;flex:none;display:grid;place-items:center;border:0;border-radius:50%;color:inherit;font:inherit;font-size:20px;cursor:pointer;background:rgb(255 255 255 / .12);transition:transform .25s cubic-bezier(.2,1.4,.3,1)}' +
    'html[data-bmn-theme="light"] #bmnShop .ic{background:#fff;box-shadow:0 0 0 1px rgb(20 30 60 / .1)}' +
    '#bmnShop .ic:active{transform:scale(.88)}' +
    '#bmnShop .pill{display:inline-flex;align-items:center;justify-content:center;gap:6px;border:0;border-radius:999px;padding:0 16px;height:40px;font:inherit;font-weight:700;font-size:14px;color:#fff;cursor:pointer;background:linear-gradient(135deg,#ff4d6d,#ff8a3d);transition:transform .25s cubic-bezier(.2,1.4,.3,1)}#bmnShop .pill:active{transform:scale(.94)}' +
    '#bmnShop .sh-search{width:100%;box-sizing:border-box;height:42px;padding:0 14px;border:0;border-radius:14px;outline:none;font:inherit;color:inherit;background:rgb(255 255 255 / .12)}' +
    'html[data-bmn-theme="light"] #bmnShop .sh-search{background:#fff;box-shadow:0 0 0 1px rgb(20 30 60 / .1)}' +
    '#bmnShop .chips{display:flex;gap:8px;overflow-x:auto;-webkit-overflow-scrolling:touch;scrollbar-width:none;padding:2px 0}#bmnShop .chips::-webkit-scrollbar{display:none}' +
    '#bmnShop .chip{flex:none;height:34px;padding:0 14px;border:0;border-radius:999px;font:inherit;font-weight:650;font-size:13px;color:inherit;cursor:pointer;background:rgb(255 255 255 / .1);transition:transform .25s cubic-bezier(.2,1.4,.3,1),background .2s}' +
    'html[data-bmn-theme="light"] #bmnShop .chip{background:#fff;box-shadow:0 0 0 1px rgb(20 30 60 / .1)}' +
    '#bmnShop .chip:active{transform:scale(.92)}#bmnShop .chip.on,html[data-bmn-theme="light"] #bmnShop .chip.on{background:#fff;color:#10131c;box-shadow:0 0 0 1px rgb(20 30 60 / .1)}' +
    'html[data-bmn-theme="dark"] #bmnShop .chip.on{background:#fff;color:#10131c}' +
    '#bmnShop .chip.lk.on{background:#59f1e6;color:#06222a}' +
    '#bmnShop .body{flex:1;min-height:0;overflow-y:auto;-webkit-overflow-scrolling:touch;overscroll-behavior:contain;padding:12px 12px calc(env(safe-area-inset-bottom,0px) + 28px)}' +
    '#bmnShop .grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}' +
    '@media(min-width:620px){#bmnShop .grid{grid-template-columns:repeat(3,minmax(0,1fr))}}@media(min-width:900px){#bmnShop .grid{grid-template-columns:repeat(4,minmax(0,1fr))}}' +
    '#bmnShop .card{display:flex;flex-direction:column;text-align:left;padding:0;border:0;border-radius:18px;overflow:hidden;color:inherit;font:inherit;cursor:pointer;background:rgb(255 255 255 / .07);box-shadow:inset 0 1px 0 rgb(255 255 255 / .12);animation:shIn .5s cubic-bezier(.2,1.1,.3,1) both;transition:transform .25s cubic-bezier(.2,1.4,.3,1)}' +
    'html[data-bmn-theme="light"] #bmnShop .card{background:#fff;box-shadow:0 0 0 1px rgb(20 30 60 / .08),0 6px 18px rgb(20 30 60 / .06)}' +
    '#bmnShop .card:active{transform:scale(.96)}' +
    '@keyframes shIn{from{opacity:0;transform:translate3d(0,14px,0) scale(.97)}to{opacity:1;transform:none}}' +
    '#bmnShop .ph{position:relative;aspect-ratio:1/1;display:grid;place-items:center;font-size:34px;background:linear-gradient(135deg,#2a3150,#3b2a50)}#bmnShop .ph img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}' +
    'html[data-bmn-theme="light"] #bmnShop .ph{background:linear-gradient(135deg,#dfe6fb,#ecdff7)}' +
    '#bmnShop .tag{position:absolute;left:8px;bottom:8px;padding:3px 8px;border-radius:999px;font-size:11px;font-weight:700;color:#fff;background:rgb(0 0 0 / .55);-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px)}' +
    '#bmnShop .st{position:absolute;right:8px;top:8px;padding:3px 8px;border-radius:999px;font-size:11px;font-weight:800;color:#fff;background:#d8344d}#bmnShop .st.ok{background:#1e9d63}' +
    '#bmnShop .meta{padding:9px 11px 12px}#bmnShop .meta b{display:block;font-size:15px}#bmnShop .meta span{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;font-size:13px;opacity:.85;margin-top:2px}#bmnShop .meta small{display:block;margin-top:4px;font-size:11.5px;opacity:.55;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
    '#bmnShop .state{margin:44px auto;max-width:320px;text-align:center}#bmnShop .state .em{font-size:44px}#bmnShop .state h3{margin:10px 0 6px;font-size:18px}#bmnShop .state p{margin:0 0 14px;opacity:.7}' +
    '#bmnShop .intro{display:flex;gap:10px;align-items:flex-start;padding:12px 14px;margin:0 0 12px;border-radius:16px;font-size:13px;background:rgb(89 241 230 / .12)}#bmnShop .intro button{flex:none;border:0;background:none;color:inherit;font:inherit;font-size:20px;line-height:1;opacity:.6;cursor:pointer}' +
    'html[data-bmn-theme="light"] #bmnShop .intro{background:#e4f7f5}' +
    '#bmnShop .more{display:block;margin:16px auto 0}' +
    '.bmn-shs-scrim{position:fixed;inset:0;z-index:2147483300;background:rgb(3 4 10 / .55);display:flex;align-items:flex-end;justify-content:center;opacity:0;transition:opacity .22s ease}.bmn-shs-scrim.on{opacity:1}' +
    '.bmn-shs{width:min(560px,100%);max-height:90vh;overflow-y:auto;-webkit-overflow-scrolling:touch;box-sizing:border-box;padding:10px 16px calc(env(safe-area-inset-bottom,0px) + 18px);border-radius:26px 26px 0 0;color:#fff;font:500 15px/1.35 -apple-system,BlinkMacSystemFont,"SF Pro Text",Inter,system-ui,sans-serif;background:rgb(22 24 34 / .88);-webkit-backdrop-filter:blur(26px) saturate(1.7);backdrop-filter:blur(26px) saturate(1.7);box-shadow:inset 0 1px 0 rgb(255 255 255 / .22),0 -18px 50px rgb(0 0 0 / .4);transform:translate3d(0,44px,0);transition:transform .45s cubic-bezier(.2,1.1,.3,1)}' +
    '.bmn-shs-scrim.on .bmn-shs{transform:none}' +
    'html[data-bmn-theme="light"] .bmn-shs{color:#10131c;background:rgb(255 255 255 / .94);box-shadow:0 -18px 50px rgb(20 30 60 / .22)}' +
    '.bmn-shs .grab{width:38px;height:5px;border-radius:3px;background:currentColor;opacity:.25;margin:2px auto 12px}' +
    '.bmn-shs h3{margin:0 0 4px;font-size:19px;font-weight:800}.bmn-shs .sub{margin:0 0 12px;opacity:.65;font-size:13px}' +
    '.bmn-shs .big{width:100%;aspect-ratio:4/3;border-radius:18px;overflow:hidden;display:grid;place-items:center;font-size:54px;background:linear-gradient(135deg,#2a3150,#3b2a50);margin-bottom:12px}.bmn-shs .big img{width:100%;height:100%;object-fit:cover}' +
    '.bmn-shs .price{font-size:22px;font-weight:800;margin:0 0 2px}.bmn-shs .desc{white-space:pre-wrap;word-break:break-word;margin:10px 0}' +
    '.bmn-shs .by{display:flex;gap:8px;align-items:center;margin:8px 0;opacity:.8;font-size:13px}' +
    '.bmn-shs label{display:block;margin:12px 0 5px;font-weight:700;font-size:12.5px;opacity:.75}' +
    '.bmn-shs input,.bmn-shs select,.bmn-shs textarea{width:100%;box-sizing:border-box;padding:12px 13px;border:0;border-radius:13px;outline:none;font:inherit;color:inherit;background:rgb(255 255 255 / .12)}.bmn-shs select option{color:#10131c}' +
    'html[data-bmn-theme="light"] .bmn-shs input,html[data-bmn-theme="light"] .bmn-shs select,html[data-bmn-theme="light"] .bmn-shs textarea{background:#eef1f8}' +
    '.bmn-shs textarea{min-height:84px;resize:vertical}.bmn-shs .two{display:grid;grid-template-columns:1.4fr 1fr;gap:10px}' +
    '.bmn-shs .btn{display:flex;align-items:center;justify-content:center;gap:8px;width:100%;box-sizing:border-box;padding:14px;margin-top:10px;border:0;border-radius:16px;font:inherit;font-weight:700;font-size:15px;line-height:1;color:inherit;cursor:pointer;background:rgb(255 255 255 / .12);transition:transform .25s cubic-bezier(.2,1.4,.3,1)}' +
    'html[data-bmn-theme="light"] .bmn-shs .btn{background:#eef1f8}.bmn-shs .btn:active{transform:scale(.97)}.bmn-shs .btn.pri{background:linear-gradient(135deg,#ff4d6d,#ff8a3d);color:#fff}.bmn-shs .btn.bad{color:#ff5d6e}.bmn-shs .btn[disabled]{opacity:.5}' +
    '.bmn-shs .photo{display:grid;place-items:center;min-height:120px;border-radius:16px;border:2px dashed rgb(255 255 255 / .28);cursor:pointer;overflow:hidden;position:relative}.bmn-shs .photo img{width:100%;max-height:220px;object-fit:cover}' +
    'html[data-bmn-theme="light"] .bmn-shs .photo{border-color:rgb(20 30 60 / .25)}' +
    '.bmn-shs .err{margin:10px 0 0;padding:10px 12px;border-radius:12px;font-size:13px;background:rgb(255 77 109 / .16);color:#ff8a98}html[data-bmn-theme="light"] .bmn-shs .err{color:#b3132e;background:#fde5ea}.bmn-shs .err:empty{display:none}' +
    '.bmn-shs .warn{margin:10px 0;padding:11px 13px;border-radius:14px;font-size:13px;background:rgb(255 190 60 / .14)}.bmn-shs .tips{margin:8px 0 0;padding-left:18px;font-size:13px;opacity:.85}' +
    '.bmn-shs .hint{margin:4px 2px 0;font-size:12px;opacity:.55}' +
    '#lgtt #bmnShop .sh-search,#lgtt .bmn-shs input,#lgtt .bmn-shs select,#lgtt .bmn-shs textarea{-webkit-backdrop-filter:none!important;backdrop-filter:none!important;box-shadow:none!important;border:0!important;color:inherit!important;background-image:none!important}' +
    'html[data-bmn-theme="dark"] #lgtt #bmnShop .sh-search,html[data-bmn-theme="dark"] #lgtt .bmn-shs input,html[data-bmn-theme="dark"] #lgtt .bmn-shs select,html[data-bmn-theme="dark"] #lgtt .bmn-shs textarea{background-color:rgb(255 255 255 / .12)!important}' +
    'html[data-bmn-theme="light"] #lgtt #bmnShop .sh-search{background-color:#fff!important;box-shadow:0 0 0 1px rgb(20 30 60 / .12)!important}' +
    'html[data-bmn-theme="light"] #lgtt .bmn-shs input,html[data-bmn-theme="light"] #lgtt .bmn-shs select,html[data-bmn-theme="light"] #lgtt .bmn-shs textarea{background-color:#eef1f8!important}' +
    '#lgtt #bmnShop button{-webkit-backdrop-filter:none;backdrop-filter:none;text-shadow:none}' +
    '@media (prefers-reduced-motion:reduce){#bmnShop,.bmn-shs,.bmn-shs-scrim,#bmnShop .card{transition:none;animation:none}}';
  D.head.appendChild(css);

  /* ------------------------------------------------------------------ bottom sheet */
  function sheet(html, mount) {
    var scrim = D.createElement('div'); scrim.className = 'bmn-shs-scrim';
    scrim.innerHTML = '<section class="bmn-shs" role="dialog" aria-modal="true"><div class="grab"></div>' + html + '</section>';
    host().appendChild(scrim);
    function close() { scrim.classList.remove('on'); setTimeout(function () { scrim.remove(); }, 320); }
    scrim.addEventListener('click', function (e) { if (e.target === scrim || e.target.closest('[data-x]')) close(); });
    requestAnimationFrame(function () { requestAnimationFrame(function () { scrim.classList.add('on'); }); });
    if (mount) mount(scrim.firstChild, close);
    return close;
  }

  /* ------------------------------------------------------------------ state */
  function newState(o) {
    return { seller: o.seller || null, sellerName: o.sellerName || '', mine: false, q: '', cat: '', link: '', rows: [], next: null, loading: false, notReady: false, error: '', cats: CAT_FALLBACK, seq: 0 };
  }

  function chipsHTML() {
    var h = '<button type="button" class="chip' + (!S.cat ? ' on' : '') + '" data-cat="">All</button>';
    S.cats.forEach(function (c) { h += '<button type="button" class="chip' + (S.cat === c[0] ? ' on' : '') + '" data-cat="' + esc(c[0]) + '">' + esc(c[1]) + '</button>'; });
    return h;
  }
  function linkChipsHTML() {
    var h = '<button type="button" class="chip lk' + (!S.link ? ' on' : '') + '" data-link="">Any link</button>';
    Object.keys(LINK_NAMES).forEach(function (k) { h += '<button type="button" class="chip lk' + (S.link === k ? ' on' : '') + '" data-link="' + k + '">' + LINK_NAMES[k] + '</button>'; });
    return h;
  }
  function cardHTML(r, i) {
    var cat = (S.cats.filter(function (c) { return c[0] === r.category; })[0] || [0, ''])[1];
    return '<button type="button" class="card" data-id="' + esc(r.id) + '" style="animation-delay:' + Math.min(i, 8) * 40 + 'ms"><span class="ph">' + (r.image_url ? '<img alt="" loading="lazy" decoding="async" src="' + esc(r.image_url) + '">' : '🛍️') +
      '<span class="tag">' + esc(LINK_NAMES[r.link_type] || 'Link') + '</span>' + (S.mine ? '<span class="st' + (r.status === 'active' ? ' ok' : '') + '">' + (r.status === 'active' ? 'Live' : 'Removed') + '</span>' : '') + '</span>' +
      '<span class="meta"><b>' + esc(money(r.price, r.currency)) + '</b><span>' + esc(r.title) + '</span><small>' + esc(cat) + (r.seller && r.seller.name && !S.seller ? ' · ' + esc(r.seller.name) : '') + '</small></span></button>';
  }

  function build() {
    root = D.createElement('div'); root.id = 'bmnShop'; root.setAttribute('role', 'dialog'); root.setAttribute('aria-label', 'Shop');
    var own = S.seller === me();
    var title = S.mine ? 'My listings' : (S.seller && !own ? (S.sellerName ? esc(S.sellerName) + '’s shop' : 'Seller’s shop') : 'Shop');
    root.innerHTML =
      '<div class="sh-top"><div class="sh-row"><button type="button" class="ic" data-back aria-label="Back">‹</button><h2>' + title + '<small>Find things from people on BMN</small></h2>' +
      '<button type="button" class="ic" data-mine aria-label="My listings" title="My listings">👤</button><button type="button" class="pill" data-sell>+ Sell</button></div>' +
      '<input class="sh-search" type="search" placeholder="Search the Shop" aria-label="Search the Shop" enterkeyhint="search" autocomplete="off">' +
      '<div class="chips" data-cats>' + chipsHTML() + '</div><div class="chips" data-links>' + linkChipsHTML() + '</div></div>' +
      '<div class="body" data-body></div>';
    host().appendChild(root);
    requestAnimationFrame(function () { requestAnimationFrame(function () { root.classList.add('on'); }); });
    var timer = 0, input = $('.sh-search', root);
    input.addEventListener('input', function () { clearTimeout(timer); timer = setTimeout(function () { S.q = input.value.trim(); load(true); }, 320); });
    root.addEventListener('click', onClick);
  }

  function renderBody() {
    var body = $('[data-body]', root); if (!body) return;
    var h = '';
    if (!lsGet('bmn_shop_intro_v1') && !S.mine && !S.notReady) h += '<div class="intro" data-intro><span>🛡️</span><span><b>How the Shop works.</b> Tap an item to see it, then use the seller’s link to chat or buy. BMN does not handle payments, so never send money to someone you do not know. Listings are checked automatically and you can report anything that looks wrong.</span><button type="button" data-intro-x aria-label="Hide tip">×</button></div>';
    if (S.notReady) h += '<div class="state"><div class="em">🛍️</div><h3>The Shop is opening soon</h3><p>We are getting it ready. Come back in a little while.</p></div>';
    else if (S.error && !S.rows.length) h += '<div class="state"><div class="em">📡</div><h3>Could not load</h3><p>' + esc(S.error) + '</p><button type="button" class="pill" data-retry>Try again</button></div>';
    else if (!S.rows.length && !S.loading) h += '<div class="state"><div class="em">' + (S.mine ? '🏷️' : '🔎') + '</div><h3>' + (S.mine ? 'You have not listed anything yet' : (S.q || S.cat || S.link ? 'Nothing found' : 'No listings yet')) + '</h3><p>' + (S.mine ? 'Tap Sell to add an item with a photo, a price and a link where people can reach you.' : (S.q || S.cat || S.link ? 'Try a different word or clear the filters.' : 'Be the first to sell something here.')) + '</p>' + (S.mine || !(S.q || S.cat || S.link) ? '<button type="button" class="pill" data-sell>+ Sell something</button>' : '') + '</div>';
    else h += '<div class="grid">' + S.rows.map(cardHTML).join('') + '</div>' + (S.loading ? '<div class="state"><p>Loading…</p></div>' : '') + (S.next && !S.loading ? '<button type="button" class="pill more" data-more>Show more</button>' : '');
    body.innerHTML = h;
  }

  async function load(reset) {
    if (!S || S.loading && !reset) return;
    var seq = ++S.seq; S.loading = true; S.error = '';
    if (reset) { S.rows = []; S.next = null; S.notReady = false; }
    renderBody();
    try {
      var path;
      if (S.mine) path = '/mine';
      else {
        var p = ['limit=24'];
        if (S.q) p.push('q=' + encodeURIComponent(S.q)); if (S.cat) p.push('category=' + encodeURIComponent(S.cat)); if (S.link) p.push('link_type=' + encodeURIComponent(S.link));
        if (S.seller) p.push('seller=' + encodeURIComponent(S.seller === 'me' ? me() : S.seller)); if (!reset && S.next) p.push('before=' + encodeURIComponent(S.next));
        path = '/listings?' + p.join('&');
      }
      var d = await api(path);
      if (seq !== S.seq) return;
      S.rows = reset ? (d.listings || []) : S.rows.concat(d.listings || []); S.next = d.next || null;
    } catch (e) {
      if (seq !== S.seq) return;
      if (e.code === 'shop_not_ready') S.notReady = true; else if (e.status === 401 && S.mine) S.error = 'Sign in to see your listings.'; else S.error = e.message;
    }
    if (seq === S.seq) { S.loading = false; renderBody(); }
  }

  async function loadCategories() {
    try { var d = await api('/categories'); if (d.categories && d.categories.length && S) { S.cats = d.categories.map(function (c) { return [c.id, c.label]; }); var el = $('[data-cats]', root); if (el) el.innerHTML = chipsHTML(); } } catch (_) {}
  }

  /* ------------------------------------------------------------------ clicks */
  function onClick(e) {
    var t = e.target;
    var el = t.closest('[data-back],[data-mine],[data-sell],[data-cat],[data-link],[data-id],[data-more],[data-retry],[data-intro-x]'); if (!el || !root.contains(el)) return;
    if (el.hasAttribute('data-back')) return close();
    if (el.hasAttribute('data-intro-x')) { lsSet('bmn_shop_intro_v1', '1'); return renderBody(); }
    if (el.hasAttribute('data-sell')) return openSell();
    if (el.hasAttribute('data-mine')) {
      if (!me()) return needSignIn();
      S.mine = !S.mine; el.style.background = S.mine ? '#59f1e6' : ''; el.style.color = S.mine ? '#06222a' : '';
      var h = $('h2', root); h.firstChild.nodeValue = S.mine ? 'My listings' : 'Shop'; return load(true);
    }
    if (el.hasAttribute('data-more')) return load(false);
    if (el.hasAttribute('data-retry')) return load(true);
    if (el.hasAttribute('data-cat')) { S.cat = el.getAttribute('data-cat'); $('[data-cats]', root).innerHTML = chipsHTML(); return load(true); }
    if (el.hasAttribute('data-link')) { S.link = el.getAttribute('data-link'); $('[data-links]', root).innerHTML = linkChipsHTML(); return load(true); }
    var id = el.getAttribute('data-id'), r = S.rows.filter(function (x) { return x.id === id; })[0]; if (r) openDetail(r);
  }
  function needSignIn() { toast('Sign in to do this.'); try { if (window.requestCommunityAuth) window.requestCommunityAuth('shop'); } catch (_) {} }

  /* ------------------------------------------------------------------ detail */
  function openDetail(r) {
    var own = r.seller && r.seller.id === me();
    var cat = (S.cats.filter(function (c) { return c[0] === r.category; })[0] || [0, ''])[1];
    sheet('<div class="big">' + (r.image_url ? '<img alt="" decoding="async" src="' + esc(r.image_url) + '">' : '🛍️') + '</div>' +
      '<p class="price">' + esc(money(r.price, r.currency)) + '</p><h3>' + esc(r.title) + '</h3>' +
      '<div class="by"><span>' + esc(cat) + '</span><span>·</span><span>' + esc(LINK_NAMES[r.link_type] || 'Link') + '</span>' + (r.seller ? '<span>·</span><span>by ' + esc(r.seller.name) + '</span>' : '') + '</div>' +
      (r.description ? '<p class="desc">' + esc(r.description) + '</p>' : '') +
      '<button type="button" class="btn pri" data-open>' + (r.link_type === 'whatsapp' ? 'Chat on WhatsApp' : r.link_type === 'website' ? 'Visit website' : 'Open ' + esc(LINK_NAMES[r.link_type] || 'link')) + ' ↗</button>' +
      (own ? '<button type="button" class="btn bad" data-del>Delete this listing</button>' : '<button type="button" class="btn" data-report>Report this listing</button>') +
      '<button type="button" class="btn" data-x>Close</button>',
      function (el, close) {
        el.addEventListener('click', function (e) {
          var b = e.target.closest('[data-open],[data-del],[data-report]'); if (!b) return;
          if (b.hasAttribute('data-open')) { close(); setTimeout(function () { confirmLeave(r); }, 280); }
          else if (b.hasAttribute('data-report')) { close(); setTimeout(function () { openReport(r); }, 280); }
          else if (b.hasAttribute('data-del')) {
            if (b.getAttribute('data-sure') !== '1') { b.setAttribute('data-sure', '1'); b.textContent = 'Tap again to delete'; return; }
            b.disabled = true;
            api('/listings/' + encodeURIComponent(r.id), { method: 'DELETE' }).then(function () { S.rows = S.rows.filter(function (x) { return x.id !== r.id; }); renderBody(); toast('Listing deleted.'); close(); }).catch(function (er) { b.disabled = false; toast(er.message); });
          }
        });
      });
  }

  function confirmLeave(r) {
    var url = String(r.link_url || ''), host = hostOf(url);
    if (!/^https:\/\//i.test(url) || !host) return toast('This link cannot be opened.');
    sheet('<h3>You are leaving BMN</h3><p class="sub">You are going to <b>' + esc(host) + '</b>. BMN does not handle payments or deliveries and cannot vouch for sellers.</p>' +
      '<div class="warn"><b>Stay safe</b><ul class="tips"><li>Do not pay before you are sure the seller is real.</li><li>Never share passwords, codes (OTP) or card details.</li><li>Meet in a public place for local items.</li></ul></div>' +
      '<button type="button" class="btn pri" data-go>Continue to ' + esc(host) + '</button><button type="button" class="btn" data-x>Cancel</button>',
      function (el, close) {
        $('[data-go]', el).addEventListener('click', function () { close(); try { var w = window.open(url, '_blank', 'noopener,noreferrer'); if (w) w.opener = null; } catch (_) {} });
      });
  }

  function openReport(r) {
    if (!me()) return needSignIn();
    sheet('<h3>Report this listing</h3><p class="sub">What is wrong with it? Three reports from different people remove it right away.</p>' +
      '<select aria-label="Reason"><option value="scam">Looks like a scam</option><option value="prohibited">Not allowed (weapons, drugs, adult, illegal)</option><option value="link">Dangerous or broken link</option><option value="other">Something else</option></select>' +
      '<p class="err" data-err></p><button type="button" class="btn pri" data-send>Send report</button><button type="button" class="btn" data-x>Cancel</button>',
      function (el, close) {
        $('[data-send]', el).addEventListener('click', function () {
          var b = this; b.disabled = true;
          api('/listings/' + encodeURIComponent(r.id) + '/report', { method: 'POST', body: { reason: $('select', el).value } }).then(function (d) {
            if (d.hidden) { S.rows = S.rows.filter(function (x) { return x.id !== r.id; }); renderBody(); }
            toast('Thanks. We will take a look.'); close();
          }).catch(function (er) { b.disabled = false; $('[data-err]', el).textContent = er.message; });
        });
      });
  }

  /* ------------------------------------------------------------------ sell */
  function resizeImage(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () {
        try {
          var max = 1200, w = img.naturalWidth, h = img.naturalHeight, k = Math.min(1, max / Math.max(w, h));
          var c = D.createElement('canvas'); c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
          var g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
          c.toBlob(function (b) { URL.revokeObjectURL(url); b ? resolve(b) : reject(new Error('Could not read that photo.')); }, 'image/jpeg', 0.86);   /* re-encoding also removes location data (EXIF) */
        } catch (e) { URL.revokeObjectURL(url); reject(new Error('Could not read that photo.')); }
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('That file is not a photo we can open.')); };
      img.src = url;
    });
  }

  function openSell() {
    if (!me()) return needSignIn();
    var blob = null;
    var catOpts = S.cats.map(function (c) { return '<option value="' + esc(c[0]) + '">' + esc(c[1]) + '</option>'; }).join('');
    var linkOpts = Object.keys(LINK_NAMES).map(function (k) { return '<option value="' + k + '">' + LINK_NAMES[k] + '</option>'; }).join('');
    var curOpts = CURRENCIES.map(function (c) { return '<option>' + c + '</option>'; }).join('');
    sheet('<h3>Sell something</h3><p class="sub">Free for now. Buyers will reach you through the link you add.</p>' +
      '<label>Photo</label><div class="photo" data-photo role="button" tabindex="0"><span data-ph>📷 Tap to add a photo</span></div><input type="file" accept="image/*" hidden data-file><p class="hint">Photos are resized and location data is removed.</p>' +
      '<label>Title</label><input data-f="title" maxlength="80" placeholder="What are you selling?" autocomplete="off">' +
      '<div class="two"><div><label>Price</label><input data-f="price" inputmode="decimal" placeholder="0" autocomplete="off"></div><div><label>Currency</label><select data-f="currency">' + curOpts + '</select></div></div>' +
      '<label>Category</label><select data-f="category">' + catOpts + '</select>' +
      '<div class="two"><div><label>Link type</label><select data-f="link_type">' + linkOpts + '</select></div><div><label>Link</label><input data-f="link" inputmode="url" autocapitalize="none" autocorrect="off" placeholder="wa.me/234…" autocomplete="off"></div></div>' +
      '<p class="hint">Use https links only. Shortened links (bit.ly and similar) are not allowed.</p>' +
      '<label>Description (optional)</label><textarea data-f="description" maxlength="1000" placeholder="Size, condition, delivery…"></textarea>' +
      '<p class="err" data-err></p><button type="button" class="btn pri" data-post>Post listing</button><button type="button" class="btn" data-x>Cancel</button>',
      function (el, close) {
        var file = $('[data-file]', el), ph = $('[data-photo]', el), err = $('[data-err]', el), btn = $('[data-post]', el);
        function pick() { file.click(); }
        ph.addEventListener('click', pick); ph.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); } });
        file.addEventListener('change', function () {
          var f = file.files && file.files[0]; if (!f) return; err.textContent = '';
          resizeImage(f).then(function (b) { blob = b; ph.innerHTML = '<img alt="Your photo" src="' + URL.createObjectURL(b) + '">'; }).catch(function (e) { blob = null; err.textContent = e.message; });
        });
        function val(n) { return $('[data-f="' + n + '"]', el).value.trim(); }
        $('[data-f="link_type"]', el).addEventListener('change', function () { var l = $('[data-f="link"]', el); l.placeholder = { whatsapp: 'wa.me/234…', telegram: 't.me/yourname', instagram: 'instagram.com/yourname', website: 'https://…' }[this.value] || 'https://…'; });
        btn.addEventListener('click', async function () {
          err.textContent = '';
          var body = { title: val('title'), price: val('price').replace(/,/g, ''), currency: val('currency'), category: val('category'), link_type: val('link_type'), link: val('link'), description: val('description') };
          if (body.title.length < 3) return void (err.textContent = 'Add a title (at least 3 letters).');
          if (body.price === '' || !isFinite(Number(body.price)) || Number(body.price) < 0) return void (err.textContent = 'Add a price. Use 0 if it is free.');
          if (!body.link) return void (err.textContent = 'Add the link where people can reach you.');
          btn.disabled = true; btn.textContent = 'Checking…';
          try {
            if (blob) {
              btn.textContent = 'Uploading photo…';
              var pre = await api('/presign-image', { method: 'POST', body: { content_type: 'image/jpeg', size_bytes: blob.size } });
              var up = await fetch(pre.upload_url, { method: 'PUT', headers: pre.headers || { 'Content-Type': 'image/jpeg' }, body: blob });
              if (!up.ok) throw new Error('The photo did not upload. Try again.');
              body.image_key = pre.object_key; btn.textContent = 'Checking…';
            }
            var d = await api('/listings', { method: 'POST', body: body });
            toast('Your listing is live.'); close();
            if (S) { if (S.mine || !S.seller || S.seller === me()) { S.rows = [d.listing].concat(S.rows); renderBody(); } }
          } catch (e) {
            btn.disabled = false; btn.textContent = 'Post listing';
            if (e.code === 'shop_not_ready') err.textContent = 'The Shop is opening soon. Please try again later.';
            else if (e.reasons && e.reasons.length) err.innerHTML = e.reasons.map(function (r) { return esc(r.message); }).join('<br>');
            else err.textContent = e.message;
          }
        });
      });
  }

  /* ------------------------------------------------------------------ public */
  function open(o) {
    o = o || {};
    if (root) close();
    S = newState({ seller: o.seller === 'me' ? me() : (o.seller || null), sellerName: o.sellerName });
    build(); renderBody(); load(true); loadCategories();
  }
  function close() {
    if (!root) return;
    var r = root; root = null; S = null; r.classList.remove('on'); setTimeout(function () { r.remove(); }, 320);
  }
  D.addEventListener('keydown', function (e) { if (e.key === 'Escape' && root && !$('.bmn-shs-scrim')) close(); });

  /* the Shop button on a profile: data-act="open-shop" data-seller="<id or me>" data-name="<name>" */
  D.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-act="open-shop"]'); if (!b) return;
    e.preventDefault(); open({ seller: b.getAttribute('data-seller') || null, sellerName: b.getAttribute('data-name') || '' });
  });

  window.BMNShop = { open: open, close: function () { close(); }, _money: money };
})();
