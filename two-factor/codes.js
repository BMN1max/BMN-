'use strict';
/* Stateless one-time codes and "passed" tokens. Nothing is stored in a database.
   A challenge is a signed envelope { user, purpose, expiry, nonce }. The 6-digit code is derived from the SAME signed envelope with a server secret,
   so only the server (and the mailbox that received the code) can produce it. A pass token is bound to one Supabase session (its session_id). */
const crypto = require('node:crypto');
const b64u = { enc: (b) => Buffer.from(b).toString('base64url'), dec: (s) => Buffer.from(String(s), 'base64url') };
const hmac = (secret, label, data) => crypto.createHmac('sha256', secret).update(label + ':' + data).digest();
const eq = (a, b) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && crypto.timingSafeEqual(x, y); };
const CODE_TTL_MS = 10 * 60 * 1000, PASS_TTL_MS = 30 * 24 * 3600 * 1000;

function codeFor(secret, payloadB64) { const d = hmac(secret, 'code', payloadB64); return String(d.readUInt32BE(0) % 1_000_000).padStart(6, '0'); }

function makeChallenge({ secret, uid, purpose, now = Date.now(), ttlMs = CODE_TTL_MS }) {
  if (!secret) throw new Error('A server secret is required.');
  const payload = b64u.enc(JSON.stringify({ u: uid, p: purpose, e: now + ttlMs, n: crypto.randomBytes(9).toString('base64url') }));
  const sig = b64u.enc(hmac(secret, 'chal', payload));
  return { challenge: payload + '.' + sig, code: codeFor(secret, payload), nonce: JSON.parse(b64u.dec(payload).toString()).n, expires: now + ttlMs };
}

/* ok:true, or ok:false with a reason: 'malformed' | 'signature' | 'user' | 'purpose' | 'expired' | 'code' */
function checkChallenge({ secret, uid, purpose, challenge, code, now = Date.now() }) {
  const [payload, sig] = String(challenge || '').split('.');
  if (!payload || !sig || payload.length > 400) return { ok: false, reason: 'malformed' };
  if (!eq(b64u.enc(hmac(secret, 'chal', payload)), sig)) return { ok: false, reason: 'signature' };
  let p; try { p = JSON.parse(b64u.dec(payload).toString()); } catch (_) { return { ok: false, reason: 'malformed' }; }
  if (p.u !== uid) return { ok: false, reason: 'user' };
  if (p.p !== purpose) return { ok: false, reason: 'purpose' };
  if (!(p.e > now)) return { ok: false, reason: 'expired', nonce: p.n };
  if (!/^\d{6}$/.test(String(code || '').trim()) || !eq(codeFor(secret, payload), String(code).trim())) return { ok: false, reason: 'code', nonce: p.n, expires: p.e };
  return { ok: true, nonce: p.n, expires: p.e };
}

function makePass({ secret, uid, sid, now = Date.now(), ttlMs = PASS_TTL_MS }) {
  const payload = b64u.enc(JSON.stringify({ u: uid, s: sid || '', e: now + ttlMs }));
  return payload + '.' + b64u.enc(hmac(secret, 'pass', payload));
}
function checkPass({ secret, uid, sid, pass, now = Date.now() }) {
  const [payload, sig] = String(pass || '').split('.');
  if (!payload || !sig || payload.length > 400 || !secret) return false;
  if (!eq(b64u.enc(hmac(secret, 'pass', payload)), sig)) return false;
  let p; try { p = JSON.parse(b64u.dec(payload).toString()); } catch (_) { return false; }
  return p.u === uid && p.s === (sid || '') && p.e > now;
}
/* session_id of a Supabase access token (the token was already verified by requireUser; this only reads the claim) */
function sessionIdOf(authorization) {
  const m = /^Bearer\s+([\w-]+)\.([\w-]+)\.([\w-]+)$/i.exec(String(authorization || '')); if (!m) return '';
  try { return String(JSON.parse(b64u.dec(m[2]).toString()).session_id || ''); } catch (_) { return ''; }
}
const maskEmail = (e) => { const [l, d] = String(e || '').split('@'); if (!d) return ''; return (l.length <= 2 ? l[0] + '*' : l[0] + '*'.repeat(Math.min(5, l.length - 2)) + l.slice(-1)) + '@' + d; };
module.exports = { makeChallenge, checkChallenge, makePass, checkPass, sessionIdOf, maskEmail, CODE_TTL_MS, PASS_TTL_MS, b64u };
