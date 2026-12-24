'use strict';
/* Account creation behind an emailed code: router flows with a fake mailbox and a fake Supabase admin client (no network, no database). */
const assert = require('node:assert/strict');
const { createSignupRouter } = require('../signup');
let pass = 0, fail = 0;
const t = async (name, fn) => { try { await fn(); pass++; console.log('PASS', name); } catch (e) { fail++; console.log('FAIL', name, '\n    ', String(e && e.stack || e).split('\n').slice(0, 3).join('\n     ')); } };
const quiet = { log() {}, error() {} }, SECRET = 'z'.repeat(40);
function fakeExpress() { const routes = []; const mk = (m) => (path, ...h) => { routes.push({ m, path, h }); }; return { Router: () => ({ routes, get: mk('GET'), post: mk('POST') }) }; }
const fakeRes = () => { const r = { code: 200, body: null, status(c) { r.code = c; return r; }, json(b) { r.body = b; r.done = true; return r; } }; return r; };
function world({ mailOn = true, mailFail = false, existing = [], adminError = null } = {}) {
  const sent = [], created = [], clock = { v: 1_800_000_000_000 };
  const mailer = { enabled: mailOn, async send(m) { if (mailFail) throw new Error('boom'); sent.push(m); } };
  const supabaseAdmin = { auth: { admin: { async createUser(u) { if (adminError) return { error: adminError }; if (existing.includes(u.email)) return { error: { status: 422, message: 'A user with this email address has already been registered' } }; created.push(u); return { data: { user: { id: 'x' } } }; } } } };
  const router = createSignupRouter({ express: fakeExpress(), supabaseAdmin, rateLimit: () => (_q, _s, n) => n(), mailer, secret: SECRET, log: quiet, now: () => clock.v, missing: mailOn ? [] : ['the email service key'] });
  const call = async (method, path, body) => { const route = router.routes.find((r) => r.m === method && r.path === path); assert.ok(route, 'no route ' + path); const res = fakeRes(); await route.h[route.h.length - 1]({ method, body, headers: {}, ip: '203.0.113.9' }, res); return res; };
  const code = () => /Your code: (\d{6})/.exec(sent[sent.length - 1].text)[1];
  return { call, sent, created, clock, code };
}
(async () => {
  await t('start: emails a code to the address and returns a signed challenge (no account yet)', async () => {
    const w = world(); const r = await w.call('POST', '/start', { email: ' Ada@Example.com ' });
    assert.equal(r.code, 200); assert.ok(r.body.challenge); assert.equal(w.sent.length, 1); assert.equal(w.sent[0].to, 'ada@example.com'); assert.match(w.code(), /^\d{6}$/); assert.equal(w.created.length, 0);
    assert.ok(!JSON.stringify(r.body).includes(w.code()), 'the code must not be in the response');
  });
  await t('start: bad addresses are refused, resend is throttled', async () => {
    const w = world(); for (const e of ['', 'nope', 'a@b', 'a b@c.de', '<x>@y.zz']) assert.equal((await w.call('POST', '/start', { email: e })).code, 400, e);
    assert.equal((await w.call('POST', '/start', { email: 'a@b.co' })).code, 200); assert.equal((await w.call('POST', '/start', { email: 'a@b.co' })).code, 429);
    w.clock.v += 31000; assert.equal((await w.call('POST', '/start', { email: 'a@b.co' })).code, 200);
  });
  await t('complete: the right code creates the account, already confirmed, with the typed password', async () => {
    const w = world(); const s = await w.call('POST', '/start', { email: 'ada@example.com' });
    const r = await w.call('POST', '/complete', { email: 'ada@example.com', challenge: s.body.challenge, code: w.code(), password: 'correct horse' });
    assert.equal(r.code, 200); assert.equal(w.created.length, 1); assert.equal(w.created[0].email_confirm, true); assert.equal(w.created[0].password, 'correct horse'); assert.equal(w.created[0].user_metadata.username, 'ada');
  });
  await t('complete: a wrong code is refused, counted, and locks after 5 tries (even the right one then)', async () => {
    const w = world(); const s = await w.call('POST', '/start', { email: 'a@b.co' }); const good = w.code(), bad = good === '000000' ? '000001' : '000000';
    for (let i = 0; i < 5; i++) { const r = await w.call('POST', '/complete', { email: 'a@b.co', challenge: s.body.challenge, code: bad, password: 'longenough1' }); assert.equal(r.code, 400); assert.equal(r.body.code, 'wrong_code'); }
    const r = await w.call('POST', '/complete', { email: 'a@b.co', challenge: s.body.challenge, code: good, password: 'longenough1' }); assert.equal(r.code, 429); assert.equal(w.created.length, 0);
  });
  await t('complete: a code is for one email only, works once, and expires', async () => {
    const w = world(); const s = await w.call('POST', '/start', { email: 'a@b.co' }); const c = w.code();
    assert.equal((await w.call('POST', '/complete', { email: 'other@b.co', challenge: s.body.challenge, code: c, password: 'longenough1' })).code, 400); assert.equal(w.created.length, 0);
    assert.equal((await w.call('POST', '/complete', { email: 'a@b.co', challenge: s.body.challenge, code: c, password: 'longenough1' })).code, 200);
    assert.equal((await w.call('POST', '/complete', { email: 'a@b.co', challenge: s.body.challenge, code: c, password: 'longenough1' })).code, 429); assert.equal(w.created.length, 1);
    const w2 = world(); const s2 = await w2.call('POST', '/start', { email: 'a@b.co' }); const c2 = w2.code(); w2.clock.v += 11 * 60 * 1000;
    const r = await w2.call('POST', '/complete', { email: 'a@b.co', challenge: s2.body.challenge, code: c2, password: 'longenough1' }); assert.equal(r.body.code, 'expired');
  });
  await t('complete: a forged challenge and a short password are refused', async () => {
    const w = world(); const s = await w.call('POST', '/start', { email: 'a@b.co' });
    assert.equal((await w.call('POST', '/complete', { email: 'a@b.co', challenge: 'x.y', code: '123456', password: 'longenough1' })).body.code, 'bad_challenge');
    const r = await w.call('POST', '/complete', { email: 'a@b.co', challenge: s.body.challenge, code: w.code(), password: 'short' }); assert.equal(r.body.code, 'weak_password'); assert.equal(w.created.length, 0);
  });
  await t('complete: an email that already has an account says so (409), nothing is created', async () => {
    const w = world({ existing: ['a@b.co'] }); const s = await w.call('POST', '/start', { email: 'a@b.co' });
    const r = await w.call('POST', '/complete', { email: 'a@b.co', challenge: s.body.challenge, code: w.code(), password: 'longenough1' }); assert.equal(r.code, 409); assert.equal(r.body.code, 'exists');
  });
  await t('not configured: 503 with the names of what is missing, never a secret', async () => {
    const w = world({ mailOn: false }); const r = await w.call('POST', '/start', { email: 'a@b.co' }); assert.equal(r.code, 503); assert.deepEqual(r.body.missing, ['the email service key']);
    assert.equal((await w.call('GET', '/status')).body.available, false);
  });
  await t('mail failure: 502 and no challenge is handed out', async () => {
    const w = world({ mailFail: true }); const r = await w.call('POST', '/start', { email: 'a@b.co' }); assert.equal(r.code, 502); assert.equal(r.body.challenge, undefined);
  });
  console.log('\n' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
})();
