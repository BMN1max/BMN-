'use strict';
/* Sends one email through an HTTPS mail API (Resend-compatible: POST { from, to, subject, text, html } with a Bearer key). No dependency is needed.
   Env (Render):  RESEND_API_KEY, MAIL_FROM (an address on a domain you verified with the mail provider, e.g. "BMN <security@yourdomain>")
   Optional:      MAIL_API_URL (default https://api.resend.com/emails; also used by the tests to point at a local fake mailbox). */
function createMailer({ env = process.env, fetchImpl = globalThis.fetch, log = console } = {}) {
  const key = (env.RESEND_API_KEY || '').trim(), from = (env.MAIL_FROM || '').trim(), url = (env.MAIL_API_URL || 'https://api.resend.com/emails').trim();
  const enabled = !!(key && from && typeof fetchImpl === 'function');
  async function send({ to, subject, text, html }) {
    if (!enabled) throw Object.assign(new Error('Email is not configured on the server.'), { code: 'mail_off' });
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 10_000);
    try {
      const r = await fetchImpl(url, { method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' }, body: JSON.stringify({ from, to: [to], subject, text, html }), signal: ctl.signal });
      if (!r.ok) { const body = await r.text().catch(() => ''); throw Object.assign(new Error('Mail provider answered ' + r.status + (body ? ': ' + body.slice(0, 160) : '')), { code: 'mail_failed' }); }
      return true;
    } catch (e) { if (e.code) throw e; throw Object.assign(new Error('Mail could not be sent: ' + (e && e.name === 'AbortError' ? 'timed out' : e.message)), { code: 'mail_failed' }); }
    finally { clearTimeout(t); }
  }
  return { enabled, send };
}
module.exports = { createMailer };
