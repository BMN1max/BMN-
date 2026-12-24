'use strict';
/* /api/2fa/*  Two-step verification by email code + new-sign-in alert emails.
   Settings live in the person's Supabase app_metadata.bmn_security ({ twoStep, alerts, devices }) which only the server can write (service role): NO table or column is added.
   A "pass" proves one SESSION entered its emailed code. The mutating media/tips routes refuse a 2FA account without a valid pass (see guard in index.js).
   Direct database access from the browser is NOT covered by this module (see two-factor/README.md "What is and is not protected"). */
const crypto = require('node:crypto');
const { makeChallenge, checkChallenge, makePass, checkPass, sessionIdOf, maskEmail } = require('./codes');
const { codeEmail, alertEmail, deviceLabel } = require('./emails');
const MAX_TRIES = 5, RESEND_MS = 30_000, MAX_DEVICES = 12;

function securityOf(user) { const s = user && user.app_metadata && user.app_metadata.bmn_security; return { twoStep: !!(s && s.twoStep), alerts: !!(s && s.alerts), devices: Array.isArray(s && s.devices) ? s.devices.slice(0, MAX_DEVICES) : [] }; }

function createRouter({ express, store, requireUser, rateLimit, mailer, secret, log = console, now = () => Date.now(), missing: opts_missing = [] }) {
  const r = express.Router();
  const lim = (limit) => rateLimit({ windowMs: 60_000, limit, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many requests. Try again in a minute.' } });
  const available = !!(secret && mailer && mailer.enabled);
  const tries = new Map(), lastSent = new Map();   // in memory: a restart only forces the person to ask for a fresh code
  const sweep = () => { const t = now(); for (const [k, v] of tries) if (v.exp < t) tries.delete(k); for (const [k, v] of lastSent) if (t - v > RESEND_MS * 4) lastSent.delete(k); };
  const needOn = (res) => { if (available) return true; res.status(503).json({ error: 'Two-step verification is not set up on the server yet.', code: 'not_configured' }); return false; };
  const passOk = (req) => checkPass({ secret, uid: req.user.id, sid: sessionIdOf(req.headers.authorization), pass: req.headers['x-bmn-2fa'], now: now() });
  const mint = (req) => makePass({ secret, uid: req.user.id, sid: sessionIdOf(req.headers.authorization), now: now() });

  async function start(req, res, purpose) {
    if (!needOn(res)) return;
    const sec = securityOf(req.user), email = req.user.email;
    if (!email) return res.status(400).json({ error: 'Your account has no email address.' });
    if (purpose === 'login' && !sec.twoStep) return res.status(409).json({ error: 'Two-step verification is off for this account.' });
    if (purpose === 'enable' && sec.twoStep) return res.status(409).json({ error: 'Two-step verification is already on.' });
    if (purpose === 'disable' && !sec.twoStep) return res.status(409).json({ error: 'Two-step verification is already off.' });
    if (purpose === 'disable' && !passOk(req)) return res.status(403).json({ error: 'Verify this sign-in first.', code: 'two_factor_required' });
    sweep(); const key = req.user.id + ':' + purpose, last = lastSent.get(key) || 0;
    if (now() - last < RESEND_MS) return res.status(429).json({ error: 'Please wait a few seconds before asking for another code.', retryInMs: RESEND_MS - (now() - last) });
    const c = makeChallenge({ secret, uid: req.user.id, purpose, now: now() }), mail = codeEmail(purpose, c.code);
    try { await mailer.send({ to: email, ...mail }); }
    catch (e) { log.error?.('[2fa] mail failed:', e.message); return res.status(502).json({ error: 'We could not send the email. Try again in a moment.' }); }
    lastSent.set(key, now()); tries.set(c.nonce, { n: 0, exp: c.expires });
    res.json({ ok: true, challenge: c.challenge, sentTo: maskEmail(email), expiresInSec: Math.round((c.expires - now()) / 1000) });
  }
  function verify(req, res, purpose) {
    if (!needOn(res)) return null;
    const { challenge, code } = req.body || {};
    const v = checkChallenge({ secret, uid: req.user.id, purpose, challenge, code, now: now() });
    if (v.reason === 'malformed' || v.reason === 'signature' || v.reason === 'user' || v.reason === 'purpose') { res.status(400).json({ error: 'That code request is not valid. Ask for a new code.', code: 'bad_challenge' }); return null; }
    if (v.reason === 'expired') { res.status(400).json({ error: 'That code has expired. Ask for a new one.', code: 'expired' }); return null; }
    const t = tries.get(v.nonce) || { n: 0, exp: v.expires || now() + 600000 };
    if (t.n >= MAX_TRIES) { res.status(429).json({ error: 'Too many wrong codes. Ask for a new code.', code: 'locked' }); return null; }
    if (!v.ok) { t.n++; tries.set(v.nonce, t); res.status(400).json({ error: 'That code is not right.' + (MAX_TRIES - t.n > 0 ? ' ' + (MAX_TRIES - t.n) + ' tries left.' : ''), code: 'wrong_code', triesLeft: Math.max(0, MAX_TRIES - t.n) }); return null; }
    tries.set(v.nonce, { n: MAX_TRIES, exp: v.expires });   // a code works once
    return v;
  }

  r.get('/status', lim(60), requireUser, (req, res) => {
    const s = securityOf(req.user);
    res.json({ available, missing: available ? [] : (opts_missing || []), enabled: s.twoStep, alerts: s.alerts, passed: s.twoStep ? passOk(req) : true, email: maskEmail(req.user.email) });
  });
  r.post('/enable/start', lim(10), requireUser, (req, res) => start(req, res, 'enable'));
  r.post('/enable/confirm', lim(20), requireUser, async (req, res) => {
    const v = verify(req, res, 'enable'); if (!v) return;
    try { const s = securityOf(req.user); await store.setSecurity(req.user, { ...s, twoStep: true }); res.json({ ok: true, enabled: true, pass: mint(req) }); }
    catch (e) { log.error?.('[2fa] enable failed:', e.message); res.status(500).json({ error: 'Could not turn on two-step verification.' }); }
  });
  r.post('/disable/start', lim(10), requireUser, (req, res) => start(req, res, 'disable'));
  r.post('/disable/confirm', lim(20), requireUser, async (req, res) => {
    if (securityOf(req.user).twoStep && !passOk(req)) return res.status(403).json({ error: 'Verify this sign-in first.', code: 'two_factor_required' });
    const v = verify(req, res, 'disable'); if (!v) return;
    try { const s = securityOf(req.user); await store.setSecurity(req.user, { ...s, twoStep: false }); res.json({ ok: true, enabled: false }); }
    catch (e) { log.error?.('[2fa] disable failed:', e.message); res.status(500).json({ error: 'Could not turn off two-step verification.' }); }
  });
  r.post('/login/start', lim(10), requireUser, (req, res) => start(req, res, 'login'));
  r.post('/login/verify', lim(20), requireUser, (req, res) => {
    const v = verify(req, res, 'login'); if (!v) return;
    res.json({ ok: true, pass: mint(req) });
  });
  r.post('/alerts', lim(20), requireUser, async (req, res) => {
    if (!needOn(res)) return;
    const on = !!(req.body && req.body.enabled), s = securityOf(req.user);
    if (s.twoStep && !passOk(req)) return res.status(403).json({ error: 'Verify this sign-in first.', code: 'two_factor_required' });
    try { await store.setSecurity(req.user, { ...s, alerts: on, devices: on ? s.devices : [] }); res.json({ ok: true, alerts: on }); }
    catch (e) { log.error?.('[2fa] alerts failed:', e.message); res.status(500).json({ error: 'Could not save this setting.' }); }
  });
  /* Called by the app after a successful sign-in. Emails ONLY for a device that was not seen before (the first device is learned silently). */
  r.post('/alert', lim(20), requireUser, async (req, res) => {
    const s = securityOf(req.user);
    if (!available || !s.alerts || !req.user.email) return res.json({ ok: true, sent: false });
    if (s.twoStep && !passOk(req)) return res.status(403).json({ error: 'Verify this sign-in first.', code: 'two_factor_required' });
    const dev = String(req.headers['x-bmn-device'] || '').slice(0, 80) || String(req.headers['user-agent'] || '').slice(0, 200);
    const id = crypto.createHash('sha256').update(req.user.id + '|' + dev).digest('base64url').slice(0, 16);
    if (s.devices.includes(id)) return res.json({ ok: true, sent: false });
    const first = s.devices.length === 0;
    try {
      await store.setSecurity(req.user, { ...s, devices: [id, ...s.devices].slice(0, MAX_DEVICES) });
      if (first) return res.json({ ok: true, sent: false, learned: true });
      await mailer.send({ to: req.user.email, ...alertEmail({ when: new Date(now()).toUTCString(), device: deviceLabel(req.headers['user-agent']), ip: req.ip }) });
      res.json({ ok: true, sent: true });
    } catch (e) { log.error?.('[2fa] alert failed:', e.message); res.json({ ok: true, sent: false }); }
  });
  return r;
}
module.exports = { createRouter, securityOf };
