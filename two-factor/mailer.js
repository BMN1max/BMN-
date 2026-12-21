'use strict';
/* Sends one email through an HTTPS mail API. No dependency is needed, and no domain of your own is needed with Brevo.
   Two providers are supported (HTTPS only: Render's free instances block SMTP ports, so SMTP cannot be used):

   Brevo (works WITHOUT your own domain: verify one sender address, e.g. a Gmail address, in the Brevo dashboard; free tier is about 300 emails a day)
     Env (Render):  BREVO_API_KEY, MAIL_FROM   (MAIL_FROM = the sender address you verified in Brevo, optionally "BMN <you@gmail.com>")
   Resend (needs a domain you own and verified; without one Resend only delivers to the account owner's own address)
     Env (Render):  RESEND_API_KEY, MAIL_FROM
   If both keys exist, Brevo is used. Optional MAIL_PROVIDER=brevo|resend forces one. Optional MAIL_API_URL overrides the endpoint
   (used by the tests to point at a local fake mailbox). */
function parseFrom(raw) {
  const s = String(raw || '').trim(), m = /^\s*"?([^"<]*?)"?\s*<([^<>\s]+@[^<>\s]+)>\s*$/.exec(s);
  if (m) return { name: m[1].trim() || 'BMN', email: m[2] };
  return /^[^<>\s]+@[^<>\s]+$/.test(s) ? { name: 'BMN', email: s } : null;
}
function createMailer({ env = process.env, fetchImpl = globalThis.fetch, log = console } = {}) {
  const brevoKey = (env.BREVO_API_KEY || '').trim(), resendKey = (env.RESEND_API_KEY || '').trim(), fromRaw = (env.MAIL_FROM || '').trim();
  let provider = String(env.MAIL_PROVIDER || '').trim().toLowerCase();
  if (provider !== 'brevo' && provider !== 'resend') provider = brevoKey ? 'brevo' : 'resend';
  const key = provider === 'brevo' ? brevoKey : resendKey, from = parseFrom(fromRaw);
  const url = (env.MAIL_API_URL || (provider === 'brevo' ? 'https://api.brevo.com/v3/smtp/email' : 'https://api.resend.com/emails')).trim();
  const enabled = !!(key && from && typeof fetchImpl === 'function');
  async function send({ to, subject, text, html }) {
    if (!enabled) throw Object.assign(new Error('Email is not configured on the server.'), { code: 'mail_off' });
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 10_000);
    const req = provider === 'brevo'
      ? { headers: { 'api-key': key, accept: 'application/json', 'Content-Type': 'application/json' }, body: { sender: { name: from.name, email: from.email }, to: [{ email: to }], subject, textContent: text, htmlContent: html } }
      : { headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' }, body: { from: from.name ? from.name + ' <' + from.email + '>' : from.email, to: [to], subject, text, html } };
    try {
      const r = await fetchImpl(url, { method: 'POST', headers: req.headers, body: JSON.stringify(req.body), signal: ctl.signal });
      if (!r.ok) { const body = await r.text().catch(() => ''); throw Object.assign(new Error('Mail provider answered ' + r.status + (body ? ': ' + body.slice(0, 160) : '')), { code: 'mail_failed' }); }
      return true;
    } catch (e) { if (e.code) throw e; throw Object.assign(new Error('Mail could not be sent: ' + (e && e.name === 'AbortError' ? 'timed out' : e.message)), { code: 'mail_failed' }); }
    finally { clearTimeout(t); }
  }
  return { enabled, provider, send };
}
module.exports = { createMailer, parseFrom };
