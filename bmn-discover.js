/* BMN Spotlight — search, featured, carousels and Top Trends (Dec 2026).
   Opens from the search icon on the video feed and from any #hashtag. Friends stays in the dock as it is.
   Real data only:
   - Posts, creators and counts come from what the app already loaded from Supabase (window.cachedPosts, bmnProfiles,
     cachedLikes, cachedComments) and from two read-only database functions added by spotlight/db/004:
     public.bmn_trending() (ranked from real likes, comments, saves, reposts and unique views) and public.bmn_featured_active().
   - If 004 is not applied yet, the trends section says so and shows "Popular recent posts" ranked from the exact counts the
     app already has. Nothing is invented, padded or estimated.
   - "Featured by BMN" items are picked by the owner and always labelled. The Manage button only appears after the database
     confirms the owner (is_bmn_owner()); every manage action is checked again inside the database.
   Needs bmn-front.js (window.BMNFront). Turned off with ?front=classic, like the rest of the front-page layer. */
(function () {
  'use strict';
  var F = window.BMNFront;
  if (!F || !F.on || window.BMNSpotlightView) return;
  var esc = F.esc, num = F.num;
  var CATS = [['all', 'All'], ['entertainment', 'Entertainment'], ['sports', 'Sports'], ['music', 'Music'], ['creators', 'Creators'], ['technology', 'Technology'], ['culture', 'Culture']];
  var HOURS = 168, TTL = 60000;
  var st = { cat: 'all', q: '', trends: {}, featured: null, rpcMissing: false, featMissing: false, owner: false, built: false, prevView: 'feed' };
  var view, scroll, body, results, input, clearBtn, sheet;

  /* ---------- data from the app ---------- */
  function me() { return F.uid() ? String(F.uid()) : ''; }
  function profiles() { return window.bmnProfiles && typeof window.bmnProfiles === 'object' ? window.bmnProfiles : {}; }
  function posts() {
    var a = Array.isArray(window.cachedPosts) ? window.cachedPosts : [];
    return a.filter(function (p) { return p && p.id && (!p.status || String(p.status).toLowerCase() === 'published'); });
  }
  function playable() { var s = {}; (window.__bmnLastMapped || []).forEach(function (p) { if (p && p.id && p.src) s[String(p.id)] = p; }); return s; }
  function postById(id) { id = String(id); return posts().filter(function (p) { return String(p.id) === id; })[0] || null; }
  function caption(p) { return String((p && (p.caption || p.content || p.title)) || '').trim(); }
  function nameOf(uid) { var p = profiles()[uid] || {}; return p.display_name || p.full_name || p.username || 'BMN Community member'; }
  function handleOf(uid) { var p = profiles()[uid] || {}; return p.username ? '@' + p.username : ''; }
  function avatarOf(uid) { var p = profiles()[uid] || {}; return p.avatar_display_url || (/^https:/i.test(p.avatar_url || '') ? p.avatar_url : ''); }
  function likeCount(id) { var L = window.cachedLikes || {}; return Object.prototype.hasOwnProperty.call(L, id) ? Number(L[id]) || 0 : (window.__bmnLikesOk ? 0 : null); }
  function commentCount(id) { var C = window.cachedComments || {}; return Array.isArray(C[id]) ? C[id].length : (window.__bmnCommentsOk ? 0 : null); }
  /* A creator can be opened only if the feed already knows them (they have a playable post). */
  function knownCreator(uid) { var pl = playable(); return Object.keys(pl).some(function (k) { var p = postById(k); return p && String(p.user_id) === String(uid); }); }
  function profileKey(uid) { return me() && String(uid) === me() ? 'bmn' : String(uid); }
  function tagsOf(p) {
    var s = {}; (caption(p).match(/#[\p{L}\p{N}_]+/gu) || []).forEach(function (t) { s[t.slice(1).toLowerCase()] = 1; });
    (Array.isArray(p.tags) ? p.tags : []).forEach(function (t) { s[String(t).replace(/^#/, '').toLowerCase()] = 1; });
    return Object.keys(s);
  }

  /* ---------- server reads (read-only RPCs; missing RPC = honest fallback) ---------- */
  function missing(err) { var m = String((err && (err.message || err.code)) || ''); return /PGRST202|42883|could not find the function|does not exist/i.test(m) || (err && (err.code === 'PGRST202' || err.code === '42883')); }
  function loadTrends(cat) {
    var c = F.sb(), hit = st.trends[cat];
    if (hit && Date.now() - hit.t < TTL) return Promise.resolve(hit);
    if (!c || typeof c.rpc !== 'function') return Promise.resolve({ t: Date.now(), error: 'offline' });
    return Promise.resolve(c.rpc('bmn_trending', { p_category: cat, p_hours: HOURS, p_limit: 20 })).then(function (r) {
      if (r.error) { st.rpcMissing = !!missing(r.error); var bad = { t: Date.now(), error: r.error.message || 'error' }; if (st.rpcMissing) st.trends[cat] = bad; else st.trends[cat] = { t: Date.now() - TTL + 5000, error: bad.error }; return bad; }
      st.rpcMissing = false; var o = { t: Date.now(), data: r.data || {} }; st.trends[cat] = o; return o;
    }, function (e) { var bad = { t: Date.now() - TTL + 5000, error: (e && e.message) || 'error' }; st.trends[cat] = bad; return bad; });
  }
  function loadFeatured(force) {
    var c = F.sb();
    if (!force && st.featured && Date.now() - st.featured.t < TTL) return Promise.resolve(st.featured.items);
    if (!c || typeof c.rpc !== 'function') return Promise.resolve([]);
    return Promise.resolve(c.rpc('bmn_featured_active')).then(function (r) {
      if (r.error) { st.featMissing = missing(r.error); st.featured = { t: Date.now(), items: [] }; return []; }
      var items = (r.data && Array.isArray(r.data.items) ? r.data.items : []).filter(function (x) { return x && x.id && x.headline; });
      st.featured = { t: Date.now(), items: items }; return items;
    }, function () { return []; });
  }

  /* ---------- small renderers ---------- */
  var IC = {
    back: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    info: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M12 11v6M12 7.5v.5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
    search: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M16 16l4 4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
    x: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
    play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l10.5-6.5z" fill="currentColor"/></svg>',
    out: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 5h5v5M19 5l-8 8M18 14v4a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h4" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>'
  };
  /* Media: thumbnail if there is one; otherwise the video itself, loaded only when the tile scrolls into view and never played. */
  function media(p, cls) {
    var pl = playable()[String(p.id)], thumb = p.thumbnail_display_url || (pl && pl.poster) || '';
    if (thumb) return '<img class="' + cls + '" src="' + esc(thumb) + '" alt="" loading="lazy" decoding="async">';
    var src = (pl && pl.src) || (/^(https?:|blob:)/i.test(p.media_display_url || '') ? p.media_display_url : '');
    return src ? '<video class="' + cls + '" data-lazy-src="' + esc(src) + '" muted playsinline preload="none" disablepictureinpicture tabindex="-1" aria-hidden="true"></video>' : '<span class="' + cls + ' is-empty"></span>';
  }
  function avatar(uid, size) {
    var a = avatarOf(uid), n = nameOf(uid);
    return '<span class="bsp-av" style="--s:' + (size || 44) + 'px">' + (a ? '<img src="' + esc(a) + '" alt="" loading="lazy">' : '<b>' + esc((n[0] || 'B').toUpperCase()) + '</b>') + '</span>';
  }
  function postAttrs(p) { return playable()[String(p.id)] ? ' data-act="tile" data-id="' + esc(p.id) + '"' : ' data-spot="unplayable"'; }
  function statLine(o, words) {
    var out = [];
    [['likes', 'like', 'likes'], ['comments', 'comment', 'comments'], ['saves', 'save', 'saves'], ['reposts', 'repost', 'reposts'], ['views', 'view', 'views'], ['new_followers', 'new follower', 'new followers']].forEach(function (k) {
      var v = o[k[0]]; if (v == null || !isFinite(Number(v))) return; v = Number(v); if (!v && !(words && words.indexOf(k[0]) >= 0)) return;
      out.push(num(v) + ' ' + (v === 1 ? k[1] : k[2]));
    });
    return out.join(' · ');
  }

  function hero(item, trendTop) {
    if (item) {
      var p = item.post_id ? postById(item.post_id) : null, isLink = item.item_type === 'link', isCreator = item.item_type === 'creator';
      var cover = item.cover_url && /^https:/i.test(item.cover_url) ? '<img class="bsp-hero-m" src="' + esc(item.cover_url) + '" alt="" loading="lazy">' : p ? media(p, 'bsp-hero-m') : isCreator ? '<span class="bsp-hero-m is-creator">' + avatar(item.user_id, 96) + '</span>' : '<span class="bsp-hero-m is-empty"></span>';
      var attrs = p ? postAttrs(p) : isLink ? ' data-spot="link" data-url="' + esc(item.link_url) + '"' : isCreator && knownCreator(item.user_id) ? ' data-act="open-profile" data-u="' + esc(profileKey(item.user_id)) + '"' : ' data-spot="unplayable"';
      return '<button type="button" class="bsp-hero"' + attrs + '>' + cover + '<span class="bsp-hero-shade"></span>' +
        '<span class="bsp-hero-t"><span class="bsp-badge is-feat">Featured by BMN</span><strong>' + esc(item.headline) + '</strong>' +
        (item.blurb ? '<span class="bsp-hero-b">' + esc(item.blurb) + '</span>' : '') +
        '<span class="bsp-hero-cta">' + (isLink ? IC.out + 'Open' : isCreator ? 'View creator' : IC.play + 'Watch') + '</span></span></button>';
    }
    if (trendTop) {
      var q = postById(trendTop.post_id); if (!q) return '';
      return '<button type="button" class="bsp-hero"' + postAttrs(q) + '>' + media(q, 'bsp-hero-m') + '<span class="bsp-hero-shade"></span>' +
        '<span class="bsp-hero-t"><span class="bsp-badge">#1 this week · ranked automatically</span><strong>' + esc(caption(q).replace(/#[\p{L}\p{N}_]+/gu, '').trim() || 'Top post this week') + '</strong>' +
        '<span class="bsp-hero-b">' + esc(nameOf(q.user_id)) + (statLine(trendTop) ? ' · ' + esc(statLine(trendTop)) : '') + '</span>' +
        '<span class="bsp-hero-cta">' + IC.play + 'Watch</span></span></button>';
    }
    return '';
  }
  function rail(title, sub, cards, id) {
    if (!cards.length) return '';
    return '<section class="bsp-sec"' + (id ? ' id="' + id + '"' : '') + '><div class="bsp-sec-h"><h3>' + esc(title) + '</h3>' + (sub ? '<span>' + esc(sub) + '</span>' : '') + '</div><div class="bsp-rail" role="list">' + cards.join('') + '</div></section>';
  }
  function videoCard(p, badge, extra) {
    return '<button type="button" class="bsp-card" role="listitem"' + postAttrs(p) + '>' + media(p, 'bsp-card-m') +
      (badge ? '<span class="bsp-badge is-feat">' + esc(badge) + '</span>' : '') +
      '<span class="bsp-card-t"><strong>' + esc(caption(p) || 'BMN video') + '</strong><span>' + esc(nameOf(p.user_id)) + (extra ? ' · ' + esc(extra) : '') + '</span></span></button>';
  }
  function linkCard(it) {
    return '<button type="button" class="bsp-card is-link" role="listitem" data-spot="link" data-url="' + esc(it.link_url) + '">' +
      (it.cover_url && /^https:/i.test(it.cover_url) ? '<img class="bsp-card-m" src="' + esc(it.cover_url) + '" alt="" loading="lazy">' : '<span class="bsp-card-m is-empty"></span>') +
      '<span class="bsp-badge is-feat">Featured by BMN</span><span class="bsp-card-t"><strong>' + esc(it.headline) + '</strong><span>' + esc(it.blurb || hostOf(it.link_url)) + '</span></span></button>';
  }
  function creatorCard(uid, line, featured) {
    var can = knownCreator(uid);
    return '<button type="button" class="bsp-cr" role="listitem"' + (can ? ' data-act="open-profile" data-u="' + esc(profileKey(uid)) + '"' : ' data-spot="unplayable"') + '>' +
      avatar(uid, 64) + '<strong>' + esc(nameOf(uid)) + '</strong><span>' + esc(line || handleOf(uid)) + '</span>' + (featured ? '<em class="bsp-badge is-feat">Featured</em>' : '') + '</button>';
  }
  function hostOf(u) { try { return new URL(u).host; } catch (_) { return ''; } }

  /* ---------- main render ---------- */
  function renderBody() {
    if (!body) return;
    var feat = (st.featured && st.featured.items) || [], allT = st.trends.all && st.trends.all.data, crT = st.trends.creators && st.trends.creators.data;
    var heroItem = feat.filter(function (x) { return x.slot === 'hero' && (x.item_type !== 'post' || postById(x.post_id)); })[0] || null;
    var tPosts = allT && Array.isArray(allT.posts) ? allT.posts.filter(function (r) { return postById(r.post_id); }) : [];
    var html = hero(heroItem, heroItem ? null : tPosts[0]);

    var featCards = feat.filter(function (x) { return x !== heroItem; }).map(function (x) {
      if (x.item_type === 'post') { var p = postById(x.post_id); return p ? videoCard(p, 'Featured by BMN') : ''; }
      if (x.item_type === 'link') return /^https:/i.test(x.link_url || '') ? linkCard(x) : '';
      return '';
    }).filter(Boolean);
    if (window.BMNReads && window.BMNReads.known()) html += '<section class="bsp-sec" id="bspReads"><div class="bsp-sec-h"><h3>Reads</h3></div><button type="button" class="bsp-link" data-reads-open="1" style="display:block;width:100%;text-align:left;padding:14px 16px;border-radius:16px">Read and write books, chapter by chapter, and save them for offline \u203A</button></section>';
    html += rail('Featured by BMN', 'Picked by the BMN team', featCards);

    var shownHero = heroItem ? null : (tPosts[0] && tPosts[0].post_id);
    var trendCards = tPosts.filter(function (r) { return r.post_id !== shownHero; }).slice(0, 10).map(function (r) { return videoCard(postById(r.post_id), '', num(r.likes) ? num(r.likes) + ' likes' : ''); });
    if (!allT && st.rpcMissing) trendCards = fallbackRank().slice(0, 10).map(function (r) { return videoCard(r.p, '', r.likes ? num(r.likes) + ' likes' : ''); });
    html += rail(allT ? 'Trending videos' : 'Popular recent videos', allT ? 'Last 7 days' : 'From posts loaded on BMN', trendCards);

    var seen = {}, crCards = [];
    feat.filter(function (x) { return x.item_type === 'creator' && x.user_id; }).forEach(function (x) { seen[x.user_id] = 1; crCards.push(creatorCard(x.user_id, x.headline, true)); });
    (crT && Array.isArray(crT.creators) ? crT.creators : []).forEach(function (c) { if (seen[c.user_id] || !profiles()[c.user_id]) return; seen[c.user_id] = 1; crCards.push(creatorCard(c.user_id, statLine({ likes: c.likes, new_followers: c.new_followers }) || handleOf(c.user_id))); });
    if (!crT) creatorsFromLoaded().forEach(function (c) { if (seen[c.uid]) return; seen[c.uid] = 1; crCards.push(creatorCard(c.uid, c.posts + (c.posts === 1 ? ' post' : ' posts'))); });
    html += rail('Creators', crT ? 'Most engaged this week' : 'With recent posts', crCards.slice(0, 12));

    html += '<section class="bsp-sec" id="bspTrends"><div class="bsp-sec-h"><h3>Top Trends</h3><button type="button" class="bsp-link" data-spot="info">How this works</button></div>' +
      '<div class="bsp-chips" role="tablist" aria-label="Trend category">' + CATS.map(function (c) { return '<button type="button" role="tab" data-spot-cat="' + c[0] + '" aria-selected="' + (st.cat === c[0]) + '">' + c[1] + '</button>'; }).join('') + '</div>' +
      '<div class="bsp-rank" id="bspRank" aria-live="polite">' + rankHTML() + '</div></section>';

    var tags = allT && Array.isArray(allT.tags) ? allT.tags.slice(0, 10) : [];
    if (tags.length) html += '<section class="bsp-sec"><div class="bsp-sec-h"><h3>Trending hashtags</h3><span>Last 7 days</span></div><div class="bsp-tags">' +
      tags.map(function (t) { return '<button type="button" data-act="tag" data-tag="' + esc(t.tag) + '">#' + esc(t.tag) + '<small>' + num(t.posts) + (Number(t.posts) === 1 ? ' post' : ' posts') + '</small></button>'; }).join('') + '</div></section>';

    if (!posts().length) html = '<p class="bsp-empty">Nothing to show yet. Posts appear here as soon as BMN has loaded them.</p>' + html;
    body.innerHTML = html;
    lazyMedia(body);
  }
  function rankHTML() {
    var T = st.trends[st.cat], d = T && T.data;
    if (!T) return '<p class="bsp-note">Loading…</p>';
    if (!d) {
      if (!st.rpcMissing) return '<p class="bsp-note">Trends could not load. Check your connection and try again. <button type="button" class="bsp-link" data-spot="retry">Retry</button></p>';
      if (st.cat !== 'all') return '<p class="bsp-note">Category trends need the Spotlight update on the BMN server. Showing nothing rather than a guess.</p>';
      var fb = fallbackRank().slice(0, 10);
      return '<p class="bsp-note">Popular recent posts, ranked by the likes and comments BMN has loaded. Full Top Trends turn on with the Spotlight server update.</p>' +
        (fb.length ? '<ol class="bsp-list">' + fb.map(function (r, i) { return row(i + 1, r.p, statLine({ likes: r.likes, comments: r.comments }, ['likes', 'comments'])); }).join('') + '</ol>' : '<p class="bsp-note">No activity yet.</p>');
    }
    if (st.cat === 'creators') {
      var cs = (d.creators || []).filter(function (c) { return profiles()[c.user_id]; }).slice(0, 10);
      if (!cs.length) return '<p class="bsp-note">No creator activity in the last 7 days yet.</p>';
      return '<ol class="bsp-list">' + cs.map(function (c, i) {
        var can = knownCreator(c.user_id);
        return '<li><button type="button" class="bsp-row"' + (can ? ' data-act="open-profile" data-u="' + esc(profileKey(c.user_id)) + '"' : ' data-spot="unplayable"') + '><b class="bsp-n">' + (i + 1) + '</b>' + avatar(c.user_id, 44) +
          '<span class="bsp-row-t"><strong>' + esc(nameOf(c.user_id)) + '</strong><span>' + esc(statLine({ likes: c.likes, comments: c.comments, views: c.views, new_followers: c.new_followers }) || handleOf(c.user_id)) + '</span></span></button></li>';
      }).join('') + '</ol><p class="bsp-foot">Last 7 days · updated ' + esc(timeAgo(d.generated_at)) + '</p>';
    }
    var ps = (d.posts || []).filter(function (r) { return postById(r.post_id); }).slice(0, 10);
    if (!ps.length) return '<p class="bsp-note">No ' + (st.cat === 'all' ? '' : esc(label(st.cat)) + ' ') + 'posts with activity in the last 7 days yet.</p>';
    return '<ol class="bsp-list">' + ps.map(function (r, i) { return row(i + 1, postById(r.post_id), statLine(r, ['likes'])); }).join('') + '</ol><p class="bsp-foot">Last 7 days · updated ' + esc(timeAgo(d.generated_at)) + '</p>';
  }
  function row(n, p, stats) {
    return '<li><button type="button" class="bsp-row"' + postAttrs(p) + '><b class="bsp-n">' + n + '</b>' + media(p, 'bsp-row-m') +
      '<span class="bsp-row-t"><strong>' + esc(caption(p) || 'BMN video') + '</strong><span>' + esc(nameOf(p.user_id)) + (stats ? ' · ' + esc(stats) : '') + '</span></span></button></li>';
  }
  function label(c) { return (CATS.filter(function (x) { return x[0] === c; })[0] || [c, c])[1]; }
  function timeAgo(iso) { var t = Date.parse(iso); if (!isFinite(t)) return 'just now'; var m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : Math.round(m / 60) + ' h ago'; }
  /* Fallback without 004: posts from the last 7 days ranked by exact like + comment counts the app already loaded. Posts with none are left out. */
  function fallbackRank() {
    var since = Date.now() - HOURS * 3600e3;
    return posts().filter(function (p) { var t = Date.parse(p.created_at); return !isFinite(t) || t >= since; }).map(function (p) {
      var l = likeCount(p.id), c = commentCount(p.id); return { p: p, likes: l, comments: c, s: (l || 0) * 3 + (c || 0) * 4 };
    }).filter(function (r) { return r.s > 0; }).sort(function (a, b) { return b.s - a.s; });
  }
  function creatorsFromLoaded() {
    var by = {}; posts().forEach(function (p) { if (!p.user_id || !profiles()[p.user_id]) return; (by[p.user_id] = by[p.user_id] || { uid: p.user_id, posts: 0 }).posts++; });
    return Object.keys(by).map(function (k) { return by[k]; }).sort(function (a, b) { return b.posts - a.posts; });
  }
  var io = null;
  function lazyMedia(box) {
    var vids = box.querySelectorAll('video[data-lazy-src]'); if (!vids.length) return;
    if (!('IntersectionObserver' in window)) { vids.forEach(load); return; }
    io = io || new IntersectionObserver(function (es) { es.forEach(function (e) { if (e.isIntersecting) { io.unobserve(e.target); load(e.target); } }); }, { root: scroll, rootMargin: '200px' });
    vids.forEach(function (v) { io.observe(v); });
    function load(v) { var s = v.getAttribute('data-lazy-src'); if (!s) return; v.removeAttribute('data-lazy-src'); v.preload = 'metadata'; v.src = s + (s.indexOf('#') < 0 ? '#t=0.1' : ''); }
  }

  /* ---------- search over loaded posts and creators ---------- */
  function search(q) {
    st.q = String(q || '').trim(); input && (input.value = st.q); clearBtn && (clearBtn.hidden = !st.q);
    var ev = document.getElementById('bspEvents'); if (ev) ev.hidden = !!st.q;
    if (!st.q) { results.hidden = true; results.innerHTML = ''; body.hidden = false; return; }
    var s = st.q.toLowerCase(), tag = s[0] === '#' ? s.slice(1) : null;
    var P = posts().filter(function (p) { return tag ? tagsOf(p).indexOf(tag) >= 0 : (caption(p).toLowerCase().indexOf(s) >= 0 || tagsOf(p).some(function (t) { return t.indexOf(s) >= 0; }) || nameOf(p.user_id).toLowerCase().indexOf(s) >= 0); });
    var C = tag ? [] : Object.keys(profiles()).filter(function (id) { var p = profiles()[id] || {}; return [p.display_name, p.full_name, p.username].some(function (v) { return v && String(v).toLowerCase().indexOf(s) >= 0; }); }).slice(0, 12);
    var h = '';
    if (C.length) h += '<section class="bsp-sec"><div class="bsp-sec-h"><h3>Creators</h3></div><div class="bsp-rail" role="list">' + C.map(function (id) { return creatorCard(id, handleOf(id)); }).join('') + '</div></section>';
    h += '<section class="bsp-sec"><div class="bsp-sec-h"><h3>' + (tag ? '#' + esc(tag) : 'Videos') + '</h3><span>' + P.length + (P.length === 1 ? ' post' : ' posts') + '</span></div>' +
      (P.length ? '<div class="bsp-grid">' + P.slice(0, 60).map(function (p) { return '<button type="button" class="bsp-tile"' + postAttrs(p) + '>' + media(p, 'bsp-tile-m') + '<span>' + esc(nameOf(p.user_id)) + '</span></button>'; }).join('') + '</div>'
        : '<p class="bsp-note">No posts match “' + esc(st.q) + '”.</p>') +
      '<p class="bsp-foot">Searching the latest posts loaded on BMN.</p></section>';
    results.innerHTML = h; results.hidden = false; body.hidden = true; lazyMedia(results);
  }

  /* ---------- view mount + open/close ---------- */
  function build() {
    var stage = document.getElementById('lgttStage'); if (!stage) return false;
    if (st.built && document.getElementById('bmnSpotlight')) return true;
    view = document.createElement('section');
    view.className = 'lgtt-view bsp'; view.id = 'bmnSpotlight'; view.dataset.v = 'spotlight'; view.hidden = true; view.setAttribute('aria-label', 'Spotlight');
    view.innerHTML = '<div class="lgtt-scroll bsp-scroll" id="bspScroll"><header class="bsp-h">' +
      '<button type="button" class="bsp-ib" data-spot="back" aria-label="Back to videos">' + IC.back + '</button><h2>Spotlight</h2>' +
      '<button type="button" class="bsp-ib bsp-manage" data-spot="manage" hidden>Manage</button>' +
      '<button type="button" class="bsp-ib" data-spot="info" aria-label="How Spotlight works">' + IC.info + '</button></header>' +
      '<label class="bsp-search">' + IC.search + '<input id="bspSearch" type="search" placeholder="Search videos, creators, #tags" aria-label="Search BMN" autocomplete="off" enterkeyhint="search"><button type="button" class="bsp-clear" data-spot="clear" aria-label="Clear search" hidden>' + IC.x + '</button></label>' +
      '<div class="bmn-sp-stack bsp-events" id="bspEvents" aria-label="BMN Spotlight events"></div>' +
      '<div class="bsp-results" id="bspResults" hidden></div><div class="bsp-body" id="bspBody"></div></div>';
    var prof = stage.querySelector('[data-v="profile"]'); stage.insertBefore(view, prof || null);
    scroll = view.querySelector('#bspScroll'); body = view.querySelector('#bspBody'); results = view.querySelector('#bspResults');
    input = view.querySelector('#bspSearch'); clearBtn = view.querySelector('.bsp-clear');
    var tmr = 0; input.addEventListener('input', function () { clearTimeout(tmr); tmr = setTimeout(function () { search(input.value); }, 160); });
    input.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); search(input.value); input.blur(); } });
    view.addEventListener('click', onClick);
    st.built = true; return true;
  }
  function open(q) {
    if (!build() || !window.LGTT || typeof window.LGTT.setView !== 'function') return false;
    var stage = document.getElementById('lgttStage'), cur = stage && stage.dataset.view;
    if (cur && cur !== 'spotlight') st.prevView = cur;
    if (!document.getElementById('lgtt').classList.contains('is-open') && window.LGTT.open) window.LGTT.open('feed');
    window.LGTT.setView('spotlight');
    search(q || '');
    if (!q && scroll) scroll.scrollTop = 0;
    renderBody();
    try { window.dispatchEvent(new Event('bmn-spotlight-open')); } catch (_) {}   // admin events (bmn-spotlight.js) fill #bspEvents
    Promise.all([loadFeatured(), loadTrends('all'), loadTrends('creators'), st.cat !== 'all' && st.cat !== 'creators' ? loadTrends(st.cat) : null]).then(function () { if (isOpen()) { renderBody(); if (st.q) search(st.q); } });
    F.isOwner().then(function (o) { st.owner = !!o; var b = view.querySelector('.bsp-manage'); if (b) b.hidden = !o; });
    return true;
  }

  /* Search field morph (reference: iOS 26 Files/Messages search): the glass pill grows out of the search button into the full field while the icon
     and text blur in. Clip-path + opacity/blur only, one Web Animation, sampled from a damped spring (period ~0.34 s, damping ~0.8). Skipped for
     reduced motion, for #tag opens and when the button position is unknown. */
  function springFrames(n, period, zeta) {
    var w = 2 * Math.PI / period, wd = w * Math.sqrt(1 - zeta * zeta), out = [], T = period * 1.3;
    for (var i = 0; i <= n; i++) { var t = i / n * T, v = 1 - Math.exp(-zeta * w * t) * (Math.cos(wd * t) + (zeta * w / wd) * Math.sin(wd * t)); out.push(i === n ? 1 : v); }
    return { v: out, ms: T * 1000 };
  }
  function morphField(from) {
    try {
      if (!from || !view || !view.isConnected || typeof Element.prototype.animate !== 'function') return;
      var root = document.documentElement; if (root.classList.contains('bmn-reduce-motion') || (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches)) return;
      var f = view.querySelector('.bsp-search'); if (!f) return;
      var fr = f.getBoundingClientRect(); if (!fr.width || !fr.height) return;
      var cx = from.left + from.width / 2, cy = from.top + from.height / 2, sz = Math.min(from.width, from.height, fr.height);
      var l0 = Math.max(0, Math.min(fr.width - sz, cx - fr.left - sz / 2)), t0 = Math.max(0, (fr.height - sz) / 2), r0 = Math.max(0, fr.width - l0 - sz), b0 = Math.max(0, fr.height - t0 - sz);
      var sp = springFrames(28, .34, .8), kf = sp.v.map(function (v, i) {
        var k = function (a) { return a * (1 - v); };
        return { offset: i / 28, clipPath: 'inset(' + k(t0).toFixed(2) + 'px ' + k(r0).toFixed(2) + 'px ' + k(b0).toFixed(2) + 'px ' + k(l0).toFixed(2) + 'px round ' + (12 + (sz / 2 - 12) * (1 - Math.min(1, v))).toFixed(2) + 'px)' };
      });
      f.animate(kf, { duration: sp.ms, easing: 'linear', fill: 'backwards' });
      var kids = f.children; for (var i = 0; i < kids.length; i++) kids[i].animate([{ opacity: 0, filter: 'blur(8px)' }, { opacity: 0, filter: 'blur(8px)', offset: .22 }, { opacity: 1, filter: 'blur(0)' }], { duration: 420, easing: 'cubic-bezier(.2,.7,.2,1)', fill: 'backwards' });
    } catch (_) {}
  }
  function isOpen() { var s = document.getElementById('lgttStage'); return !!(s && s.dataset.view === 'spotlight'); }
  function back() { closeSheet(); window.LGTT.setView(st.prevView && st.prevView !== 'spotlight' ? st.prevView : 'feed'); }
  function setCat(c) {
    st.cat = c; view.querySelectorAll('[data-spot-cat]').forEach(function (b) { b.setAttribute('aria-selected', String(b.dataset.spotCat === c)); });
    var box = view.querySelector('#bspRank'); if (box) box.innerHTML = rankHTML();
    loadTrends(c).then(function () { if (st.cat === c && box && box.isConnected) { box.innerHTML = rankHTML(); lazyMedia(box); } });
  }
  function onClick(e) {
    var a = e.target.closest('[data-spot],[data-spot-cat]'); if (!a || !view.contains(a)) return;
    if (a.dataset.spotCat) { F.haptic('tick'); setCat(a.dataset.spotCat); return; }
    switch (a.dataset.spot) {
      case 'back': back(); break;
      case 'clear': search(''); input.focus(); break;
      case 'info': infoSheet(); break;
      case 'retry': st.trends = {}; open(st.q); break;
      case 'manage': manageSheet(); break;
      case 'link': { var u = a.dataset.url || ''; if (/^https:\/\//i.test(u)) window.open(u, '_blank', 'noopener'); break; }
      case 'unplayable': F.toast('This one can’t be opened here yet.', 'info'); break;
    }
  }

  /* Search icon and #hashtags open Spotlight (capture phase, before the older Discover/Friends routing). Friends in the dock is unchanged. */
  document.addEventListener('click', function (e) {
    var t = e.target && e.target.closest ? e.target.closest('#lgtt [data-act="goto-discover"], #lgtt [data-act="tag"]') : null;
    if (!t) return;
    var q = t.dataset.act === 'tag' ? '#' + String(t.dataset.tag || '').toLowerCase() : '';
    var fromRect = t.dataset.act === 'tag' ? null : t.getBoundingClientRect();
    if (!open(q)) return;
    if (fromRect) requestAnimationFrame(function () { morphField(fromRect); });
    e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
    if (!q) setTimeout(function () { try { if (matchMedia('(hover: hover)').matches) input.focus({ preventScroll: true }); } catch (_) {} }, 200);
  }, true);
  /* Leave Spotlight cleanly when a dock button is used (the existing Views take over). */
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && sheet) closeSheet(); });

  /* ---------- sheets ---------- */
  function openSheet(title, html) {
    closeSheet();
    sheet = document.createElement('div'); sheet.className = 'bsp-sheet-wrap';
    sheet.innerHTML = '<div class="bsp-sheet-bg" data-sheet="close"></div><div class="bsp-sheet" role="dialog" aria-modal="true" aria-label="' + esc(title) + '"><div class="bsp-sheet-h"><h3>' + esc(title) + '</h3><button type="button" class="bsp-ib" data-sheet="close" aria-label="Close">' + IC.x + '</button></div><div class="bsp-sheet-b">' + html + '</div></div>';
    (document.getElementById('lgtt') || document.body).appendChild(sheet);
    sheet.addEventListener('click', function (e) { if (e.target.closest('[data-sheet="close"]')) closeSheet(); });
    requestAnimationFrame(function () { sheet && sheet.classList.add('is-in'); });
    return sheet.querySelector('.bsp-sheet-b');
  }
  function closeSheet() { if (sheet) { sheet.remove(); sheet = null; } }
  function infoSheet() {
    openSheet('How Spotlight works',
      '<p><strong>Top Trends</strong> are ranked automatically from the last 7 days of real activity on BMN: likes, comments, saves, reposts and unique views. Comments, saves and reposts count a little more than likes, and newer posts get a small boost so the list keeps moving.</p>' +
      '<p>A creator’s activity on their own posts is not counted. Unpublished posts never appear. Categories come from a post’s hashtags and category.</p>' +
      '<p><strong>Featured by BMN</strong> items are chosen by the BMN team and are always labelled. They are never mixed into the automatic ranking.</p>' +
      '<p>Counts are exact. If something can’t be measured yet, Spotlight leaves it out rather than guessing.</p>');
  }

  /* ---------- owner: Manage Spotlight (server checks every action) ---------- */
  function manageSheet() {
    var box = openSheet('Manage Spotlight', '<p class="bsp-note">Checking access…</p>');
    F.isOwner().then(function (ok) {
      if (!ok) { box.innerHTML = '<p class="bsp-note">Only the BMN owner can manage Spotlight.</p>'; return; }
      var c = F.sb();
      Promise.resolve(c.rpc('bmn_featured_list')).then(function (r) {
        if (r.error) { box.innerHTML = '<p class="bsp-note">' + (missing(r.error) ? 'Featured items need database migration 004 (spotlight/db/004_bmn_spotlight_trends.up.sql). Nothing has been changed.' : esc(r.error.message || 'Could not load featured items.')) + '</p>'; return; }
        drawManage(box, Array.isArray(r.data) ? r.data : []);
      });
    });
  }
  function drawManage(box, items) {
    var opts = posts().filter(function (p) { return playable()[String(p.id)]; }).slice(0, 80);
    var creators = Object.keys(profiles()).slice(0, 200);
    box.innerHTML =
      '<div class="bsp-mlist">' + (items.length ? items.map(function (x) {
        return '<div class="bsp-mrow" data-id="' + esc(x.id) + '"><span><strong>' + esc(x.headline) + '</strong><small>' + esc(x.item_type) + ' · ' + esc(x.slot || 'carousel') + ' · <b class="st-' + esc(x.status) + '">' + esc(x.status) + '</b>' + (x.starts_at ? ' · from ' + esc(String(x.starts_at).slice(0, 16).replace('T', ' ')) : '') + (x.ends_at ? ' · until ' + esc(String(x.ends_at).slice(0, 16).replace('T', ' ')) : '') + '</small></span>' +
          '<span class="bsp-mact">' + (x.status !== 'published' ? '<button type="button" data-m="published">Publish</button>' : '<button type="button" data-m="paused">Pause</button>') + '<button type="button" data-m="delete" class="is-danger">Delete</button></span></div>';
      }).join('') : '<p class="bsp-note">Nothing featured yet. Top Trends run automatically either way.</p>') + '</div>' +
      '<form class="bsp-form" novalidate><h4>Add a featured item</h4>' +
      '<label>Type<select name="item_type"><option value="post">Video</option><option value="creator">Creator</option><option value="link">Event or campaign link</option></select></label>' +
      '<label data-for="post">Video<select name="post_id">' + opts.map(function (p) { return '<option value="' + esc(p.id) + '">' + esc((caption(p) || 'Video').slice(0, 60)) + ' — ' + esc(nameOf(p.user_id)) + '</option>'; }).join('') + '</select></label>' +
      '<label data-for="creator" hidden>Creator<select name="user_id">' + creators.map(function (id) { return '<option value="' + esc(id) + '">' + esc(nameOf(id)) + (handleOf(id) ? ' (' + esc(handleOf(id)) + ')' : '') + '</option>'; }).join('') + '</select></label>' +
      '<label data-for="link" hidden>Link (https)<input name="link_url" type="url" inputmode="url" placeholder="https://"></label>' +
      '<label>Headline<input name="headline" maxlength="90" required></label>' +
      '<label>Short description (optional)<input name="blurb" maxlength="240"></label>' +
      '<label>Cover image (https, optional)<input name="cover_url" type="url" inputmode="url" placeholder="https://"></label>' +
      '<div class="bsp-form-2"><label>Placement<select name="slot"><option value="carousel">Carousel</option><option value="hero">Top banner</option></select></label><label>Priority<input name="priority" type="number" min="-100" max="100" value="0"></label></div>' +
      '<div class="bsp-form-2"><label>Starts (optional)<input name="starts_at" type="datetime-local"></label><label>Ends (optional)<input name="ends_at" type="datetime-local"></label></div>' +
      '<p class="bsp-err" role="alert" hidden></p><button type="submit" class="bsp-primary">Save as draft</button><p class="bsp-foot">Drafts stay private until you publish them. Every change is recorded.</p></form>';
    var form = box.querySelector('form'), typeSel = form.elements.item_type;
    typeSel.addEventListener('change', function () { form.querySelectorAll('[data-for]').forEach(function (l) { l.hidden = l.dataset.for !== typeSel.value; }); });
    form.addEventListener('submit', function (e) {
      e.preventDefault(); var E = form.elements, err = form.querySelector('.bsp-err'); err.hidden = true;
      var t = E.item_type.value, item = { item_type: t, slot: E.slot.value, headline: E.headline.value.trim(), blurb: E.blurb.value.trim() || null, cover_url: E.cover_url.value.trim() || null, priority: parseInt(E.priority.value, 10) || 0 };
      if (t === 'post') item.post_id = E.post_id.value; if (t === 'creator') item.user_id = E.user_id.value; if (t === 'link') item.link_url = E.link_url.value.trim();
      ['starts_at', 'ends_at'].forEach(function (k) { var v = E[k].value; if (v) { var d = new Date(v); if (!isNaN(d)) item[k] = d.toISOString(); } });
      var bad = !item.headline ? 'Add a headline.' : (t === 'link' && !/^https:\/\//i.test(item.link_url || '')) ? 'The link must start with https://' : (item.cover_url && !/^https:\/\//i.test(item.cover_url)) ? 'The cover image must start with https://' : (t === 'post' && !item.post_id) ? 'Choose a video.' : '';
      if (bad) { err.textContent = bad; err.hidden = false; return; }
      var btn = form.querySelector('[type=submit]'); btn.disabled = true;
      Promise.resolve(F.sb().rpc('bmn_featured_save', { p_item: item })).then(function (r) {
        btn.disabled = false;
        if (r.error) { err.textContent = r.error.message || 'Could not save.'; err.hidden = false; return; }
        F.toast('Saved as draft', 'check'); manageSheet();
      });
    });
    box.querySelectorAll('.bsp-mrow [data-m]').forEach(function (b) {
      b.addEventListener('click', function () {
        var id = b.closest('.bsp-mrow').dataset.id, m = b.dataset.m, c = F.sb();
        if (m === 'delete' && !window.confirm('Delete this featured item? This cannot be undone.')) return;
        b.disabled = true;
        var call = m === 'delete' ? c.rpc('bmn_featured_delete', { p_id: id }) : c.rpc('bmn_featured_set_status', { p_id: id, p_status: m });
        Promise.resolve(call).then(function (r) {
          if (r.error) { b.disabled = false; F.toast(r.error.message || 'Not allowed', 'info'); return; }
          F.toast(m === 'delete' ? 'Deleted' : m === 'published' ? 'Published' : 'Paused', 'check');
          st.featured = null; loadFeatured(true).then(function () { if (isOpen()) renderBody(); }); manageSheet();
        });
      });
    });
  }

  window.BMNSpotlightView = { open: open, search: search, isOpen: isOpen, version: '1.0.0' };
})();
