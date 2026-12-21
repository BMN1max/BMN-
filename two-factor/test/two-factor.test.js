'use strict';
/* Two-step verification: code logic, router flows, alerts and the guard. In-memory store, fake mailbox, fake express (no network, no database). */
const assert = require('node:assert/strict');
const C = require('../codes'), { createRouter } = require('../router'), { createTwoFactor } = require('../index'), { createMailer } = require('../mailer'), { codeEmail, alertEmail, deviceLabel } = require('../emails');
let pass = 0, fail = 0;
const t = async (name, fn) => { try { await fn(); pass++; console.log('PASS', name); } catch (e) { fail++; console.log('FAIL', name, '\n    ', String(e && e.stack || e).split('\n').slice(0, 3).join('\n     ')); } };
const quiet = { log() {}, error() {} };
const SECRET = 'x'.repeat(40);
const jwt = (sid) => 'h.' + Buffer.from(JSON.stringify({ session_id: sid })).toString('base64url') + '.s';

function fakeExpress() { const routes = []; const mk = (m) => (path, ...h) => { routes.push({ m, path, h }); }; return { Router: () => ({ routes, get: mk('GET'), post: mk('POST') }) }; }
const passthru = () => (_q, _s, n) => n();
function fakeRes() { const r = { code: 200, body: null, status(c) { r.code = c; return r; }, json(b) { r.body = b; r.done = true; return r; } }; return r; }
async function run(handlers, req, res) { let i = 0; const next = async () => { const h = handlers[i++]; if (h && !res.done) { await h(req, res, next); } }; await next(); }
function world({ user = {}, mailOn = true, mailFail = false, nowRef = { v: 1_800_000_000_000 } } = {}) {
  const sent = [], users = new Map(), state = { app_metadata: {}, ...user };
  const mailer = { enabled: mailOn, async send(m) { if (mailFail) throw new Error('boom'); sent.push(m); } };
  const store = { async setSecurity(u, s) { u.app_metadata = { ...(u.app_metadata || {}), bmn_security: s }; state.app_metadata = u.app_metadata; } };
  const requireUser = (req, res, next) => { const a = req.headers.authorization || ''; if (!a) { res.status(401).json({ error: 'no' }); return; } req.user = { id: 'u1', email: 'ada.lovelace@example.com', app_metadata: state.app_metadata }; return next(); };
  const ex = fakeExpress(), now = () => nowRef.v;
  const router = createRouter({ express: ex, store, requireUser, rateLimit: passthru, mailer, secret: SECRET, log: quiet, now });
  async function call(method, path, { sid = 's1', body, ua = 'Mozilla/5.0 (iPhone) Safari/604', headers = {}, auth = true } = {}) {
    const route = router.routes.find((r) => r.m === method && r.path === path); assert.ok(route, 'no route ' + method + ' ' + path);
    const req = { method, headers: { ...(auth ? { authorization: 'Bearer ' + jwt(sid) } : {}), 'user-agent': ua, ...headers }, body, ip: '203.0.113.9' }, res = fakeRes();
    await run(route.h, req, res); return res;
  }
  const tf = createTwoFactor({ express: null, supabaseAdmin: null, requireUser, rateLimit: passthru, env: mailOn ? { TWO_FACTOR_SECRET: SECRET, BREVO_API_KEY: 'k', MAIL_FROM: 'a@b.c' } : {}, log: quiet, mailer, store, now });
  async function guarded(method, headers) { const res = fakeRes(); let reached = false; await run([tf.guard, (_q, _s) => { reached = true; res.json({ ok: true }); }], { method, headers: { authorization: 'Bearer ' + jwt('s1'), ...headers } }, res); return { res, reached }; }
  const lastCode = () => { const m = /Your code: (\d{6})/.exec(sent[sent.length - 1].text); return m && m[1]; };
  return { call, sent, state, nowRef, lastCode, guarded, tf };
}
async function turnOn(w) { const s = await w.call('POST', '/enable/start'); const c = await w.call('POST', '/enable/confirm', { body: { challenge: s.body.challenge, code: w.lastCode() } }); return { s, c }; }

