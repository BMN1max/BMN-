'use strict';
/* Entry used by server.js. Safe by default: without a mail key (BREVO_API_KEY or RESEND_API_KEY), MAIL_FROM and TWO_FACTOR_SECRET the routes answer "not configured" and the guard lets everything through.
   Env (Render):  TWO_FACTOR_SECRET (a long random string, 32+ characters), BREVO_API_KEY or RESEND_API_KEY, MAIL_FROM   (see two-factor/README.md) */
const { createMailer } = require('./mailer');
const { createStore } = require('./store');
const { createRouter, securityOf } = require('./router');
const { checkPass, sessionIdOf } = require('./codes');

function createTwoFactor({ express, supabaseAdmin, requireUser, rateLimit, env = process.env, log = console, mailer = createMailer({ env, log }), store = createStore(supabaseAdmin), now = () => Date.now() }) {
  const secret = String(env.TWO_FACTOR_SECRET || '').trim();
  const weak = secret.length < 32;
  const enabled = !!(mailer.enabled && !weak);
  if (secret && weak) log.error?.('[2fa] TWO_FACTOR_SECRET is shorter than 32 characters: two-step verification is OFF.');
  const router = express ? createRouter({ express, store, requireUser, rateLimit, mailer, secret: weak ? '' : secret, log, now }) : null;
  /* Use on routes that change things (media upload, tips). A 2FA account needs a pass for this session; everyone else is untouched. */
  function guard(req, res, next) {
    if (!enabled || req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next();
    return requireUser(req, res, () => {
      if (!securityOf(req.user).twoStep) return next();
      const ok = checkPass({ secret, uid: req.user.id, sid: sessionIdOf(req.headers.authorization), pass: req.headers['x-bmn-2fa'], now: now() });
      if (ok) return next();
      return res.status(403).json({ error: 'Enter your email code to continue.', code: 'two_factor_required' });
    });
  }
  log.log?.(enabled ? '[2fa] two-step verification is available' : '[2fa] not configured (needs TWO_FACTOR_SECRET, MAIL_FROM and BREVO_API_KEY (or RESEND_API_KEY)); it is OFF');
  return { router, guard, enabled };
}
module.exports = { createTwoFactor };
