// Stand-ins for read RPCs / views used by the front page, Spotlight and Settings. TEST FIXTURE ONLY.
// They follow the SQL in spotlight/db/004_bmn_spotlight_trends.up.sql closely enough to test the browser code;
// the SQL itself is tested separately against PostgreSQL (spotlight/db/run_trends_tests.sh).
const crypto = require('crypto');
const OWNER = 'dddddddd-0000-4000-8000-000000000004';

function T(DB, t) { return DB.tables[t] || (DB.tables[t] = []); }
const hours = h => Date.now() - h * 3600e3;

function query(DB, q) {
  if (q.table === 'post_like_counts' && q.op === 'select') {   // security_invoker view in the baseline: count(*) per post_id
    const by = {}; T(DB, 'likes').forEach(l => { by[l.post_id] = (by[l.post_id] || 0) + 1; });
    let rows = Object.keys(by).map(k => ({ post_id: k, like_count: by[k] }));
    (q.filters || []).forEach(f => { if (f.k === 'in') rows = rows.filter(r => f.v.map(String).includes(String(r[f.col]))); });
    return { data: rows };
  }
  if (q.table === 'user_blocks' && q.op === 'select') {          // RLS: own rows only
    return null;
  }
  return null;
}

const CAT = {   // mirrors the seed rows of bmn_trend_category_tags in migration 004
  sports: ['sports', 'football', 'soccer', 'basketball', 'nba', 'afcon', 'worldcup', 'boxing', 'athletics', 'premierleague'],
  music: ['music', 'afrobeats', 'amapiano', 'song', 'cover', 'dance', 'concert', 'rap', 'gospel'],
  entertainment: ['entertainment', 'comedy', 'skit', 'movie', 'film', 'tv', 'nollywood', 'celebrity', 'meme'],
  technology: ['tech', 'technology', 'ai', 'coding', 'gadgets', 'iphone', 'android', 'startup'],
  culture: ['culture', 'fashion', 'food', 'lagos', 'naija', 'travel', 'art', 'history', 'language']
};
function tagsOf(p) {
  const raw = [p.caption, p.content, p.title].filter(Boolean).join(' ');
  const set = new Set((raw.match(/#[\p{L}\p{N}_]+/gu) || []).map(t => t.slice(1).toLowerCase()));
  (p.tags || []).forEach(t => set.add(String(t).replace(/^#/, '').toLowerCase()));
  return [...set];
}
function categoriesOf(p) {
  const out = new Set(); const c = String(p.category || '').toLowerCase().trim(); if (CAT[c]) out.add(c);
  const tg = tagsOf(p); Object.keys(CAT).forEach(k => { if (tg.some(t => CAT[k].includes(t))) out.add(k); });
  return [...out];
}

function trending(DB, a) {
  if (DB.flags.trendsRpc === false) return { error: { code: 'PGRST202', message: 'Could not find the function public.bmn_trending' } };
  const hrs = Math.min(720, Math.max(1, a.p_hours || 168)), since = hours(hrs), lim = Math.min(50, Math.max(1, a.p_limit || 20));
  const cat = String(a.p_category || 'all').toLowerCase();
  const inWin = r => Date.parse(r.created_at) >= since;
  const cnt = (t, id) => T(DB, t).filter(r => r.post_id === id && inWin(r)).length;
  const uv = id => new Set(T(DB, 'post_views').filter(r => r.post_id === id && inWin(r)).map(r => r.user_id)).size;
  let posts = T(DB, 'posts').filter(p => p.status === 'published');
  if (cat !== 'all' && cat !== 'creators') posts = posts.filter(p => categoriesOf(p).includes(cat));
  const rows = posts.map(p => {
    const likes = cnt('likes', p.id), comments = cnt('comments', p.id), saves = cnt('post_saves', p.id), reposts = cnt('post_reposts', p.id), views = uv(p.id);
    const raw = likes * 3 + comments * 4 + saves * 4 + reposts * 5 + views;
    const age = (Date.now() - Date.parse(p.created_at)) / 3600e3;
    return { post_id: p.id, user_id: p.user_id, likes, comments, saves, reposts, views, score: +(raw / Math.pow(age / 24 + 2, 0.8)).toFixed(4), categories: categoriesOf(p) };
  }).filter(r => r.likes + r.comments + r.saves + r.reposts + r.views > 0).sort((x, y) => y.score - x.score);
  if (cat === 'creators') {
    const by = {}; rows.forEach(r => { const o = by[r.user_id] || (by[r.user_id] = { user_id: r.user_id, posts: 0, likes: 0, comments: 0, saves: 0, reposts: 0, views: 0, score: 0 }); o.posts++; ['likes', 'comments', 'saves', 'reposts', 'views', 'score'].forEach(k => o[k] += r[k]); });
    T(DB, 'follows').filter(inWin).forEach(f => { const o = by[f.following_id] || (by[f.following_id] = { user_id: f.following_id, posts: 0, likes: 0, comments: 0, saves: 0, reposts: 0, views: 0, score: 0 }); o.new_followers = (o.new_followers || 0) + 1; o.score += 6; });
    const list = Object.values(by).map(o => Object.assign({ new_followers: 0 }, o, { score: +o.score.toFixed(4) })).sort((x, y) => y.score - x.score).slice(0, lim);
    return { data: { window_hours: hrs, category: cat, generated_at: new Date().toISOString(), creators: list, posts: [], tags: [] } };
  }
  const tagScore = {}; rows.forEach(r => { const p = T(DB, 'posts').find(x => x.id === r.post_id); tagsOf(p).forEach(t => { tagScore[t] = (tagScore[t] || 0) + 1; }); });
  const tags = Object.keys(tagScore).map(t => ({ tag: t, posts: tagScore[t] })).sort((x, y) => y.posts - x.posts || (x.tag < y.tag ? -1 : 1)).slice(0, 12);
  return { data: { window_hours: hrs, category: cat, generated_at: new Date().toISOString(), posts: rows.slice(0, lim), tags, creators: [] } };
}

function featuredActive(DB) {
  if (DB.flags.featuredRpc === false) return { error: { code: 'PGRST202', message: 'Could not find the function public.bmn_featured_active' } };
  const now = Date.now();
  const items = T(DB, 'bmn_featured').filter(f => f.status === 'published' && (!f.starts_at || Date.parse(f.starts_at) <= now) && (!f.ends_at || Date.parse(f.ends_at) > now))
    .filter(f => f.item_type !== 'post' || T(DB, 'posts').some(p => p.id === f.post_id && p.status === 'published'))
    .sort((a, b) => (b.priority || 0) - (a.priority || 0))
    .map(f => ({ id: f.id, item_type: f.item_type, slot: f.slot, post_id: f.post_id || null, user_id: f.user_id || null, headline: f.headline, blurb: f.blurb || null, link_url: f.link_url || null, cover_url: f.cover_url || null, category: f.category || null, priority: f.priority || 0, starts_at: f.starts_at || null, ends_at: f.ends_at || null }));
  return { data: { now: new Date().toISOString(), items: items.slice(0, 20) } };
}

function ownerOnly(uid) { return uid === OWNER ? null : { error: { code: '42501', message: 'Only the BMN owner can manage featured content.' } }; }

function rpc(DB, name, args, uid) {
  if (name === 'is_bmn_owner') return { data: uid === OWNER };
  if (name === 'increment_post_view_once') {
    const p = T(DB, 'posts').find(x => x.id === args.p_post_id); if (!p) return { data: null };
    if (!T(DB, 'post_views').some(v => v.post_id === p.id && v.user_id === uid)) { T(DB, 'post_views').push({ post_id: p.id, user_id: uid, created_at: new Date().toISOString() }); p.views = (p.views || 0) + 1; }
    return { data: p.views };
  }
  if (name === 'bmn_spotlight_active') { if (DB.flags.spotlightRpc === false) return { error: { code: 'PGRST202', message: 'missing' } }; return { data: { now: new Date().toISOString(), items: (DB.tables.bmn_spotlights || []).filter(s => s.status === 'published' && (args.p_surface !== 'profile' || s.show_on_profiles)) } }; }
  if (name === 'bmn_trending') return trending(DB, args || {});
  if (name === 'bmn_featured_active') return featuredActive(DB);
  if (name === 'bmn_featured_list') { const d = ownerOnly(uid); if (d) return d; return { data: T(DB, 'bmn_featured').slice().sort((a, b) => (b.priority || 0) - (a.priority || 0)) }; }
  if (name === 'bmn_featured_save') {
    const d = ownerOnly(uid); if (d) return d; const a = args.p_item || {};
    if (!['post', 'creator', 'link'].includes(a.item_type)) return { error: { code: '23514', message: 'item_type must be post, creator or link' } };
    if (!a.headline || !String(a.headline).trim()) return { error: { code: '23514', message: 'A headline is required.' } };
    if (a.item_type === 'link' && !/^https:\/\//i.test(a.link_url || '')) return { error: { code: '23514', message: 'Links must start with https://' } };
    if (a.item_type === 'post' && !T(DB, 'posts').some(p => p.id === a.post_id)) return { error: { code: '22023', message: 'That post does not exist.' } };
    const t = T(DB, 'bmn_featured'); let row = a.id && t.find(x => x.id === a.id);
    if (!row) { row = { id: crypto.randomUUID(), status: 'draft', created_at: new Date().toISOString(), created_by: uid }; t.push(row); }
    Object.assign(row, { item_type: a.item_type, slot: a.slot || 'carousel', post_id: a.post_id || null, user_id: a.user_id || null, headline: String(a.headline).trim(), blurb: a.blurb || null, link_url: a.link_url || null, cover_url: a.cover_url || null, category: a.category || null, priority: +a.priority || 0, starts_at: a.starts_at || null, ends_at: a.ends_at || null, updated_at: new Date().toISOString() });
    return { data: row.id };
  }
  if (name === 'bmn_featured_set_status') { const d = ownerOnly(uid); if (d) return d; const row = T(DB, 'bmn_featured').find(x => x.id === args.p_id); if (!row) return { error: { message: 'not found' } }; row.status = args.p_status; return { data: null }; }
  if (name === 'bmn_featured_delete') { const d = ownerOnly(uid); if (d) return d; DB.tables.bmn_featured = T(DB, 'bmn_featured').filter(x => x.id !== args.p_id); return { data: null }; }
  return null;
}
module.exports = { rpc, query, OWNER };
