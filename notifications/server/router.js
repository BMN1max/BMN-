'use strict';
/* /api/push/*  — every route except public-key needs a signed-in person (requireUser verifies the Supabase access token). */
const { isAllowedPushEndpoint, b64u } = require('./webpush');
const MAX_SUBS_PER_USER = 8;
const platformOf = (ua) => { ua = String(ua || ''); return /iPhone|iPad|iPod/i.test(ua) ? 'ios' : /Android/i.test(ua) ? 'android' : /Macintosh|Windows|Linux|CrOS/i.test(ua) ? 'desktop' : 'other'; };

function validateSubscription(sub) {
  if (!sub || typeof sub !== 'object') return 'Missing subscription.';
  if (typeof sub.endpoint !== 'string' || sub.endpoint.length > 2048 || !isAllowedPushEndpoint(sub.endpoint)) return 'That push endpoint is not from a supported push service.';
  const k = sub.keys || {};
  let p, a; try { p = b64u.dec(k.p256dh); a = b64u.dec(k.auth); } catch (_) { return 'Invalid subscription keys.'; }
  if (p.length !== 65 || p[0] !== 4 || a.length !== 16) return 'Invalid subscription keys.';
  if (sub.expirationTime != null && !Number.isFinite(Number(sub.expirationTime))) return 'Invalid expiration time.';
  return null;
}

function createRouter({ express, store, requireUser, rateLimit, vapid, send, log = console }) {
  const r = express.Router();
  const lim = (limit) => rateLimit({ windowMs: 60_000, limit, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many requests. Try again in a minute.' } });
  const enabled = !!vapid;

  r.get('/public-key', lim(60), (_req, res) => { res.set('Cache-Control', 'public, max-age=300'); res.json({ enabled, publicKey: enabled ? vapid.publicKey : null }); });

  r.post('/subscribe', lim(20), requireUser, async (req, res) => {
    if (!enabled) return res.status(503).json({ error: 'Push notifications are not configured on the server yet.' });
    const sub = req.body && req.body.subscription, bad = validateSubscription(sub);
    if (bad) return res.status(400).json({ error: bad });
    try {
      const own = await store.subsOfUser(req.user.id);
      const others = own.filter((s) => s.endpoint !== sub.endpoint);
      for (const old of others.slice(0, Math.max(0, others.length - (MAX_SUBS_PER_USER - 1)))) await store.deleteSubById(old.id);   // keep the newest devices
      const exp = sub.expirationTime == null ? null : new Date(Number(sub.expirationTime)).toISOString();
      await store.upsertSub({ user_id: req.user.id, endpoint: sub.endpoint, p256dh: sub.keys.p256dh, auth: sub.keys.auth, expires_at: exp, user_agent: String(req.headers['user-agent'] || '').slice(0, 300), platform: platformOf(req.headers['user-agent']), last_seen_at: new Date().toISOString(), failure_count: 0, disabled_at: null });
      res.json({ ok: true });
    } catch (e) { log.error?.('[push] subscribe failed:', e.message); res.status(500).json({ error: 'Could not save this device.' }); }
  });

  r.post('/unsubscribe', lim(30), requireUser, async (req, res) => {
    const endpoint = req.body && req.body.endpoint;
    if (typeof endpoint !== 'string' || endpoint.length > 2048) return res.status(400).json({ error: 'Missing endpoint.' });
    try { await store.deleteUserSub(req.user.id, endpoint); res.json({ ok: true }); }
    catch (e) { log.error?.('[push] unsubscribe failed:', e.message); res.status(500).json({ error: 'Could not remove this device.' }); }
  });

  r.get('/status', lim(60), requireUser, async (req, res) => {
    try { const subs = await store.subsOfUser(req.user.id); res.json({ enabled, devices: subs.length }); }
    catch (e) { res.status(500).json({ error: 'Could not read push status.' }); }
  });

  // Device check, started by the person from Settings. Sends one clearly-labelled system test to THEIR OWN devices only.
  // It does not create a notification record, so nothing fake appears in anyone's history.
  r.post('/test', lim(4), requireUser, async (req, res) => {
    if (!enabled) return res.status(503).json({ error: 'Push notifications are not configured on the server yet.' });
    try {
      const subs = await store.subsOfUser(req.user.id);
      if (!subs.length) return res.status(404).json({ error: 'No device is registered for push yet.' });
      const payload = JSON.stringify({ v: 1, id: 'test', type: 'system', title: 'BMN', body: 'Push notifications are working on this device.', url: '/#notifications', tag: 'bmn-push-test', icon: '/bmn-icon-192.png', badge: '/bmn-icon-192.png', ts: Date.now(), test: true });
      let ok = 0, gone = 0;
      for (const s of subs) {
        const out = await send({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { vapid, urgency: 'high', topic: 'bmnpushtest', ttl: 60 });
        if (out.ok) ok++; else if (out.gone) { gone++; await store.deleteSubById(s.id); }
      }
      res.status(ok ? 200 : 502).json({ ok: ok > 0, delivered: ok, removed: gone, devices: subs.length });
    } catch (e) { log.error?.('[push] test failed:', e.message); res.status(500).json({ error: 'Test failed.' }); }
  });
  return r;
}
module.exports = { createRouter, validateSubscription, platformOf, MAX_SUBS_PER_USER };
