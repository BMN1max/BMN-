'use strict';
const { randomUUID } = require('node:crypto');
const { CATEGORIES, moderateListing } = require('./moderation');
const { LINK_TYPES, checkLink, assessReachability, safeBrowsing } = require('./links');
const { IMAGE_TYPES } = require('./storage');

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const IMAGE_KEY = new RegExp(`^shop/(${UUID})/${UUID}\\.(jpg|png|webp)$`, 'i');
const ID_RE = new RegExp(`^${UUID}$`, 'i');
const REPORT_REASONS = ['scam', 'weapons', 'drugs', 'adult', 'fake', 'harmful_link', 'other'];
const MAX_IMAGE = 5 * 1024 * 1024;
const DAY = 24 * 3600 * 1000;

function sniff(buf) { if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg'; if (buf.slice(0, 4).toString('hex') === '89504e47') return 'image/png'; if (buf.slice(0, 4).toString() === 'RIFF' && buf.slice(8, 12).toString() === 'WEBP') return 'image/webp'; return null; }
const num = (v, d, lo, hi) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.floor(n))) : d; };

function createRouter({ express, store, storage, imageCheck, requireUser, rateLimit, env = process.env, log = console, fetchImpl = globalThis.fetch, lookup, now = () => Date.now() }) {
  const router = express.Router();
  const lim = (windowMs, limit, message) => (rateLimit ? rateLimit({ windowMs, limit, standardHeaders: true, legacyHeaders: false, message: { error: message } }) : (_q, _s, n) => n());
  const readLimit = lim(60_000, 120, 'Too many requests. Please slow down.'), writeLimit = lim(3_600_000, 12, 'You are posting too fast. Try again later.'), reportLimit = lim(3_600_000, 30, 'Too many reports. Try again later.');
  const MAX_ACTIVE = num(env.SHOP_MAX_ACTIVE, 30, 1, 500), REPORTS_TO_HIDE = num(env.SHOP_REPORTS_TO_HIDE, 3, 1, 50), sbKey = String(env.GOOGLE_SAFE_BROWSING_KEY || '').trim();
  const base = (req) => { const c = String(env.PUBLIC_API_URL || '').trim().replace(/\/+$/, ''); return c || `https://${req.get && req.get('host') || 'localhost'}`; };
  const fail = (res, e, fallback) => {
    if (e && e.code === store.NOT_READY) return res.status(503).json({ error: 'The Shop is opening soon.', code: 'shop_not_ready' });
    if (e && e.code === 'storage_off') return res.status(503).json({ error: 'Photo upload is not available right now.', code: 'storage_off' });
    log.error && log.error('[shop] ' + (fallback || 'request failed') + ': ' + (e && e.message));
    return res.status(500).json({ error: fallback || 'Something went wrong. Please try again.' });
  };
  const pub = (r, profiles, req) => ({
    id: r.id, title: r.title, description: r.description, category: r.category, price: Number(r.price), currency: r.currency, link_url: r.link_url, link_type: r.link_type,
    image_url: r.image_key ? `${base(req)}/api/shop/image?key=${encodeURIComponent(r.image_key)}` : null, created_at: r.created_at,
    seller: { id: r.seller_id, username: (profiles[r.seller_id] || {}).username || null, name: (profiles[r.seller_id] || {}).display_name || (profiles[r.seller_id] || {}).username || 'Member' }
  });
  const uid = (req) => req.user && String(req.user.id);

  router.get('/categories', (_req, res) => res.json({ categories: CATEGORIES, link_types: LINK_TYPES }));

  router.get('/listings', readLimit, async (req, res) => {
    try {
      const category = CATEGORIES.some((c) => c.id === req.query.category) ? req.query.category : null;
      const linkType = LINK_TYPES.includes(req.query.link_type) ? req.query.link_type : null;
      const seller = typeof req.query.seller === 'string' && ID_RE.test(req.query.seller) ? req.query.seller : null;
      const before = typeof req.query.before === 'string' && !Number.isNaN(Date.parse(req.query.before)) ? new Date(req.query.before).toISOString() : null;
      const limit = num(req.query.limit, 24, 1, 40);
      const rows = await store.listActive({ q: typeof req.query.q === 'string' ? req.query.q : '', category, linkType, seller, before, limit });
      const profiles = await store.profiles([...new Set(rows.map((r) => r.seller_id))]);
      res.set('Cache-Control', 'public, max-age=20');
      res.json({ listings: rows.map((r) => pub(r, profiles, req)), next: rows.length === limit ? rows[rows.length - 1].created_at : null });
    } catch (e) { fail(res, e, 'Could not load the Shop.'); }
  });

  router.get('/mine', requireUser, readLimit, async (req, res) => {
    try {
      const rows = await store.mine(uid(req)), profiles = await store.profiles([uid(req)]);
      res.set('Cache-Control', 'private, no-store');
      res.json({ listings: rows.map((r) => ({ ...pub(r, profiles, req), status: r.status, removal_reason: r.removal_reason || null })) });
    } catch (e) { fail(res, e, 'Could not load your listings.'); }
  });

  router.post('/presign-image', requireUser, writeLimit, async (req, res) => {
    try {
      const type = String((req.body && req.body.content_type) || '').split(';')[0].trim().toLowerCase(), size = Number(req.body && req.body.size_bytes);
      if (!IMAGE_TYPES[type]) return res.status(415).json({ error: 'Photos must be JPEG, PNG or WebP.' });
      if (!Number.isSafeInteger(size) || size < 1 || size > MAX_IMAGE) return res.status(413).json({ error: 'The photo must be under 5 MB.' });
      const key = `shop/${uid(req)}/${randomUUID()}.${IMAGE_TYPES[type]}`;
      const upload_url = await storage.presignPut(key, type);
      res.json({ upload_url, object_key: key, headers: { 'Content-Type': type }, max_bytes: MAX_IMAGE });
    } catch (e) { fail(res, e, 'Photo upload is not available right now.'); }
  });

  router.get('/image', async (req, res) => {
    const key = typeof req.query.key === 'string' ? req.query.key : '';
    if (!IMAGE_KEY.test(key)) return res.status(400).json({ error: 'Invalid image key.' });
    try { const url = await storage.presignGet(key); res.set('Cache-Control', 'private, no-store, max-age=0'); res.set('Referrer-Policy', 'no-referrer'); return res.redirect(302, url); }
    catch (e) { return fail(res, e, 'Photo is not available right now.'); }
  });

  router.post('/listings', requireUser, writeLimit, async (req, res) => {
    const me = uid(req), b = req.body || {}, t0 = now();
    try {
      if (await store.rejectsSince(me, new Date(t0 - DAY).toISOString()) >= 3) return res.status(429).json({ error: 'Posting is paused for 24 hours after repeated policy violations.', code: 'paused' });
      const m = moderateListing(b);
      const reject = async (reasons, status = 422, severe = []) => { await store.log({ user_id: me, decision: 'rejected', codes: [...new Set(reasons.map((r) => r.code))].slice(0, 12), severe: severe.length > 0 }); return res.status(status).json({ error: reasons[0].message, reasons: reasons.map((r) => ({ field: r.field, message: r.message })) }); };
      if (!m.ok) return reject(m.reasons, 422, m.severe);
      const c = m.clean;
      if (await store.countActive(me) >= MAX_ACTIVE) return res.status(409).json({ error: `You can have ${MAX_ACTIVE} listings at a time. Remove one to add another.` });
      if (await store.findDuplicate(me, c.title, c.link, new Date(t0 - DAY).toISOString())) return res.status(409).json({ error: 'You already posted this item in the last day.' });
      // the link must be alive and not on Google's danger list
      const reach = await assessReachability(c.link, { fetchImpl, lookup });
      if (reach.state === 'dead' || reach.state === 'unsafe') return reject([{ field: 'link', code: 'link_' + reach.state, message: 'This link cannot be used: ' + reach.reason }], 422, []);
      if (sbKey) { const sb = await safeBrowsing(c.link, { key: sbKey, fetchImpl }); if (sb.state === 'unsafe') return reject([{ field: 'link', code: 'link_unsafe', message: 'This link was flagged as dangerous (phishing, malware or unwanted software).' }], 422, ['illegal']); }
      // photo: must be this member's own upload, a real image, and (when the photo check is on) must pass it
      let image_key = null;
      if (b.image_key) {
        const k = String(b.image_key), km = IMAGE_KEY.exec(k);
        if (!km || km[1].toLowerCase() !== me.toLowerCase()) return res.status(422).json({ error: 'That photo is not yours.', reasons: [{ field: 'image', message: 'That photo is not yours. Upload it again.' }] });
        const h = await storage.head(k);
        if (!h || !/^image\//.test(h.contentType) || h.size < 1 || h.size > MAX_IMAGE) return res.status(422).json({ error: 'The photo did not upload.', reasons: [{ field: 'image', message: 'The photo did not upload. Try again.' }] });
        if (imageCheck && imageCheck.enabled) {
          const bytes = await storage.bytes(k, MAX_IMAGE), mt = sniff(bytes);
          if (!mt) return reject([{ field: 'image', code: 'image_type', message: 'That file is not a photo.' }]);
          const v = await imageCheck.check({ bytes, mediaType: mt });
          if (v.state === 'reject') return reject([{ field: 'image', code: 'image_' + v.reason, message: v.message }], 422, ['nudity', 'sexual', 'weapon', 'drugs', 'minor_safety'].includes(v.reason) ? [v.reason] : []);
          if (v.state !== 'allow') return res.status(503).json({ error: 'We could not check your photo right now. Please try again in a minute.', code: 'photo_check_unavailable' });
        }
        image_key = k;
      }
      const row = await store.insert({ seller_id: me, title: c.title, description: c.description, category: c.category, price: c.price, currency: c.currency, link_url: c.link, link_type: c.link_type, image_key, status: 'active', link_checked_at: new Date(t0).toISOString() });
      const profiles = await store.profiles([me]);
      res.status(201).json({ listing: pub(row, profiles, req) });
    } catch (e) { fail(res, e, 'Could not post your listing.'); }
  });

  router.delete('/listings/:id', requireUser, writeLimit, async (req, res) => {
    if (!ID_RE.test(req.params.id)) return res.status(400).json({ error: 'Invalid listing.' });
    try { const gone = await store.deleteOwn(req.params.id, uid(req)); return gone.length ? res.json({ ok: true }) : res.status(404).json({ error: 'Listing not found.' }); }
    catch (e) { return fail(res, e, 'Could not delete the listing.'); }
  });

  router.post('/listings/:id/report', requireUser, reportLimit, async (req, res) => {
    if (!ID_RE.test(req.params.id)) return res.status(400).json({ error: 'Invalid listing.' });
    try {
      const l = await store.get(req.params.id);
      if (!l || l.status !== 'active') return res.status(404).json({ error: 'Listing not found.' });
      if (l.seller_id === uid(req)) return res.status(400).json({ error: 'You cannot report your own listing.' });
      const reason = REPORT_REASONS.includes(req.body && req.body.reason) ? req.body.reason : 'other';
      const n = await store.addReport(l.id, uid(req), reason);
      let hidden = false;
      if (n >= REPORTS_TO_HIDE) { await store.remove(l.id, 'reports'); await store.log({ user_id: l.seller_id, decision: 'removed', codes: ['reports'], severe: false }); hidden = true; }
      res.json({ ok: true, hidden });
    } catch (e) { fail(res, e, 'Could not send your report.'); }
  });

  return router;
}

/** Re-check links of listings that are already live (a site can turn bad or disappear after posting). Returns { checked, removed }. */
async function recheckLinks({ store, limit = 25, fetchImpl = globalThis.fetch, lookup, env = process.env, log = console }) {
  const sbKey = String(env.GOOGLE_SAFE_BROWSING_KEY || '').trim(); let checked = 0, removed = 0;
  for (const l of await store.forRecheck(limit)) {
    checked++;
    let reason = null; const c = checkLink(l.link_url, l.link_type);
    if (!c.ok) reason = 'link_invalid';
    else {
      const r = await assessReachability(c.url, { fetchImpl, lookup });
      if (r.state === 'dead') reason = 'link_dead'; else if (r.state === 'unsafe') reason = 'link_unsafe';
      else if (sbKey && (await safeBrowsing(c.url, { key: sbKey, fetchImpl })).state === 'unsafe') reason = 'link_unsafe';
    }
    if (reason) { await store.remove(l.id, reason); await store.log({ user_id: l.seller_id, decision: 'removed', codes: [reason], severe: reason === 'link_unsafe' }); removed++; log.log && log.log('[shop] removed a listing: ' + reason); }
    else await store.markChecked(l.id);
  }
  return { checked, removed };
}

module.exports = { createRouter, recheckLinks, IMAGE_KEY };
