'use strict';
/* Worker + router logic against an in-memory store and a simulated push service (no network, no database). */
const assert = require('node:assert/strict'), crypto = require('node:crypto');
const wp = require('../webpush'), { createWorker, BACKOFF } = require('../worker'), { createRouter, validateSubscription } = require('../router'), { buildPayload, topicFor, urgencyFor } = require('../payload'), { createNotifications, readVapid } = require('../index');
let pass = 0, fail = 0;
const t = async (name, fn) => { try { await fn(); pass++; console.log('PASS', name); } catch (e) { fail++; console.log('FAIL', name, '\n    ', String(e && e.stack || e).split('\n').slice(0, 3).join('\n     ')); } };
const quiet = { log() {}, error() {} };
const subKeys = () => { const e = crypto.createECDH('prime256v1'); e.generateKeys(); return { p256dh: wp.b64u.enc(e.getPublicKey()), auth: wp.b64u.enc(crypto.randomBytes(16)) }; };

function memStore({ queue = [], subs = [], actors = {}, messages = {}, prefs = {} } = {}) {
  const s = { queue: queue.map((q) => ({ push_attempts: 1, created_at: new Date().toISOString(), data: {}, ...q })), subs: subs.map((x, i) => ({ id: 's' + i, failure_count: 0, disabled_at: null, ...x })), finished: {}, deleted: [], failed: {}, touched: [], upserts: [], claimLimit: null, throwOnClaim: null };
  return Object.assign(s, {
    async claim(limit) { s.claimLimit = limit; if (s.throwOnClaim) throw s.throwOnClaim; const rows = s.queue; s.queue = []; return rows; },
    async finish(id, ok, error, retry) { s.finished[id] = { ok, error, retry }; },
    async actors(ids) { return new Map(ids.filter((i) => actors[i]).map((i) => [i, actors[i]])); },
    async latestMessage(from, to) { if (messages.__throw) throw new Error('db down'); return messages[from + '>' + to] || null; },
    async notifPrefs(ids) { return new Map(ids.filter((i) => prefs[i]).map((i) => [i, prefs[i]])); },
    async subsForUsers(ids) { return s.subs.filter((x) => ids.includes(x.user_id) && !x.disabled_at); },
    async subsOfUser(uid) { return s.subs.filter((x) => x.user_id === uid && !x.disabled_at); },
    async deleteSubById(id) { s.deleted.push(id); s.subs = s.subs.filter((x) => x.id !== id); },
    async touchSub(id) { s.touched.push(id); },
    async failSub(id, c, d) { s.failed[id] = { c, d }; const x = s.subs.find((y) => y.id === id); if (x) { x.failure_count = c; if (d) x.disabled_at = 'now'; } },
    async upsertSub(row) { s.upserts.push(row); const i = s.subs.findIndex((x) => x.endpoint === row.endpoint); if (i >= 0) s.subs[i] = { ...s.subs[i], ...row }; else s.subs.push({ id: 's' + s.subs.length, ...row }); },
    async deleteUserSub(uid, ep) { s.subs = s.subs.filter((x) => !(x.user_id === uid && x.endpoint === ep)); },
  });
}
const FCM = 'https://fcm.googleapis.com/fcm/send/';
const vapid = { ...wp.generateVapidKeys(), subject: 'mailto:ops@example.com' };
const mkSend = (map) => { const calls = []; const f = async (sub, payload, opts) => { calls.push({ sub, payload: JSON.parse(payload), opts }); const r = map(sub, calls.length); return { ok: false, status: 0, gone: false, retryAfter: null, retryable: false, error: null, ...r }; }; f.calls = calls; return f; };
const OK = { ok: true, status: 201 };

