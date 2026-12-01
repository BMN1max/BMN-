'use strict';
/* BMN Web Push, dependency-free (Node >= 20 `crypto` + global `fetch`).
 *   RFC 8030  Web Push protocol (POST to the subscription endpoint, TTL / Urgency / Topic headers)
 *   RFC 8291  Message encryption for Web Push (ECDH P-256 + HKDF + AES-128-GCM, "aes128gcm" content coding, RFC 8188)
 *   RFC 8292  VAPID (ES256 JWT in the Authorization header)
 * Why not the `web-push` package: this repo ships without node_modules and the build sandbox has no registry access, so
 * the code could not have been executed or tested. This file is verified against the RFC 8291 test vector and a separate
 * Python implementation (see tests). Swapping to `web-push` later only needs `sendNotification` to be replaced.
 * Nothing here touches the database or any secret other than the VAPID key pair passed in by the caller. */
const crypto = require('node:crypto');

const b64u = {
  enc: (buf) => Buffer.from(buf).toString('base64url'),
  dec: (str) => Buffer.from(String(str), 'base64url'),
};

/* ---------- VAPID ---------- */
function generateVapidKeys() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const pub = publicKey.export({ format: 'jwk' }), prv = privateKey.export({ format: 'jwk' });
  return {
    publicKey: b64u.enc(Buffer.concat([Buffer.from([4]), b64u.dec(pub.x), b64u.dec(pub.y)])),   // 65-byte uncompressed point
    privateKey: prv.d,                                                                              // 32-byte scalar, base64url
  };
}

function vapidPrivateKeyObject(publicKeyB64u, privateKeyB64u) {
  const pub = b64u.dec(publicKeyB64u);
  if (pub.length !== 65 || pub[0] !== 4) throw new Error('VAPID public key must be a 65-byte uncompressed P-256 point (base64url).');
  const d = b64u.dec(privateKeyB64u);
  if (d.length !== 32) throw new Error('VAPID private key must be 32 bytes (base64url).');
  return crypto.createPrivateKey({ key: { kty: 'EC', crv: 'P-256', d: b64u.enc(d), x: b64u.enc(pub.subarray(1, 33)), y: b64u.enc(pub.subarray(33, 65)) }, format: 'jwk' });
}

function validateSubject(subject) {
  if (typeof subject !== 'string' || !/^(mailto:[^\s@]+@[^\s@]+|https:\/\/[^\s]+)$/.test(subject)) {
    throw new Error('VAPID subject must be mailto:you@example.com or an https:// URL.');
  }
  return subject;
}

