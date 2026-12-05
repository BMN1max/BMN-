// Seeds the front-page fixture with a small, clearly synthetic test data set (TEST ONLY: never shipped, never sent to Supabase).
const API = 'http://localhost:8130';
const U = { A: 'aaaaaaaa-0000-4000-8000-000000000001', B: 'bbbbbbbb-0000-4000-8000-000000000002', C: 'cccccccc-0000-4000-8000-000000000003', D: 'dddddddd-0000-4000-8000-000000000004' };
const P = i => 'p0000000-0000-4000-8000-00000000000' + i;
const ago = h => new Date(Date.now() - h * 3600e3).toISOString();
const post = async (p, b) => (await fetch(API + p, { method: 'POST', body: JSON.stringify(b || {}) })).json();
async function seed(opts = {}) {
  await post('/reset');
  if (opts.flags) await post('/flags', opts.flags);
  const ext = opts.ext || 'webm';
  const posts = [
    { id: P(1), user_id: U.B, caption: 'Test clip one #football #afcon', hours: 5 },
    { id: P(2), user_id: U.C, caption: 'Test clip two #afrobeats #dance', hours: 20 },
    { id: P(3), user_id: U.D, caption: 'Test clip three #comedy', hours: 50 },
    { id: P(4), user_id: U.B, caption: 'Test clip four #tech #ai', hours: 90 },
    { id: P(5), user_id: U.C, caption: 'Test clip five #lagos #food', hours: 400 }
  ].slice(0, opts.n || 5).map((p, k) => ({ id: p.id, user_id: p.user_id, title: 'Community post', caption: p.caption, content: p.caption, media_url: API + '/media/clip' + (k + 1) + '.' + ext, thumbnail_url: API + '/media/thumb' + (k + 1) + '.jpg', status: 'published', tags: [], category: null, views: 0, created_at: ago(p.hours), updated_at: ago(p.hours) }));
  const likes = [], comments = [], post_views = [], post_saves = [], post_reposts = [];
  const L = (pid, uids, h) => uids.forEach(u => likes.push({ post_id: pid, user_id: u, created_at: ago(h) }));
  L(P(1), [U.A, U.C, U.D], 2); L(P(2), [U.A, U.B], 10); L(P(3), [U.A], 40); L(P(5), [U.A, U.B, U.D], 300);
  comments.push({ id: crypto.randomUUID(), post_id: P(1), user_id: U.C, content: 'test comment', created_at: ago(1) });
  comments.push({ id: crypto.randomUUID(), post_id: P(2), user_id: U.D, content: 'test comment 2', created_at: ago(3) });
  [U.A, U.B, U.C].forEach(u => post_views.push({ post_id: P(1), user_id: u, created_at: ago(1) }));
  post_views.push({ post_id: P(2), user_id: U.A, created_at: ago(5) });
  post_saves.push({ post_id: P(2), user_id: U.B, created_at: ago(4) });
  posts.forEach(p => { p.views = post_views.filter(v => v.post_id === p.id).length; });
  await post('/seedrows', { posts: posts.filter(Boolean), likes, comments, post_views, post_saves, post_reposts, bmn_admins: [{ user_id: U.D, role: 'owner' }], ...(opts.extra || {}) });
  return { U, P, posts };
}
module.exports = { seed, U, P, API };