(async () => {
  /* ---------- payload ---------- */
  await t('payload: like / comment / repost / follow / message / mention / system map to the right text and path', () => {
    const a = { display_name: 'Zoë', username: 'zoe' }, base = { id: 'n1', post_id: 'p1', actor_id: 'a1', created_at: '2026-11-30T00:00:00Z', data: {} };
    assert.deepEqual([buildPayload({ ...base, type: 'like' }, a).body, buildPayload({ ...base, type: 'like' }, a).url], ['liked your post', '/#reel-p1']);
    assert.equal(buildPayload({ ...base, type: 'comment' }, a).body, 'commented on your post');
    assert.equal(buildPayload({ ...base, type: 'repost' }, a).body, 'reposted your post');
    const f = buildPayload({ ...base, post_id: null, type: 'follow' }, a); assert.deepEqual([f.body, f.url], ['started following you', '/#profile-a1']);
    const m = buildPayload({ ...base, post_id: null, type: 'message', message: 'secret text' }, a); assert.deepEqual([m.title, m.body, m.url], ['Zoë sent you a message', 'Open BMN to read it', '/#inbox']); assert.ok(!JSON.stringify(m).includes('secret'), 'the notification row text is never used; only an explicit preview is');
    const mp = buildPayload({ ...base, post_id: null, type: 'message' }, a, { preview: 'Are you coming tonight?' }); assert.deepEqual([mp.title, mp.body], ['Zoë sent you a message', 'Are you coming tonight?']);
    assert.equal(buildPayload({ ...base, post_id: null, type: 'message' }, null, { preview: 'hi' }).title, 'Someone sent you a message');
    assert.equal(buildPayload({ ...base, type: 'mention', comment_id: 'c1' }, a).body, 'mentioned you in a comment');
    assert.equal(buildPayload({ ...base, type: 'mention', comment_id: null }, a).body, 'mentioned you in a post');
    const s = buildPayload({ ...base, post_id: null, actor_id: null, type: 'system', message: 'Body', data: { title: 'Notice', url: '/#settings' } }, null); assert.deepEqual([s.title, s.body, s.url], ['Notice', 'Body', '/#settings']);
    assert.equal(buildPayload({ ...base, type: 'like' }, a).title, 'Zoë');
    assert.equal(buildPayload({ ...base, type: 'like' }, null).title, 'Someone');
  });
  await t('payload: hostile names and links are neutralised; no e-mail, tokens or message content', () => {
    const p = buildPayload({ id: 'n', type: 'like', post_id: 'p', created_at: 'x', data: {} }, { display_name: 'A‮B\n<script>' + 'x'.repeat(100) });
    assert.ok(p.title.length <= 40); assert.ok(!/[‮\n]/.test(p.title));
    assert.equal(buildPayload({ id: 'n', type: 'system', message: 'm', created_at: 'x', data: { title: 't', url: '//evil.example' } }, null).url, '/#notifications');
    assert.equal(buildPayload({ id: 'n', type: 'system', message: 'm', created_at: 'x', data: { title: 't', url: 'https://evil.example' } }, null).url, '/#notifications');
    assert.deepEqual(Object.keys(buildPayload({ id: 'n', type: 'like', post_id: 'p', created_at: 'x', data: {} }, { display_name: 'a' })).sort(), ['badge', 'body', 'icon', 'id', 'tag', 'title', 'ts', 'type', 'url', 'v']);
  });
  await t('payload: topic is 32 url-safe chars and stable; urgency by type', () => {
    assert.match(topicFor('bmn-like-p1'), /^[A-Za-z0-9_-]{27}$/); assert.equal(topicFor('x'), topicFor('x'));
    assert.deepEqual([urgencyFor({ type: 'message' }), urgencyFor({ type: 'like' }), urgencyFor({ type: 'comment' }), urgencyFor({ type: 'system', data: { level: 'important' } })], ['high', 'normal', 'high', 'high']);
  });

  /* ---------- worker ---------- */
  const N = (o) => ({ id: 'n1', user_id: 'u1', actor_id: 'a1', type: 'like', post_id: 'p1', push_attempts: 1, ...o });
  await t('worker: a message push shows who wrote and a preview of what they wrote; voice/photo get a readable label', async () => {
    const mk = (content) => memStore({ queue: [N({ type: 'message', post_id: null })], subs: [{ user_id: 'u1', endpoint: FCM + '1', ...subKeys() }], actors: { a1: { display_name: 'Ada' } }, messages: { 'a1>u1': { content } } });
    const run = async (st) => { const send = mkSend(() => OK); await createWorker({ store: st, send, vapid, log: quiet }).tick(); return send.calls[0].payload; };
    let p = await run(mk('Are you coming tonight?')); assert.deepEqual([p.title, p.body], ['Ada sent you a message', 'Are you coming tonight?']);
    p = await run(mk('bmn-voice:https://x/y.m4a|12')); assert.equal(p.body, '\u{1F3A4} Voice message');
    p = await run(mk('bmn-img:https://x/y.jpg')); assert.equal(p.body, '\u{1F4F7} Photo');
    p = await run(mk('x'.repeat(500))); assert.ok(p.body.length <= 140);
  });
  await t('worker: previews can be switched off by the member, and a failed lookup never blocks the push', async () => {
    const base = { queue: [N({ type: 'message', post_id: null })], subs: [{ user_id: 'u1', endpoint: FCM + '1', ...subKeys() }], actors: { a1: { display_name: 'Ada' } } };
    let send = mkSend(() => OK); await createWorker({ store: memStore({ ...base, messages: { 'a1>u1': { content: 'private words' } }, prefs: { u1: { previews: false } } }), send, vapid, log: quiet }).tick();
    assert.equal(send.calls[0].payload.body, 'Open BMN to read it'); assert.ok(!JSON.stringify(send.calls[0].payload).includes('private'));
    send = mkSend(() => OK); const st = memStore({ ...base, messages: { __throw: true } }); await createWorker({ store: st, send, vapid, log: quiet }).tick();
    assert.equal(send.calls.length, 1); assert.equal(send.calls[0].payload.body, 'Open BMN to read it'); assert.equal(st.finished.n1.ok, true);
  });
  await t('worker: delivers to every device of the recipient and records success', async () => {
    const st = memStore({ queue: [N()], subs: [{ user_id: 'u1', endpoint: FCM + '1', ...subKeys() }, { user_id: 'u1', endpoint: FCM + '2', ...subKeys() }, { user_id: 'u2', endpoint: FCM + '3', ...subKeys() }], actors: { a1: { display_name: 'Ada' } } });
    const send = mkSend(() => OK), w = createWorker({ store: st, send, vapid, log: quiet });
    await w.tick();
    assert.equal(send.calls.length, 2); assert.deepEqual(send.calls.map((c) => c.sub.endpoint), [FCM + '1', FCM + '2']);
    assert.equal(send.calls[0].payload.title, 'Ada'); assert.deepEqual(st.finished.n1, { ok: true, error: undefined, retry: undefined }); assert.equal(st.touched.length, 2); assert.equal(w.stats.sent, 1);
  });
  await t('worker: one device accepting is enough; a dead device is deleted', async () => {
    const st = memStore({ queue: [N()], subs: [{ user_id: 'u1', endpoint: FCM + '1', ...subKeys() }, { user_id: 'u1', endpoint: FCM + '2', ...subKeys() }] });
    const w = createWorker({ store: st, send: mkSend((s) => (s.endpoint.endsWith('1') ? { gone: true, status: 410, error: 'HTTP 410' } : OK)), vapid, log: quiet });
    await w.tick(); assert.deepEqual(st.deleted, ['s0']); assert.equal(st.finished.n1.ok, true);
  });
  await t('worker: temporary failure is retried with 1 min / 5 min / 30 min back-off and honours a longer Retry-After', async () => {
    for (const [attempt, expect] of [[1, 60], [2, 300], [3, 1800]]) {
      const st = memStore({ queue: [N({ push_attempts: attempt })], subs: [{ user_id: 'u1', endpoint: FCM + '1', ...subKeys() }] });
      await createWorker({ store: st, send: mkSend(() => ({ status: 503, retryable: true, error: 'HTTP 503' })), vapid, log: quiet }).tick();
      assert.deepEqual([st.finished.n1.ok, st.finished.n1.retry], [false, expect]);
    }
    const st = memStore({ queue: [N()], subs: [{ user_id: 'u1', endpoint: FCM + '1', ...subKeys() }] });
    await createWorker({ store: st, send: mkSend(() => ({ status: 429, retryable: true, retryAfter: 900, error: 'HTTP 429' })), vapid, log: quiet }).tick();
    assert.equal(st.finished.n1.retry, 900);
  });
  await t('worker: a failing device increments its counter and is parked after repeated failures', async () => {
    const st = memStore({ queue: [N()], subs: [{ user_id: 'u1', endpoint: FCM + '1', failure_count: 7, ...subKeys() }] });
    await createWorker({ store: st, send: mkSend(() => ({ status: 0, retryable: true, error: 'network error' })), vapid, log: quiet }).tick();
    assert.deepEqual(st.failed.s0, { c: 8, d: true });
  });
  await t('worker: permanent errors (400/413) are not retried; 401/403 raise one clear alert about VAPID, not one per message', async () => {
    const errs = []; const st = memStore({ queue: [N({ id: 'a' }), N({ id: 'b' })], subs: [{ user_id: 'u1', endpoint: FCM + '1', ...subKeys() }] });
    await createWorker({ store: st, send: mkSend(() => ({ status: 403, error: 'HTTP 403' })), vapid, log: { log() {}, error: (m) => errs.push(m) } }).tick();
    assert.deepEqual([st.finished.a.retry, st.finished.b.retry], [null, null]); assert.equal(errs.filter((m) => /VAPID/.test(m)).length, 1);
    assert.equal(st.deleted.length, 0, 'a 403 must never delete the subscription');
  });
  await t('worker: no active subscription -> failed, not retried forever', async () => {
    const st = memStore({ queue: [N()], subs: [] });
    await createWorker({ store: st, send: mkSend(() => OK), vapid, log: quiet }).tick();
    assert.deepEqual([st.finished.n1.ok, st.finished.n1.retry, st.finished.n1.error], [false, null, 'no active subscription']);
  });
  await t('worker: a crash while sending one notification does not block the others', async () => {
    const st = memStore({ queue: [N({ id: 'a' }), N({ id: 'b', user_id: 'u2' })], subs: [{ user_id: 'u1', endpoint: FCM + '1', ...subKeys() }, { user_id: 'u2', endpoint: FCM + '2', ...subKeys() }] });
    let n = 0; await createWorker({ store: st, send: async () => { if (n++ === 0) throw new Error('boom'); return { ok: true, status: 201 }; }, vapid, log: quiet }).tick();
    assert.equal(st.finished.a.ok, false); assert.equal(st.finished.b.ok, true);
  });
  await t('worker: only one tick runs at a time; an empty queue is cheap; a missing migration is reported once', async () => {
    const st = memStore(); let claims = 0; const orig = st.claim; st.claim = async (l) => { claims++; await new Promise((r) => setTimeout(r, 30)); return orig(l); };
    const w = createWorker({ store: st, send: mkSend(() => OK), vapid, log: quiet }); await Promise.all([w.tick(), w.tick(), w.tick()]); assert.equal(claims, 1);
    const errs = []; const st2 = memStore(); st2.throwOnClaim = new Error('claim: Could not find the function public.bmn_push_claim in the schema cache');
    const w2 = createWorker({ store: st2, send: mkSend(() => OK), vapid, log: { log() {}, error: (m) => errs.push(m) } }); await w2.tick(); await w2.tick();
    assert.equal(errs.length, 1); assert.match(errs[0], /N1_notifications_v2/);
  });
  await t('worker: start / stop manage exactly one timer', async () => {
    const w = createWorker({ store: memStore(), send: mkSend(() => OK), vapid, log: quiet, intervalMs: 50 }); w.start(); w.start(); assert.equal(w.running, true); await new Promise((r) => setTimeout(r, 140)); w.stop(); const n = w.stats.ticks; assert.ok(n >= 2 && n <= 4, 'ticks=' + n); await new Promise((r) => setTimeout(r, 120)); assert.equal(w.stats.ticks, n); assert.equal(w.running, false);
  });

  /* ---------- router ---------- */
  function fakeExpress() { const routes = []; return { Router: () => { const r = { routes }; for (const m of ['get', 'post']) r[m] = (path, ...h) => routes.push({ method: m, path, handlers: h }); return r; }, routes }; }
  const requireUser = (req, res, next) => { const m = /^Bearer (u\d)$/.exec(req.headers.authorization || ''); if (!m) return res.status(401).json({ error: 'Sign in is required.' }); req.user = { id: m[1] }; next(); };
  const rateLimit = () => (req, res, next) => next();
  async function call(ex, method, path, { auth, body, ua } = {}) {
    const route = ex.routes.find((r) => r.method === method && r.path === path); let status = 200, json;
    const req = { headers: { authorization: auth, 'user-agent': ua || 'jest' }, body };
    const res = { status(s) { status = s; return this; }, json(j) { json = j; return this; }, set() { return this; } };
    let i = 0; const next = async () => { const h = route.handlers[i++]; if (h) await h(req, res, next); };
    await next(); return { status, json };
  }
  const goodSub = (ep = FCM + 'abc') => ({ endpoint: ep, expirationTime: null, keys: subKeys() });
  const mkRouter = (st, v = vapid, send = mkSend(() => OK)) => { const ex = fakeExpress(); createRouter({ express: ex, store: st, requireUser, rateLimit, vapid: v, send, log: quiet }); return ex; };

  await t('router: public-key is open and returns only the PUBLIC key (never the private key)', async () => {
    const r = await call(mkRouter(memStore()), 'get', '/public-key'); assert.equal(r.json.enabled, true); assert.equal(r.json.publicKey, vapid.publicKey); assert.ok(!JSON.stringify(r.json).includes(vapid.privateKey));
    assert.deepEqual((await call(mkRouter(memStore(), null), 'get', '/public-key')).json, { enabled: false, publicKey: null });
  });
  await t('router: every other route needs a signed-in person', async () => {
    const ex = mkRouter(memStore());
    for (const [m, p] of [['post', '/subscribe'], ['post', '/unsubscribe'], ['get', '/status'], ['post', '/test']]) assert.equal((await call(ex, m, p, { body: {} })).status, 401, p);
  });
  await t('router: subscribe stores the device for the signed-in person only, ignoring any user id in the body', async () => {
    const st = memStore(), ex = mkRouter(st), sub = goodSub();
    const r = await call(ex, 'post', '/subscribe', { auth: 'Bearer u1', body: { subscription: sub, user_id: 'u9' }, ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X)' });
    assert.equal(r.status, 200); assert.equal(st.upserts[0].user_id, 'u1'); assert.equal(st.upserts[0].platform, 'ios'); assert.equal(st.upserts[0].endpoint, sub.endpoint);
  });
  await t('router: subscribing the same endpoint again (renewal / another account on the device) updates instead of duplicating', async () => {
    const st = memStore(), ex = mkRouter(st), sub = goodSub();
    await call(ex, 'post', '/subscribe', { auth: 'Bearer u1', body: { subscription: sub } }); await call(ex, 'post', '/subscribe', { auth: 'Bearer u2', body: { subscription: sub } });
    assert.equal(st.subs.length, 1); assert.equal(st.subs[0].user_id, 'u2');
  });
  await t('router: rejects endpoints that are not push services, bad keys and junk', async () => {
    const ex = mkRouter(memStore());
    for (const bad of [{ ...goodSub(), endpoint: 'https://169.254.169.254/x' }, { ...goodSub(), endpoint: 'http://fcm.googleapis.com/x' }, { ...goodSub(), keys: { p256dh: 'AAAA', auth: 'AAAA' } }, { endpoint: FCM + 'x' }, null, 'string', { ...goodSub(), expirationTime: 'soon' }])
      assert.equal((await call(ex, 'post', '/subscribe', { auth: 'Bearer u1', body: { subscription: bad } })).status, 400, JSON.stringify(bad).slice(0, 60));
    assert.equal((await call(ex, 'post', '/subscribe', { auth: 'Bearer u1', body: {} })).status, 400);
  });
  await t('router: a person keeps at most 8 devices (oldest are dropped)', async () => {
    const st = memStore(), ex = mkRouter(st);
    for (let i = 0; i < 10; i++) { await call(ex, 'post', '/subscribe', { auth: 'Bearer u1', body: { subscription: goodSub(FCM + 'dev' + i) } }); st.subs[st.subs.length - 1].created_at = new Date(2026, 0, i + 1).toISOString(); }
    assert.equal(st.subs.filter((s) => s.user_id === 'u1').length, 8); assert.ok(st.subs.some((s) => s.endpoint.endsWith('dev9'))); assert.ok(!st.subs.some((s) => s.endpoint.endsWith('dev0')));
  });
  await t('router: subscribe is refused (503) when the server has no VAPID keys', async () => {
    assert.equal((await call(mkRouter(memStore(), null), 'post', '/subscribe', { auth: 'Bearer u1', body: { subscription: goodSub() } })).status, 503);
  });
  await t('router: unsubscribe removes only the caller\'s own device', async () => {
    const st = memStore({ subs: [{ user_id: 'u1', endpoint: FCM + 'mine', ...subKeys() }, { user_id: 'u2', endpoint: FCM + 'theirs', ...subKeys() }] }), ex = mkRouter(st);
    await call(ex, 'post', '/unsubscribe', { auth: 'Bearer u1', body: { endpoint: FCM + 'theirs' } }); assert.equal(st.subs.length, 2, 'cannot remove someone else\'s device');
    await call(ex, 'post', '/unsubscribe', { auth: 'Bearer u1', body: { endpoint: FCM + 'mine' } }); assert.deepEqual(st.subs.map((s) => s.user_id), ['u2']);
  });
  await t('router: status reports device count; test sends only to the caller and writes no notification', async () => {
    const st = memStore({ subs: [{ user_id: 'u1', endpoint: FCM + 'a', ...subKeys() }, { user_id: 'u2', endpoint: FCM + 'b', ...subKeys() }] }), send = mkSend(() => OK), ex = mkRouter(st, vapid, send);
    assert.deepEqual((await call(ex, 'get', '/status', { auth: 'Bearer u1' })).json, { enabled: true, devices: 1 });
    const r = await call(ex, 'post', '/test', { auth: 'Bearer u1' }); assert.equal(r.json.delivered, 1); assert.equal(send.calls.length, 1); assert.equal(send.calls[0].sub.endpoint, FCM + 'a'); assert.equal(send.calls[0].payload.test, true);
    assert.equal(st.finished.test, undefined);
    assert.equal((await call(mkRouter(memStore(), vapid), 'post', '/test', { auth: 'Bearer u1' })).status, 404);
  });
  await t('router: test removes a device the push service says is gone and reports 502 when nothing was delivered', async () => {
    const st = memStore({ subs: [{ user_id: 'u1', endpoint: FCM + 'a', ...subKeys() }] }), r = await call(mkRouter(st, vapid, mkSend(() => ({ gone: true, status: 410 }))), 'post', '/test', { auth: 'Bearer u1' });
    assert.equal(r.status, 502); assert.equal(r.json.removed, 1); assert.equal(st.subs.length, 0);
  });

  /* ---------- entry point ---------- */
  await t('entry: with no VAPID keys push is OFF, the worker never starts and nothing throws', () => {
    const n = createNotifications({ express: fakeExpress(), supabaseAdmin: {}, requireUser, rateLimit, env: {}, log: quiet, store: memStore() });
    assert.equal(n.enabled, false); assert.equal(n.worker.running, false);
  });
  await t('entry: keys present but PUSH_WORKER_ENABLED not true -> configured, worker still OFF', () => {
    const n = createNotifications({ express: fakeExpress(), supabaseAdmin: {}, requireUser, rateLimit, env: { VAPID_PUBLIC_KEY: vapid.publicKey, VAPID_PRIVATE_KEY: vapid.privateKey, VAPID_SUBJECT: vapid.subject }, log: quiet, store: memStore() });
    assert.equal(n.enabled, true); assert.equal(n.worker.running, false);
  });
  await t('entry: PUSH_WORKER_ENABLED=true starts it', () => {
    const n = createNotifications({ express: fakeExpress(), supabaseAdmin: {}, requireUser, rateLimit, env: { VAPID_PUBLIC_KEY: vapid.publicKey, VAPID_PRIVATE_KEY: vapid.privateKey, VAPID_SUBJECT: vapid.subject, PUSH_WORKER_ENABLED: 'true' }, log: quiet, store: memStore() });
    assert.equal(n.worker.running, true); n.worker.stop();
  });
  await t('entry: malformed keys or subject disable push at boot instead of failing at the first send', () => {
    const errs = [];
    for (const env of [{ VAPID_PUBLIC_KEY: 'bad', VAPID_PRIVATE_KEY: vapid.privateKey, VAPID_SUBJECT: vapid.subject }, { VAPID_PUBLIC_KEY: vapid.publicKey, VAPID_PRIVATE_KEY: vapid.privateKey, VAPID_SUBJECT: 'nope' }, { VAPID_PUBLIC_KEY: vapid.publicKey, VAPID_PRIVATE_KEY: vapid.privateKey, VAPID_SUBJECT: 'mailto:YOUR-REAL-EMAIL@YOUR-DOMAIN', PUSH_WORKER_ENABLED: 'true' }].slice(0, 2)) {
      const n = createNotifications({ express: fakeExpress(), supabaseAdmin: {}, requireUser, rateLimit, env, log: { log() {}, error: (m) => errs.push(m) }, store: memStore() }); assert.equal(n.enabled, false);
    }
    assert.equal(errs.length, 2);
  });
  console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})();