/** Authorization header for one push-service origin. `now` is injectable for tests. */
function vapidAuthorization({ publicKey, privateKey, subject }, endpoint, now = Date.now(), ttlSeconds = 12 * 3600) {
  const aud = new URL(endpoint).origin;
  const header = b64u.enc(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
  const claims = b64u.enc(JSON.stringify({ aud, exp: Math.floor(now / 1000) + Math.min(ttlSeconds, 24 * 3600 - 60), sub: validateSubject(subject) }));
  const data = `${header}.${claims}`;
  const sig = crypto.sign('sha256', Buffer.from(data), { key: vapidPrivateKeyObject(publicKey, privateKey), dsaEncoding: 'ieee-p1363' });
  return `vapid t=${data}.${b64u.enc(sig)}, k=${publicKey}`;
}

/* ---------- RFC 8291 encryption ---------- */
function hkdf(salt, ikm, info, length) {
  return Buffer.from(crypto.hkdfSync('sha256', ikm, salt, info, length));
}

/** Returns the full `aes128gcm` request body. `ephemeral` / `salt` are injectable for the RFC test vector only. */
function encryptPayload(payload, subscription, { ephemeral, salt, recordSize = 4096, padTo = 0 } = {}) {
  const uaPublic = b64u.dec(subscription.keys.p256dh), authSecret = b64u.dec(subscription.keys.auth);
  if (uaPublic.length !== 65 || uaPublic[0] !== 4) throw new Error('Subscription p256dh is not a P-256 point.');
  if (authSecret.length !== 16) throw new Error('Subscription auth secret must be 16 bytes.');
  const plaintext = Buffer.isBuffer(payload) ? payload : Buffer.from(String(payload), 'utf8');
  if (plaintext.length > 3800) throw new Error('Push payload too large.');

  const ecdh = ephemeral ? crypto.createECDH('prime256v1') : crypto.createECDH('prime256v1');
  if (ephemeral) ecdh.setPrivateKey(b64u.dec(ephemeral)); else ecdh.generateKeys();
  const asPublic = ecdh.getPublicKey();
  const shared = ecdh.computeSecret(uaPublic);
  const useSalt = salt ? b64u.dec(salt) : crypto.randomBytes(16);

  const keyInfo = Buffer.concat([Buffer.from('WebPush: info\0'), uaPublic, asPublic]);
  const ikm = hkdf(authSecret, shared, keyInfo, 32);
  const cek = hkdf(useSalt, ikm, Buffer.from('Content-Encoding: aes128gcm\0'), 16);
  const nonce = hkdf(useSalt, ikm, Buffer.from('Content-Encoding: nonce\0'), 12);

  // single record: data || 0x02 (last-record delimiter) || zero padding
  const padLen = padTo > plaintext.length + 1 ? padTo - plaintext.length - 1 : 0;
  const record = Buffer.concat([plaintext, Buffer.from([2]), Buffer.alloc(padLen)]);
  if (record.length + 16 > recordSize) throw new Error('Push payload does not fit in one record.');
  const cipher = crypto.createCipheriv('aes-128-gcm', cek, nonce);
  const encrypted = Buffer.concat([cipher.update(record), cipher.final(), cipher.getAuthTag()]);

  const header = Buffer.alloc(16 + 4 + 1);
  useSalt.copy(header, 0); header.writeUInt32BE(recordSize, 16); header.writeUInt8(asPublic.length, 20);
  return Buffer.concat([header, asPublic, encrypted]);
}

/* ---------- endpoint safety (the server will POST to whatever endpoint a client registers, so it must be a real push service) ---------- */
const DEFAULT_PUSH_HOSTS = [
  'fcm.googleapis.com',                 // Chrome, Edge (Android), Samsung Internet, Brave and other Chromium on Android / desktop
  'updates.push.services.mozilla.com',  // Firefox
  '.push.services.mozilla.com',
  '.push.apple.com',                    // Safari / iOS / iPadOS / macOS installed web apps (web.push.apple.com)
  '.notify.windows.com',                // Edge on Windows (WNS)
];
function allowedHosts(extra = process.env.PUSH_ENDPOINT_HOSTS) {
  const more = String(extra || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  return DEFAULT_PUSH_HOSTS.concat(more);
}
function isAllowedPushEndpoint(endpoint, extraHosts) {
  let u;
  try { u = new URL(endpoint); } catch (_) { return false; }
  if (u.protocol !== 'https:' || u.username || u.password) return false;
  if (u.port && u.port !== '443') return false;
  const host = u.hostname.toLowerCase();
  if (/^[\d.]+$/.test(host) || host.includes(':') || host === 'localhost') return false;   // no IP literals
  return allowedHosts(extraHosts).some((h) => (h.startsWith('.') ? host.endsWith(h) && host.length > h.length : host === h));
}

/* ---------- sending ---------- */
/** @returns {{ok:boolean,status:number,gone:boolean,retryAfter:number|null,retryable:boolean,error:string|null}} */
async function sendNotification(subscription, payload, opts) {
  const { vapid, ttl = 86400, urgency = 'normal', topic, fetchImpl = fetch, timeoutMs = 10000, allowAnyEndpointForTests = false, now } = opts || {};
  const endpoint = subscription && subscription.endpoint;
  if (!allowAnyEndpointForTests && !isAllowedPushEndpoint(endpoint)) return { ok: false, status: 0, gone: false, retryAfter: null, retryable: false, error: 'endpoint not allowed' };
  const body = encryptPayload(payload, subscription, { padTo: 256 });
  const headers = {
    'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', 'Content-Length': String(body.length),
    TTL: String(Math.max(0, Math.floor(ttl))), Urgency: urgency,
    Authorization: vapidAuthorization(vapid, endpoint, now),
  };
  if (topic) headers.Topic = String(topic).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32) || undefined;
  if (!headers.Topic) delete headers.Topic;
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetchImpl(endpoint, { method: 'POST', headers, body, redirect: 'manual', signal: ctl.signal });
    const status = res.status;
    const ra = Number(res.headers && res.headers.get && res.headers.get('retry-after'));
    try { await res.arrayBuffer(); } catch (_) { /* body not needed */ }
    const ok = status >= 200 && status < 300;
    return {
      ok, status, gone: status === 404 || status === 410,
      retryAfter: Number.isFinite(ra) && ra > 0 ? Math.min(ra, 3600) : null,
      retryable: status === 429 || status >= 500 || status === 0,
      error: ok ? null : `HTTP ${status}`,
    };
  } catch (e) {
    return { ok: false, status: 0, gone: false, retryAfter: null, retryable: true, error: e && e.name === 'AbortError' ? 'timeout' : 'network error' };
  } finally { clearTimeout(timer); }
}

module.exports = { b64u, generateVapidKeys, vapidAuthorization, validateSubject, encryptPayload, isAllowedPushEndpoint, DEFAULT_PUSH_HOSTS, sendNotification };