(async () => {
  /* ---------- codes ---------- */
  await t('codes: a challenge accepts its own code once and nobody else\'s', () => {
    const c = C.makeChallenge({ secret: SECRET, uid: 'u1', purpose: 'login' });
    assert.match(c.code, /^\d{6}$/);
    assert.equal(C.checkChallenge({ secret: SECRET, uid: 'u1', purpose: 'login', challenge: c.challenge, code: c.code }).ok, true);
    assert.equal(C.checkChallenge({ secret: SECRET, uid: 'u1', purpose: 'login', challenge: c.challenge, code: c.code === '000000' ? '000001' : '000000' }).reason, 'code');
    assert.equal(C.checkChallenge({ secret: SECRET, uid: 'u2', purpose: 'login', challenge: c.challenge, code: c.code }).reason, 'user');
    assert.equal(C.checkChallenge({ secret: SECRET, uid: 'u1', purpose: 'disable', challenge: c.challenge, code: c.code }).reason, 'purpose');
    assert.equal(C.checkChallenge({ secret: 'y'.repeat(40), uid: 'u1', purpose: 'login', challenge: c.challenge, code: c.code }).reason, 'signature');
  });
  await t('codes: tampering, garbage and expiry are refused', () => {
    const c = C.makeChallenge({ secret: SECRET, uid: 'u1', purpose: 'login', now: 1000, ttlMs: 500 });
    const [p, s] = c.challenge.split('.'); const forged = C.b64u.enc(JSON.stringify({ u: 'u1', p: 'login', e: 9e15, n: 'x' })) + '.' + s;
    assert.equal(C.checkChallenge({ secret: SECRET, uid: 'u1', purpose: 'login', challenge: forged, code: c.code }).ok, false);
    for (const bad of ['', 'abc', '.', 'a.b.c', null, undefined, 'x'.repeat(900) + '.y']) assert.equal(C.checkChallenge({ secret: SECRET, uid: 'u1', purpose: 'login', challenge: bad, code: '123456' }).ok, false);
    assert.equal(C.checkChallenge({ secret: SECRET, uid: 'u1', purpose: 'login', challenge: c.challenge, code: c.code, now: 1600 }).reason, 'expired');
    assert.equal(C.checkChallenge({ secret: SECRET, uid: 'u1', purpose: 'login', challenge: c.challenge, code: c.code, now: 1100 }).ok, true);
    assert.equal(C.checkChallenge({ secret: SECRET, uid: 'u1', purpose: 'login', challenge: c.challenge, code: ' ' + c.code + ' ', now: 1100 }).ok, true);
    assert.equal(C.checkChallenge({ secret: SECRET, uid: 'u1', purpose: 'login', challenge: c.challenge, code: '12345', now: 1100 }).ok, false);
  });
  await t('codes: a pass belongs to one user, one session and expires', () => {
    const p = C.makePass({ secret: SECRET, uid: 'u1', sid: 's1', now: 1000 });
    assert.equal(C.checkPass({ secret: SECRET, uid: 'u1', sid: 's1', pass: p, now: 2000 }), true);
    assert.equal(C.checkPass({ secret: SECRET, uid: 'u2', sid: 's1', pass: p, now: 2000 }), false);
    assert.equal(C.checkPass({ secret: SECRET, uid: 'u1', sid: 's2', pass: p, now: 2000 }), false);
    assert.equal(C.checkPass({ secret: SECRET, uid: 'u1', sid: 's1', pass: p, now: 1000 + C.PASS_TTL_MS + 1 }), false);
    assert.equal(C.checkPass({ secret: 'y'.repeat(40), uid: 'u1', sid: 's1', pass: p, now: 2000 }), false);
    for (const bad of ['', 'a', 'a.b', undefined, null]) assert.equal(C.checkPass({ secret: SECRET, uid: 'u1', sid: 's1', pass: bad }), false);
    assert.equal(C.sessionIdOf('Bearer ' + jwt('abc')), 'abc'); assert.equal(C.sessionIdOf('nope'), '');
  });
  await t('codes: email address is masked and no secret is in the helper output', () => {
    assert.equal(C.maskEmail('ada.lovelace@example.com'), 'a*****e@example.com'); assert.equal(C.maskEmail('ab@x.io'), 'a*@x.io'); assert.equal(C.maskEmail('bad'), '');
  });

  /* ---------- emails + mailer ---------- */
  await t('emails: code email carries the code and escapes hostile text; alert email lists time, device, address', () => {
    const e = codeEmail('login', '123456'); assert.match(e.subject, /123456/); assert.match(e.text, /Your code: 123456/); assert.match(e.html, /123456/);
    const a = alertEmail({ when: 'Sat', device: '<img onerror=1>', ip: '1.2.3.4' }); assert.ok(!a.html.includes('<img')); assert.match(a.text, /1\.2\.3\.4/);
    assert.equal(deviceLabel('Mozilla/5.0 (iPhone; CPU iPhone OS 17) AppleWebKit Safari/604'), 'iPhone or iPad · Safari');
  });
  await t('mailer (Brevo, no domain needed): api-key header, sender/to/textContent fields, parses "Name <addr>", beats Resend when both keys exist', async () => {
    let seen; const f = async (u, o) => { seen = { u, o, b: JSON.parse(o.body) }; return { ok: true }; };
    const m = createMailer({ env: { BREVO_API_KEY: 'BK', MAIL_FROM: 'BMN Security <me@gmail.com>' }, fetchImpl: f });
    assert.equal(m.enabled, true); assert.equal(m.provider, 'brevo');
    await m.send({ to: 'u@x.y', subject: 'S', text: 'T', html: '<b>H</b>' });
    assert.equal(seen.u, 'https://api.brevo.com/v3/smtp/email'); assert.equal(seen.o.headers['api-key'], 'BK'); assert.equal(seen.o.headers.Authorization, undefined);
    assert.deepEqual(seen.b.sender, { name: 'BMN Security', email: 'me@gmail.com' }); assert.deepEqual(seen.b.to, [{ email: 'u@x.y' }]);
    assert.equal(seen.b.subject, 'S'); assert.equal(seen.b.textContent, 'T'); assert.equal(seen.b.htmlContent, '<b>H</b>');
    const both = createMailer({ env: { BREVO_API_KEY: 'BK', RESEND_API_KEY: 'RK', MAIL_FROM: 'me@gmail.com' }, fetchImpl: f }); assert.equal(both.provider, 'brevo');
    const forced = createMailer({ env: { BREVO_API_KEY: 'BK', RESEND_API_KEY: 'RK', MAIL_FROM: 'me@gmail.com', MAIL_PROVIDER: 'resend' }, fetchImpl: f }); assert.equal(forced.provider, 'resend');
    assert.equal(createMailer({ env: { BREVO_API_KEY: 'BK', MAIL_FROM: 'not an address' }, fetchImpl: f }).enabled, false);
    assert.equal(createMailer({ env: { MAIL_FROM: 'me@gmail.com' }, fetchImpl: f }).enabled, false);
    const bad = createMailer({ env: { BREVO_API_KEY: 'BK', MAIL_FROM: 'me@gmail.com' }, fetchImpl: async () => ({ ok: false, status: 400, text: async () => 'sender not valid' }) });
    await assert.rejects(bad.send({ to: 'u@x.y', subject: 's', text: 't' }), (e) => e.code === 'mail_failed' && /400/.test(e.message) && !/BK/.test(e.message));
  });
  await t('mailer: disabled without settings; posts JSON with a bearer key when configured; surfaces provider errors', async () => {
    assert.equal(createMailer({ env: {}, fetchImpl: async () => ({}) }).enabled, false);
    await assert.rejects(createMailer({ env: {}, fetchImpl: async () => ({}) }).send({ to: 'a@b.c', subject: 's', text: 't' }), (e) => e.code === 'mail_off');
    let seen; const m = createMailer({ env: { RESEND_API_KEY: 'K', MAIL_FROM: 'f@b.c', MAIL_API_URL: 'http://mailbox.test/send' }, fetchImpl: async (u, o) => { seen = { u, o }; return { ok: true }; } });
    await m.send({ to: 'a@b.c', subject: 's', text: 't', html: 'h' });
    assert.equal(seen.u, 'http://mailbox.test/send'); assert.equal(seen.o.headers.Authorization, 'Bearer K'); assert.deepEqual(JSON.parse(seen.o.body).to, ['a@b.c']);
    const bad = createMailer({ env: { RESEND_API_KEY: 'K', MAIL_FROM: 'f@b.c' }, fetchImpl: async () => ({ ok: false, status: 422, text: async () => 'nope' }) });
    await assert.rejects(bad.send({ to: 'a@b.c', subject: 's', text: 't' }), (e) => e.code === 'mail_failed' && !/K/.test(e.message.replace('Mail provider answered 422: nope', '')));
  });

  /* ---------- router ---------- */
  await t('status: needs sign-in; reports available / off for a normal account', async () => {
    const w = world(); assert.equal((await w.call('GET', '/status', { auth: false })).code, 401);
    const s = await w.call('GET', '/status'); assert.deepEqual([s.body.available, s.body.enabled, s.body.passed], [true, false, true]); assert.equal(s.body.email, 'a*****e@example.com');
  });
  await t('not configured: every action answers 503 and sends no mail', async () => {
    const w = world({ mailOn: false });
    assert.equal((await w.call('GET', '/status')).body.available, false);
    for (const p of ['/enable/start', '/login/start', '/enable/confirm']) assert.equal((await w.call('POST', p, { body: {} })).code, 503);
    assert.equal(w.sent.length, 0);
    assert.equal((await w.guarded('POST', {})).reached, true);
  });
  await t('enable: email code turns it on, returns a pass, stores bmn_security (no table)', async () => {
    const w = world(); const { s, c } = await turnOn(w);
    assert.equal(s.code, 200); assert.equal(w.sent.length, 1); assert.match(w.sent[0].subject, /Turn on/); assert.equal(s.body.sentTo, 'a*****e@example.com'); assert.ok(!JSON.stringify(s.body).includes(w.lastCode()));
    assert.equal(c.code, 200); assert.equal(c.body.enabled, true); assert.equal(w.state.app_metadata.bmn_security.twoStep, true);
    const st = await w.call('GET', '/status', { headers: { 'x-bmn-2fa': c.body.pass } }); assert.equal(st.body.passed, true);
    assert.equal((await w.call('GET', '/status', { sid: 'other', headers: { 'x-bmn-2fa': c.body.pass } })).body.passed, false);
  });
  await t('enable: a wrong code is refused with tries left; 5 wrong tries lock the code, even the right one', async () => {
    const w = world(); const s = await w.call('POST', '/enable/start'), right = w.lastCode(), wrong = right === '111111' ? '222222' : '111111';
    let r; for (let i = 0; i < 5; i++) { r = await w.call('POST', '/enable/confirm', { body: { challenge: s.body.challenge, code: wrong } }); assert.equal(r.code, 400); }
    assert.equal(r.body.triesLeft, 0);
    r = await w.call('POST', '/enable/confirm', { body: { challenge: s.body.challenge, code: right } }); assert.equal(r.code, 429); assert.equal(r.body.code, 'locked');
    assert.ok(!w.state.app_metadata.bmn_security);
  });
  await t('enable: a code works once; an expired code and a swapped challenge are refused', async () => {
    const w = world(); const s = await w.call('POST', '/enable/start'), code = w.lastCode();
    assert.equal((await w.call('POST', '/enable/confirm', { body: { challenge: s.body.challenge, code } })).code, 200);
    const again = await w.call('POST', '/enable/confirm', { body: { challenge: s.body.challenge, code } }); assert.notEqual(again.code, 200);
    const w2 = world(); const s2 = await w2.call('POST', '/enable/start'), c2 = w2.lastCode(); w2.nowRef.v += 11 * 60_000;
    const e = await w2.call('POST', '/enable/confirm', { body: { challenge: s2.body.challenge, code: c2 } }); assert.equal(e.body.code, 'expired');
    const w3 = world(); const s4 = await w3.call('POST', '/enable/start'), c4 = w3.lastCode();
    const swapped = await w3.call('POST', '/login/verify', { body: { challenge: s4.body.challenge, code: c4 } }); assert.equal(swapped.body.code, 'bad_challenge');
  });
  await t('enable: resend is rate-limited to once per 30 s per purpose; mail failure answers 502 and keeps it off', async () => {
    const w = world(); assert.equal((await w.call('POST', '/enable/start')).code, 200); const r = await w.call('POST', '/enable/start'); assert.equal(r.code, 429); assert.ok(r.body.retryInMs > 0);
    w.nowRef.v += 31_000; assert.equal((await w.call('POST', '/enable/start')).code, 200); assert.equal(w.sent.length, 2);
    const f = world({ mailFail: true }); assert.equal((await f.call('POST', '/enable/start')).code, 502); assert.ok(!f.state.app_metadata.bmn_security);
  });
  await t('login: with two-step on, a new session needs its emailed code; then it has a pass for that session only', async () => {
    const w = world(); await turnOn(w); w.nowRef.v += 31_000;
    assert.equal((await w.call('GET', '/status', { sid: 'phone2' })).body.passed, false);
    const s = await w.call('POST', '/login/start', { sid: 'phone2' }); assert.equal(s.code, 200); assert.match(w.sent[w.sent.length - 1].subject, /sign-in code/);
    const bad = await w.call('POST', '/login/verify', { sid: 'phone2', body: { challenge: s.body.challenge, code: '000000' === w.lastCode() ? '000001' : '000000' } }); assert.equal(bad.code, 400);
    const ok = await w.call('POST', '/login/verify', { sid: 'phone2', body: { challenge: s.body.challenge, code: w.lastCode() } }); assert.equal(ok.code, 200);
    assert.equal((await w.call('GET', '/status', { sid: 'phone2', headers: { 'x-bmn-2fa': ok.body.pass } })).body.passed, true);
    assert.equal((await w.call('GET', '/status', { sid: 'phone3', headers: { 'x-bmn-2fa': ok.body.pass } })).body.passed, false);
  });
  await t('login/start is refused when two-step is off', async () => { assert.equal((await world().call('POST', '/login/start')).code, 409); });
  await t('disable: needs a verified session AND a fresh emailed code', async () => {
    const w = world(); const { c } = await turnOn(w); w.nowRef.v += 31_000;
    assert.equal((await w.call('POST', '/disable/start', { sid: 'other' })).code, 403);
    const s = await w.call('POST', '/disable/start', { headers: { 'x-bmn-2fa': c.body.pass } }); assert.equal(s.code, 200);
    assert.equal((await w.call('POST', '/disable/confirm', { body: { challenge: s.body.challenge, code: w.lastCode() } })).code, 403);
    const d = await w.call('POST', '/disable/confirm', { headers: { 'x-bmn-2fa': c.body.pass }, body: { challenge: s.body.challenge, code: w.lastCode() } });
    assert.equal(d.code, 200); assert.equal(w.state.app_metadata.bmn_security.twoStep, false);
  });
  await t('a code for one purpose cannot be used for another', async () => {
    const w = world(); const { c } = await turnOn(w); w.nowRef.v += 31_000;
    const s = await w.call('POST', '/login/start', { headers: { 'x-bmn-2fa': c.body.pass } }); const code = w.lastCode();
    const d = await w.call('POST', '/disable/confirm', { headers: { 'x-bmn-2fa': c.body.pass }, body: { challenge: s.body.challenge, code } }); assert.equal(d.code, 400); assert.equal(w.state.app_metadata.bmn_security.twoStep, true);
  });

  /* ---------- alerts ---------- */
  await t('alerts: first device is learned silently, a NEW device sends one email, a repeat sends none', async () => {
    const w = world(); assert.equal((await w.call('POST', '/alerts', { body: { enabled: true } })).body.alerts, true);
    const a = await w.call('POST', '/alert', { headers: { 'x-bmn-device': 'dev-A' } }); assert.deepEqual([a.body.sent, a.body.learned], [false, true]); assert.equal(w.sent.length, 0);
    assert.equal((await w.call('POST', '/alert', { headers: { 'x-bmn-device': 'dev-A' } })).body.sent, false);
    const b = await w.call('POST', '/alert', { headers: { 'x-bmn-device': 'dev-B' }, ua: 'Mozilla/5.0 (Windows NT 10) Chrome/120 Safari/537' }); assert.equal(b.body.sent, true); assert.equal(w.sent.length, 1);
    assert.match(w.sent[0].text, /Windows computer · Chrome/); assert.match(w.sent[0].text, /203\.0\.113\.9/);
    assert.equal((await w.call('POST', '/alert', { headers: { 'x-bmn-device': 'dev-B' } })).body.sent, false); assert.equal(w.sent.length, 1);
    assert.equal(w.state.app_metadata.bmn_security.devices.length, 2);
  });
  await t('alerts: nothing is sent while alerts are off; switching off forgets devices; mail failure never breaks sign-in', async () => {
    const w = world(); assert.equal((await w.call('POST', '/alert', { headers: { 'x-bmn-device': 'd1' } })).body.sent, false);
    await w.call('POST', '/alerts', { body: { enabled: true } }); await w.call('POST', '/alert', { headers: { 'x-bmn-device': 'd1' } });
    await w.call('POST', '/alerts', { body: { enabled: false } }); assert.deepEqual(w.state.app_metadata.bmn_security.devices, []);
    const f = world({ mailFail: true }); await f.call('POST', '/alerts', { body: { enabled: true } }); await f.call('POST', '/alert', { headers: { 'x-bmn-device': 'd1' } });
    const r = await f.call('POST', '/alert', { headers: { 'x-bmn-device': 'd2' } }); assert.equal(r.code, 200); assert.equal(r.body.sent, false);
  });
  await t('alerts: with two-step on, changing alerts needs a verified session; device list is capped', async () => {
    const w = world(); const { c } = await turnOn(w);
    assert.equal((await w.call('POST', '/alerts', { sid: 'x', body: { enabled: true } })).code, 403);
    assert.equal((await w.call('POST', '/alerts', { headers: { 'x-bmn-2fa': c.body.pass }, body: { enabled: true } })).code, 200);
    for (let i = 0; i < 30; i++) await w.call('POST', '/alert', { headers: { 'x-bmn-2fa': c.body.pass, 'x-bmn-device': 'd' + i } });
    assert.ok(w.state.app_metadata.bmn_security.devices.length <= 12);
  });

  /* ---------- guard ---------- */
  await t('guard: reads and other people\'s accounts pass; a 2FA account is blocked until its session has a pass', async () => {
    const w = world(); assert.equal((await w.guarded('POST', {})).reached, true);
    const { c } = await turnOn(w);
    assert.equal((await w.guarded('GET', {})).reached, true); assert.equal((await w.guarded('OPTIONS', {})).reached, true);
    const blocked = await w.guarded('POST', {}); assert.equal(blocked.reached, false); assert.equal(blocked.res.code, 403); assert.equal(blocked.res.body.code, 'two_factor_required');
    assert.equal((await w.guarded('POST', { 'x-bmn-2fa': 'forged.value' })).reached, false);
    assert.equal((await w.guarded('POST', { 'x-bmn-2fa': c.body.pass })).reached, true);
  });
  await t('guard: no sign-in answers 401 (mutating requests only) and a weak secret keeps the feature OFF', async () => {
    const w = world(); const res = fakeRes(); await run([w.tf.guard], { method: 'POST', headers: {} }, res); assert.equal(res.code, 401);
    const weak = createTwoFactor({ express: null, supabaseAdmin: null, requireUser: () => {}, rateLimit: passthru, env: { TWO_FACTOR_SECRET: 'short', RESEND_API_KEY: 'k', MAIL_FROM: 'a@b.c' }, log: quiet });
    assert.equal(weak.enabled, false);
  });

  console.log('\n' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
})();
