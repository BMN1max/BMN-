'use strict';
/* /api/signup/*  Create an account only AFTER the person proves they own the email address (6-digit code by email).
   Same stateless signed-code design as the two-step module: nothing is stored in a database, no schema change.
   start    { email }                                   -> emails a code, returns a signed challenge
   complete { email, challenge, code, password, ... }   -> checks the code, then creates the account (already email-confirmed) with the service key
   The browser then signs in normally with that email and password. The password only travels over HTTPS and is never stored by this module. */
const { makeChallenge, checkChallenge, maskEmail } = require('./codes');
const { codeEmail } = require('./emails');
const MAX_TRIES = 5, RESEND_MS = 30_000;
const EMAIL_RE = /^[^\s@<>()\[\]\\,;:"]+@[^\s@<>()\[\]\\,;:"]+\.[^\s@<>()\[\]\\,;:"]{2,}$/;
const normEmail = (e) => String(e || '').trim().toLowerCase();

function createSignupRouter({ express, supabaseAdmin, rateLimit, mailer, secret, log = console, now = () => Date.now(), missing = [] }) {
  const r = express.Router();
  const lim = (limit) => rateLimit({ windowMs: 60_000, limit, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many requests. Try again in a minute.' } });
  const available = !!(secret && mailer && mailer.enabled && supabaseAdmin);
  const tries = new Map(), lastSent = new Map();
  const sweep = () => { const t = now(); for (const [k, v] of tries) if (v.exp < t) tries.delete(k); for (const [k, v] of lastSent) if (t - v > RESEND_MS * 4) lastSent.delete(k); };
  const needOn = (res) => { if (available) return true; res.status(503).json({ error: 'Creating accounts with an email code is not set up on the server yet.', code: 'not_configured', missing }); return false; };
  const uidOf = (email) => 'signup:' + email;

  r.get('/status', lim(60), (_req, res) => res.json({ available, missing: available ? [] : missing }));

  r.post('/start', lim(8), async (req, res) => {
    if (!needOn(res)) return;
    const email = normEmail(req.body && req.body.email);
    if (!EMAIL_RE.test(email) || email.length > 254) return res.status(400).json({ error: 'That email address does not look right.', code: 'bad_email' });
    sweep(); const last = lastSent.get(email) || 0;
    if (now() - last < RESEND_MS) return res.status(429).json({ error: 'Please wait a few seconds before asking for another code.', retryInMs: RESEND_MS - (now() - last) });
    const c = makeChallenge({ secret, uid: uidOf(email), purpose: 'signup', now: now() }), mail = codeEmail('signup', c.code);
    try { await mailer.send({ to: email, ...mail }); }
    catch (e) { log.error?.('[signup] mail failed:', e.message); return res.status(502).json({ error: 'We could not send the email. Check the address and try again in a moment.' }); }
    lastSent.set(email, now()); tries.set(c.nonce, { n: 0, exp: c.expires });
    res.json({ ok: true, challenge: c.challenge, sentTo: maskEmail(email), expiresInSec: Math.round((c.expires - now()) / 1000) });
  });

  r.post('/complete', lim(12), async (req, res) => {
    if (!needOn(res)) return;
    const b = req.body || {}, email = normEmail(b.email), password = String(b.password || '');
    if (!EMAIL_RE.test(email)) return res.status(400).json({ error: 'That email address does not look right.', code: 'bad_email' });
    if (password.length < 8 || password.length > 200) return res.status(400).json({ error: 'Choose a password with at least 8 characters.', code: 'weak_password' });
    const v = checkChallenge({ secret, uid: uidOf(email), purpose: 'signup', challenge: b.challenge, code: b.code, now: now() });
    if (['malformed', 'signature', 'user', 'purpose'].includes(v.reason)) return res.status(400).json({ error: 'That code request is not valid. Ask for a new code.', code: 'bad_challenge' });
    if (v.reason === 'expired') return res.status(400).json({ error: 'That code has expired. Ask for a new one.', code: 'expired' });
    const t = tries.get(v.nonce) || { n: 0, exp: v.expires || now() + 600000 };
    if (t.n >= MAX_TRIES) return res.status(429).json({ error: 'Too many wrong codes. Ask for a new code.', code: 'locked' });
    if (!v.ok) { t.n++; tries.set(v.nonce, t); return res.status(400).json({ error: 'That code is not right.' + (MAX_TRIES - t.n > 0 ? ' ' + (MAX_TRIES - t.n) + ' tries left.' : ''), code: 'wrong_code', triesLeft: Math.max(0, MAX_TRIES - t.n) }); }
    tries.set(v.nonce, { n: MAX_TRIES, exp: v.expires });   // a code works once
    const username = email.split('@')[0].replace(/[^a-z0-9_.]/g, '').slice(0, 24) || 'creator';
    try {
      const { error } = await supabaseAdmin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { username, display_name: username, signup_verified_by: 'email_code' } });
      if (error) {
        if (/already|registered|exists|duplicate/i.test(error.message || '') || error.status === 422 && /email/i.test(error.message || '')) return res.status(409).json({ error: 'This email already has an account. Log in instead, or use Forgot password.', code: 'exists' });
        if (/password/i.test(error.message || '')) return res.status(400).json({ error: 'Choose a stronger password.', code: 'weak_password' });
        throw new Error(error.message);
      }
      res.json({ ok: true });
    } catch (e) { log.error?.('[signup] create failed:', e.message); res.status(500).json({ error: 'We could not create your account. Please try again in a moment.' }); }
  });
  return r;
}
module.exports = { createSignupRouter };
