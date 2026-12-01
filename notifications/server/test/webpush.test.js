'use strict';
/* Web Push primitives: RFC 8291 test vector, independent Python receiver, VAPID, endpoint allow-list, sender behaviour. Node only. */
const assert = require('node:assert/strict'), crypto = require('node:crypto'), cp = require('node:child_process'), path = require('node:path');
const wp = require('../webpush.js');
let pass = 0, fail = 0;
const t = async (name, fn) => { try { await fn(); pass++; console.log('PASS', name); } catch (e) { fail++; console.log('FAIL', name, '\n    ', (e && e.message || e).toString().split('\n')[0]); } };
const py = (obj) => JSON.parse(cp.execFileSync('python3', ['-I', path.join(__dirname, 'crosscheck_receiver.py'), JSON.stringify(obj)], { encoding: 'utf8' }));
function newSubscriber() {
  const e = crypto.createECDH('prime256v1'); e.generateKeys(); const auth = crypto.randomBytes(16);
  return { uaPrivate: wp.b64u.enc(e.getPrivateKey()), sub: { endpoint: 'https://fcm.googleapis.com/fcm/send/abc123', keys: { p256dh: wp.b64u.enc(e.getPublicKey()), auth: wp.b64u.enc(auth) } } };
}

(async () => {
  await t('RFC 8291 section 5 vector: ciphertext matches byte for byte', () => {
    const sub = { endpoint: 'https://push.example.net/push/JzLQ3raZJfFBR0aqvOMsLrt54w4rJUsV', keys: { p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg' } };
    const body = wp.encryptPayload('When I grow up, I want to be a watermelon', sub, { ephemeral: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw', salt: 'DGv6ra1nlYgDCS1FRnbzlw' });
    assert.equal(wp.b64u.enc(body), 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN');
  });
  await t('independent Python receiver decrypts what Node encrypted (incl. unicode and padding)', () => {
    const { uaPrivate, sub } = newSubscriber();
    for (const msg of ['hi', JSON.stringify({ title: 'BMN', body: 'Zoë liked your post 🎬' }), 'x'.repeat(2500)]) {
      const body = wp.encryptPayload(msg, sub, { padTo: 256 });
      assert.equal(py({ body: wp.b64u.enc(body), ua_private: uaPrivate, auth: sub.keys.auth }).plaintext, msg);
    }
  });
  await t('every encryption is different (fresh key and salt)', () => {
    const { sub } = newSubscriber();
    assert.notEqual(wp.b64u.enc(wp.encryptPayload('same', sub)), wp.b64u.enc(wp.encryptPayload('same', sub)));
  });
  await t('padding hides the length of short messages', () => {
    const { sub } = newSubscriber();
    assert.equal(wp.encryptPayload('a', sub, { padTo: 256 }).length, wp.encryptPayload('a'.repeat(200), sub, { padTo: 256 }).length);
  });
  await t('bad subscription keys and oversized payloads are rejected', () => {
    const { sub } = newSubscriber();
    assert.throws(() => wp.encryptPayload('x', { endpoint: sub.endpoint, keys: { p256dh: 'AAAA', auth: sub.keys.auth } }));
    assert.throws(() => wp.encryptPayload('x', { endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh, auth: 'AAAA' } }));
    assert.throws(() => wp.encryptPayload('x'.repeat(4000), sub));
  });
  await t('VAPID: key generation gives a valid 65-byte public key and a JWT an independent verifier accepts', () => {
    const keys = wp.generateVapidKeys(); assert.equal(wp.b64u.dec(keys.publicKey).length, 65); assert.equal(wp.b64u.dec(keys.privateKey).length, 32);
    const vapid = { ...keys, subject: 'mailto:ops@example.com' }, { uaPrivate, sub } = newSubscriber(), now = 1_800_000_000_000;
    const header = wp.vapidAuthorization(vapid, sub.endpoint, now);
    const r = py({ body: wp.b64u.enc(wp.encryptPayload('x', sub)), ua_private: uaPrivate, auth: sub.keys.auth, vapid_header: header, vapid_public: keys.publicKey });
    assert.equal(r.vapid_ok, true); assert.equal(r.k_matches, true);
    assert.equal(r.claims.aud, 'https://fcm.googleapis.com'); assert.equal(r.claims.sub, 'mailto:ops@example.com');
    assert.ok(r.claims.exp > now / 1000 && r.claims.exp <= now / 1000 + 86400);
  });
  await t('VAPID: a tampered token fails verification', () => {
    const keys = wp.generateVapidKeys(), { uaPrivate, sub } = newSubscriber();
    const h = wp.vapidAuthorization({ ...keys, subject: 'mailto:a@b.co' }, sub.endpoint).replace(/t=([^.]+)\.([^.]+)\./, (m, a, b) => `t=${a}.${wp.b64u.enc(JSON.stringify({ aud: 'https://evil.example', exp: 9999999999, sub: 'mailto:a@b.co' }))}.`);
    assert.equal(py({ body: wp.b64u.enc(wp.encryptPayload('x', sub)), ua_private: uaPrivate, auth: sub.keys.auth, vapid_header: h, vapid_public: keys.publicKey }).vapid_ok, false);
  });
  await t('VAPID: bad subject / bad keys are refused', () => {
    const keys = wp.generateVapidKeys();
    assert.throws(() => wp.vapidAuthorization({ ...keys, subject: 'ops@example.com' }, 'https://fcm.googleapis.com/x'));
    assert.throws(() => wp.vapidAuthorization({ publicKey: 'AAAA', privateKey: keys.privateKey, subject: 'mailto:a@b.co' }, 'https://fcm.googleapis.com/x'));
  });
  await t('endpoint allow-list accepts the real push services', () => {
    for (const u of ['https://fcm.googleapis.com/fcm/send/x', 'https://updates.push.services.mozilla.com/wpush/v2/x', 'https://web.push.apple.com/QXYZ', 'https://wns2-par02p.notify.windows.com/w/?token=x', 'https://xx.push.apple.com/x']) assert.equal(wp.isAllowedPushEndpoint(u), true, u);
  });
  await t('endpoint allow-list refuses SSRF-style endpoints', () => {
    for (const u of ['http://fcm.googleapis.com/x', 'https://localhost/x', 'https://127.0.0.1/x', 'https://169.254.169.254/latest/meta-data', 'https://[::1]/x', 'https://fcm.googleapis.com.evil.example/x', 'https://evilfcm.googleapis.com.attacker.io/x', 'https://push.apple.com.evil.io/x', 'https://user:pw@fcm.googleapis.com/x', 'https://fcm.googleapis.com:8443/x', 'https://apple.com/x', 'https://notify.windows.com/x', 'javascript:alert(1)', 'not a url', '']) assert.equal(wp.isAllowedPushEndpoint(u), false, u);
    assert.equal(wp.isAllowedPushEndpoint('https://push.example.org/x'), false);
    assert.equal(wp.isAllowedPushEndpoint('https://push.example.org/x', 'example.org'), false, 'bare host names in the extra list must match exactly, not as suffix');
    assert.equal(wp.isAllowedPushEndpoint('https://push.example.org/x', 'push.example.org'), true);
  });
  await t('sendNotification: sends the right headers, encrypted body, no redirects', async () => {
    const keys = wp.generateVapidKeys(), { uaPrivate, sub } = newSubscriber(); let seen;
    const r = await wp.sendNotification(sub, JSON.stringify({ title: 'T', body: 'B' }), { vapid: { ...keys, subject: 'mailto:a@b.co' }, ttl: 3600, urgency: 'low', topic: 'like/post:42', fetchImpl: async (url, init) => { seen = { url, init }; return new Response(null, { status: 201 }); } });
    assert.equal(r.ok, true); assert.equal(r.status, 201);
    const h = seen.init.headers; assert.equal(seen.url, sub.endpoint); assert.equal(seen.init.method, 'POST'); assert.equal(seen.init.redirect, 'manual');
    assert.equal(h['Content-Encoding'], 'aes128gcm'); assert.equal(h.TTL, '3600'); assert.equal(h.Urgency, 'low'); assert.equal(h.Topic, 'likepost42'); assert.match(h.Authorization, /^vapid t=[\w-]+\.[\w-]+\.[\w-]+, k=/);
    assert.equal(h['Content-Length'], String(seen.init.body.length));
    assert.equal(py({ body: wp.b64u.enc(seen.init.body), ua_private: uaPrivate, auth: sub.keys.auth }).plaintext, JSON.stringify({ title: 'T', body: 'B' }));
  });
  await t('sendNotification: classifies 410/404 as gone, 429/5xx as retryable with Retry-After, 400/401/403 as permanent', async () => {
    const keys = wp.generateVapidKeys(), { sub } = newSubscriber(), vapid = { ...keys, subject: 'mailto:a@b.co' };
    const send = (status, hdr) => wp.sendNotification(sub, 'x', { vapid, fetchImpl: async () => new Response(null, { status, headers: hdr }) });
    assert.deepEqual([(await send(410)).gone, (await send(404)).gone, (await send(201)).gone], [true, true, false]);
    const r429 = await send(429, { 'Retry-After': '120' }); assert.equal(r429.retryable, true); assert.equal(r429.retryAfter, 120);
    assert.equal((await send(503)).retryable, true);
    for (const s of [400, 401, 403, 413]) { const r = await send(s); assert.equal(r.ok, false); assert.equal(r.retryable, false); assert.equal(r.gone, false); }
    assert.equal((await send(429, { 'Retry-After': '999999' })).retryAfter, 3600);
  });
  await t('sendNotification: network errors and timeouts are retryable; a redirect is not followed or trusted', async () => {
    const keys = wp.generateVapidKeys(), { sub } = newSubscriber(), vapid = { ...keys, subject: 'mailto:a@b.co' };
    const e = await wp.sendNotification(sub, 'x', { vapid, fetchImpl: async () => { throw new TypeError('fetch failed'); } }); assert.equal(e.retryable, true); assert.equal(e.error, 'network error');
    const to = await wp.sendNotification(sub, 'x', { vapid, timeoutMs: 20, fetchImpl: (u, i) => new Promise((_, rej) => i.signal.addEventListener('abort', () => rej(Object.assign(new Error('x'), { name: 'AbortError' })))) }); assert.equal(to.error, 'timeout');
    const red = await wp.sendNotification(sub, 'x', { vapid, fetchImpl: async () => new Response(null, { status: 302, headers: { Location: 'http://169.254.169.254/' } }) }); assert.equal(red.ok, false); assert.equal(red.retryable, false);
  });
  await t('sendNotification: a disallowed endpoint is refused before any network call', async () => {
    const keys = wp.generateVapidKeys(); let called = false;
    const r = await wp.sendNotification({ endpoint: 'https://169.254.169.254/x', keys: newSubscriber().sub.keys }, 'x', { vapid: { ...keys, subject: 'mailto:a@b.co' }, fetchImpl: async () => { called = true; return new Response(null, { status: 201 }); } });
    assert.equal(r.ok, false); assert.equal(called, false);
  });
  console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})();
