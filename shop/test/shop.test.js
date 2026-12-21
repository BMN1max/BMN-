/* Shop backend tests: link rules, word rules, the HTTP routes (fake express + in-memory store, no network, no database, no storage).
   Run: node shop/test/shop.test.js */
'use strict';
const assert = require('node:assert/strict');
const { checkLink, assessReachability, safeBrowsing, isPrivateIp } = require('../links');
const { scanText, moderateListing, CATEGORIES } = require('../moderation');
const { createImageChecker } = require('../image-check');
const { createRouter, recheckLinks } = require('../router');
const { createShop } = require('../index');
let pass = 0, fail = 0;
async function t(name, fn) { try { await fn(); pass++; console.log('PASS ' + name); } catch (e) { fail++; console.log('FAIL ' + name + '\n   ' + (e && e.stack || e).split('\n').slice(0, 4).join('\n   ')); } }

const ME = '11111111-1111-4111-8111-111111111111', OTHER = '22222222-2222-4222-8222-222222222222', THIRD = '33333333-3333-4333-8333-333333333333', FOURTH = '44444444-4444-4444-8444-444444444444';
const good = { title: 'Ankara dress', description: 'Size M. DM me on WhatsApp.', category: 'fashion', price: '15000', currency: 'NGN', link: 'wa.me/2348012345678', link_type: 'whatsapp' };

/* ---------- fakes ---------- */
function memStore() {
  const rows = [], reports = [], logs = []; let n = 0;
  const s = {
    NOT_READY: 'shop_not_ready', rows, reports, logs, ready: true,
    guard() { if (!s.ready) throw Object.assign(new Error('missing'), { code: 'shop_not_ready' }); },
    async listActive({ q, category, linkType, seller, before, limit }) { s.guard(); return rows.filter((r) => r.status === 'active' && (!category || r.category === category) && (!linkType || r.link_type === linkType) && (!seller || r.seller_id === seller) && (!before || r.created_at < before) && (!q || (r.title + ' ' + r.description).toLowerCase().includes(String(q).toLowerCase()))).sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, limit); },
    async mine(uid) { s.guard(); return rows.filter((r) => r.seller_id === uid); },
    async get(id) { s.guard(); return rows.find((r) => r.id === id) || null; },
    async insert(r) { s.guard(); const row = { id: '9' + String(++n).padStart(7, '0') + '-0000-4000-8000-000000000000', created_at: new Date(Date.now() + n).toISOString(), removal_reason: null, ...r }; rows.push(row); return row; },
    async deleteOwn(id, uid) { s.guard(); const i = rows.findIndex((r) => r.id === id && r.seller_id === uid); if (i < 0) return []; return rows.splice(i, 1); },
    async countActive(uid) { s.guard(); return rows.filter((r) => r.seller_id === uid && r.status === 'active').length; },
    async findDuplicate(uid, title, link) { s.guard(); return rows.some((r) => r.seller_id === uid && r.title === title && r.link_url === link && r.status === 'active'); },
    async addReport(id, reporter, reason) { s.guard(); if (!reports.some((r) => r.id === id && r.reporter === reporter)) reports.push({ id, reporter, reason }); return reports.filter((r) => r.id === id).length; },
    async remove(id, reason) { const r = rows.find((x) => x.id === id); if (r) { r.status = 'removed'; r.removal_reason = reason; } },
    async log(r) { logs.push({ ...r, created_at: new Date().toISOString() }); },
    async rejectsSince(uid) { return logs.filter((l) => l.user_id === uid && l.decision === 'rejected' && l.severe).length; },
    async forRecheck(limit) { return rows.filter((r) => r.status === 'active').slice(0, limit); },
    async markChecked(id) { const r = rows.find((x) => x.id === id); if (r) r.checked = true; },
    async profiles(ids) { return Object.fromEntries(ids.map((i) => [i, { id: i, username: 'user' + i.slice(0, 2), display_name: 'User ' + i.slice(0, 2) }])); }
  };
  return s;
}
function fakeExpress() { const routes = []; const mk = (method) => (path, ...h) => routes.push({ method, path, h }); return { Router: () => ({ routes, get: mk('GET'), post: mk('POST'), delete: mk('DELETE') }) }; }
function fakeRes() { const r = { code: 200, headers: {}, body: undefined, status(c) { r.code = c; return r; }, json(b) { r.body = b; return r; }, set(k, v) { r.headers[k] = v; return r; }, redirect(c, u) { r.code = c; r.loc = u; return r; } }; return r; }
const aliveFetch = async () => ({ status: 200, headers: { get: () => null }, body: null });
const okLookup = async () => [{ address: '93.184.216.34' }];
function mount({ store = memStore(), uid = ME, fetchImpl = aliveFetch, lookup = okLookup, env = {}, imageCheck = { enabled: false }, storage } = {}) {
  const calls = { put: [], head: {}, bytes: {} };
  storage = storage || { async presignPut(k, ct) { calls.put.push([k, ct]); return 'https://r2.test/put?sig=1'; }, async presignGet(k) { return 'https://r2.test/get?sig=2'; }, async head(k) { return calls.head[k] === undefined ? { size: 1000, contentType: 'image/jpeg' } : calls.head[k]; }, async bytes(k) { return calls.bytes[k] || Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]); } };
  const router = createRouter({ express: fakeExpress(), store, storage, imageCheck, requireUser: (_q, _s, n) => n && n(), rateLimit: null, env, log: { error() {}, log() {} }, fetchImpl, lookup });
  async function call(method, path, { body, query, params, user = uid } = {}) {
    const route = router.routes.find((r) => r.method === method && r.path === path); if (!route) throw new Error('no route ' + method + ' ' + path);
    const req = { method, body, query: query || {}, params: params || {}, user: user ? { id: user } : null, get: () => 'api.test' }, res = fakeRes();
    for (const h of route.h) { let nextCalled = false; await h(req, res, () => { nextCalled = true; }); if (!nextCalled) break; }
    return res;
  }
  return { call, store, calls, router };
}

(async () => {
  /* ---------- links ---------- */
  await t('links: good WhatsApp/Telegram/website links pass and are normalised; type is detected', () => {
    assert.deepEqual(checkLink('wa.me/2348012345678', 'whatsapp'), { ok: true, url: 'https://wa.me/2348012345678', host: 'wa.me', type: 'whatsapp' });
    assert.equal(checkLink('https://t.me/mystore').type, 'telegram'); assert.equal(checkLink('https://my-store.com.ng/p?id=1#x').url, 'https://my-store.com.ng/p?id=1');
    assert.equal(checkLink('https://instagram.com/me').type, 'instagram');
  });
  await t('links: http, shorteners, IPs, ports, passwords, look-alike hosts, bad TLDs, downloads and brand imitations are refused', () => {
    for (const u of ['http://shop.com', 'https://bit.ly/abc', 'https://tinyurl.com/x', 'https://127.0.0.1/a', 'https://[::1]/a', 'https://shop.com:8443/a', 'https://u:p@shop.com', 'https://xn--pple-43d.com', 'https://shop.tk', 'https://shop.com/app.apk', 'https://paypal-secure-login.com', 'https://binance.verify-wallet.net', 'https://localhost/x', 'https://intranet/x', 'javascript:alert(1)', 'https://shop.com/a b', ''])
      assert.equal(checkLink(u).ok, false, u);
    assert.equal(checkLink('https://paypal.com/me/x').ok, true); assert.equal(checkLink('https://www.paypal.me/x').ok, true);
  });
  await t('links: a chosen type must match the link', () => {
    assert.equal(checkLink('https://instagram.com/me', 'whatsapp').ok, false); assert.equal(checkLink('https://t.me/x', 'telegram').ok, true); assert.equal(checkLink('https://instagram.com/me', 'website').type, 'instagram');
  });
  await t('links: private/internal IP ranges are recognised', () => {
    for (const ip of ['10.0.0.1', '127.0.0.1', '169.254.169.254', '172.16.5.5', '192.168.1.1', '100.64.0.1', '::1', 'fd00::1', 'fe80::1', '::ffff:10.1.1.1']) assert.equal(isPrivateIp(ip), true, ip);
    for (const ip of ['93.184.216.34', '8.8.8.8', '2606:4700::1111']) assert.equal(isPrivateIp(ip), false, ip);
  });
  await t('reachability: dead / private / alive / redirect rules; the page body is never read', async () => {
    const hdr = (loc) => ({ get: (k) => (k === 'location' ? loc : null) });
    assert.equal((await assessReachability('https://nope.example', { lookup: async () => { throw Object.assign(new Error('x'), { code: 'ENOTFOUND' }); } })).state, 'dead');
    assert.equal((await assessReachability('https://evil.example', { lookup: async () => [{ address: '10.0.0.5' }], fetchImpl: aliveFetch })).state, 'unsafe');
    assert.equal((await assessReachability('https://a.example', { lookup: okLookup, fetchImpl: async () => ({ status: 404, headers: hdr(null) }) })).state, 'dead');
    assert.equal((await assessReachability('https://a.example', { lookup: okLookup, fetchImpl: async () => ({ status: 403, headers: hdr(null) }) })).state, 'unknown');
    assert.equal((await assessReachability('https://a.example', { lookup: okLookup, fetchImpl: async () => { throw new Error('timeout'); } })).state, 'unknown');
    assert.equal((await assessReachability('https://a.example', { lookup: okLookup, fetchImpl: async () => ({ status: 301, headers: hdr('https://b.example/x') }) })).state, 'alive');
    assert.equal((await assessReachability('https://a.example', { lookup: okLookup, fetchImpl: async () => ({ status: 302, headers: hdr('http://127.0.0.1/x') }) })).state, 'unsafe');
    assert.equal((await assessReachability('https://a.example', { lookup: okLookup, fetchImpl: async () => ({ status: 302, headers: hdr('https://bit.ly/x') }) })).state, 'unsafe');
    let fetched = 0; assert.equal((await assessReachability('https://wa.me/234', { lookup: okLookup, fetchImpl: async () => { fetched++; return { status: 200 }; } })).state, 'unknown'); assert.equal(fetched, 0);
  });
  await t('safe browsing: only runs with a key; a match is unsafe; errors are unknown (and the key is never in a thrown message)', async () => {
    assert.equal((await safeBrowsing('https://a.example', { key: '' })).state, 'unknown');
    let seen; assert.equal((await safeBrowsing('https://a.example', { key: 'K', fetchImpl: async (u, o) => { seen = { u, o }; return { ok: true, json: async () => ({ matches: [{ threatType: 'MALWARE' }] }) }; } })).state, 'unsafe');
    assert.ok(/threatMatches:find\?key=K$/.test(seen.u)); assert.equal(JSON.parse(seen.o.body).threatInfo.threatEntries[0].url, 'https://a.example');
    assert.equal((await safeBrowsing('https://a.example', { key: 'K', fetchImpl: async () => ({ ok: true, json: async () => ({}) }) })).state, 'clean');
    assert.equal((await safeBrowsing('https://a.example', { key: 'K', fetchImpl: async () => ({ ok: false }) })).state, 'unknown');
  });

  /* ---------- words ---------- */
  await t('words: weapons, drugs, adult, illegal, scam, exploitation are caught, including spaced and number-swapped spellings', () => {
    const must = { weapons: ['AK-47 for sale', 'a k 4 7 rifle', 'G.U.N', 'buy g u n', 'b0mb for sale', 'pipe bomb', 'Glock 19 pistol', 'ammunition 9mm', 'guuuun'], drugs: ['selling w33d cheap', 'cocaine', 'tramadol 225mg', 'K u s h', 'abortion pills'], adult: ['nudes pack', 'OnlyFans leaks', 'escort service', 'sex toys'], illegal: ['fake passport available', 'stolen iphones', 'bank logs', 'cloned cards'], scam: ['Double your money in 24h', 'forex signals group', 'earn $500 daily', 'investment plan 10x'], exploitation: ['kidney for sale', 'ivory carving'] };
    for (const [code, list] of Object.entries(must)) for (const s of list) assert.ok(scanText(s).some((h) => h.code === code), code + ': ' + s);
  });
  await t('words: everyday uses of a blocked word are allowed', () => {
    for (const s of ['Hot glue gun for crafts', 'Nail gun and staple gun set', 'Water gun toys for kids', 'weed killer 5L', 'Weed eater trimmer', 'nude lipstick set', 'Nude heels size 40', 'bath bomb gift set', 'Bomber jacket size L', 'Gunmetal watch', 'Begun the work', 'Samsung S23 Ultra 256gb', 'Human hair wig 24 inch', 'Crack screen repair', 'XXL ankara shirt', 'Naked oats jar', 'Ammo can storage box', 'Bullet journal notebook'])
      assert.deepEqual(scanText(s), [], s);
  });
  await t('listing rules: required fields, price limits, caps-lock, repeated characters, bad link inside the description', () => {
    assert.equal(moderateListing(good).ok, true);
    const bad = (patch, field) => { const r = moderateListing({ ...good, ...patch }); assert.equal(r.ok, false, JSON.stringify(patch)); assert.ok(r.reasons.some((x) => x.field === field), JSON.stringify(r.reasons)); };
    bad({ title: 'ab' }, 'title'); bad({ title: 'x'.repeat(81) }, 'title'); bad({ category: 'nope' }, 'category'); bad({ price: '' }, 'price'); bad({ price: '-1' }, 'price'); bad({ price: '1e12' }, 'price'); bad({ currency: 'XYZ' }, 'price');
    bad({ title: 'SUPER AMAZING DEAL BUY NOW' }, 'title'); bad({ description: 'aaaaaaaaaaaa' }, 'title'); bad({ description: 'see https://bit.ly/abc' }, 'description'); bad({ link: 'http://shop.com' }, 'link'); bad({ description: 'x'.repeat(1001) }, 'description');
    assert.equal(moderateListing({ ...good, price: '0' }).ok, true); assert.ok(CATEGORIES.length >= 10);
  });

  /* ---------- photo check ---------- */
  await t('photo check: off by default; on only with both settings; strict answer format; fail-closed states', async () => {
    assert.equal(createImageChecker({ env: { ANTHROPIC_API_KEY: 'k' } }).enabled, false);
    const mk = (text, ok = true) => createImageChecker({ env: { ANTHROPIC_API_KEY: 'k', SHOP_IMAGE_MODERATION: 'true' }, fetchImpl: async (u, o) => { mk.seen = { u, o }; return { ok, status: ok ? 200 : 500, json: async () => ({ content: [{ type: 'text', text }] }) }; }, log: { warn() {} } });
    const c = mk('{"verdict":"allow"}'); assert.equal(c.enabled, true);
    assert.deepEqual(await c.check({ bytes: Buffer.from([1]), mediaType: 'image/jpeg' }), { state: 'allow' });
    assert.equal(mk.seen.o.headers['x-api-key'], 'k'); const body = JSON.parse(mk.seen.o.body); assert.equal(body.messages[0].content[0].source.media_type, 'image/jpeg');
    assert.equal((await mk('{"verdict":"reject","reason":"nudity"}').check({ bytes: Buffer.from([1]), mediaType: 'image/png' })).state, 'reject');
    assert.equal((await mk('{"verdict":"reject","reason":"made-up"}').check({ bytes: Buffer.from([1]), mediaType: 'image/png' })).reason, 'other');
    for (const txt of ['sure, it is fine', '{"verdict":"maybe"}', '']) assert.equal((await mk(txt).check({ bytes: Buffer.from([1]), mediaType: 'image/png' })).state, 'unchecked');
    assert.equal((await mk('{"verdict":"allow"}', false).check({ bytes: Buffer.from([1]), mediaType: 'image/png' })).state, 'unchecked');
  });

  /* ---------- routes ---------- */
  await t('GET /categories and /listings: public, only active listings, filters, search, seller names, cache header', async () => {
    const m = mount(); const mk = (o) => m.call('POST', '/listings', { body: { ...good, ...o } });
    assert.equal((await mk({})).code, 201); assert.equal((await mk({ title: 'Black sneakers', category: 'fashion', link: 'https://t.me/shoes', link_type: 'telegram' })).code, 201); assert.equal((await mk({ title: 'Laptop stand', category: 'electronics', link: 'https://my-shop.com/stand', link_type: 'website' })).code, 201);
    m.store.rows[2].status = 'removed';
    const all = await m.call('GET', '/listings', { user: null }); assert.equal(all.body.listings.length, 2); assert.ok(/max-age/.test(all.headers['Cache-Control']));
    assert.equal((await m.call('GET', '/listings', { query: { category: 'fashion' }, user: null })).body.listings.length, 2);
    assert.equal((await m.call('GET', '/listings', { query: { link_type: 'telegram' }, user: null })).body.listings.map((l) => l.title).join(), 'Black sneakers');
    assert.equal((await m.call('GET', '/listings', { query: { q: 'sneak' }, user: null })).body.listings.length, 1);
    assert.equal((await m.call('GET', '/listings', { query: { category: 'bogus' }, user: null })).body.listings.length, 2);
    assert.equal(all.body.listings[0].seller.name, 'User 11'); assert.equal(all.body.listings[0].image_url, null);
    assert.ok((await m.call('GET', '/categories', { user: null })).body.categories.length >= 10);
  });
  await t('POST /listings: a good listing goes live with the cleaned values', async () => {
    const m = mount(); const r = await m.call('POST', '/listings', { body: { ...good, title: '  Ankara   dress ', price: '15000.456' } });
    assert.equal(r.code, 201); assert.equal(r.body.listing.title, 'Ankara dress'); assert.equal(r.body.listing.price, 15000.46); assert.equal(r.body.listing.link_url, 'https://wa.me/2348012345678'); assert.equal(m.store.rows[0].status, 'active'); assert.equal(m.store.rows[0].seller_id, ME);
  });
  await t('POST /listings: bad words / links are refused with a plain reason, are NOT saved, and are logged', async () => {
    const m = mount();
    const r1 = await m.call('POST', '/listings', { body: { ...good, title: 'AK-47 rifle', description: 'brand new' } }); assert.equal(r1.code, 422); assert.ok(/weapons/i.test(r1.body.error)); assert.equal(r1.body.reasons[0].field, 'title');
    const r2 = await m.call('POST', '/listings', { body: { ...good, link: 'https://bit.ly/x' } }); assert.equal(r2.code, 422); assert.equal(r2.body.reasons[0].field, 'link');
    assert.equal(m.store.rows.length, 0); assert.equal(m.store.logs.length, 2); assert.equal(m.store.logs[0].severe, true); assert.equal(m.store.logs[1].severe, false);
  });
  await t('POST /listings: a dead or private link is refused; an unreachable-but-unknown link is accepted; Safe Browsing "unsafe" is refused', async () => {
    const dead = mount({ lookup: async () => { throw Object.assign(new Error('x'), { code: 'ENOTFOUND' }); } }); assert.equal((await dead.call('POST', '/listings', { body: { ...good, link: 'https://nosuch-shop.com', link_type: 'website' } })).code, 422);
    const priv = mount({ lookup: async () => [{ address: '192.168.0.9' }] }); assert.equal((await priv.call('POST', '/listings', { body: { ...good, link: 'https://innocent-looking.com', link_type: 'website' } })).code, 422);
    const slow = mount({ fetchImpl: async () => { throw new Error('timeout'); } }); assert.equal((await slow.call('POST', '/listings', { body: { ...good, link: 'https://slow-shop.com', link_type: 'website' } })).code, 201);
    const sb = mount({ env: { GOOGLE_SAFE_BROWSING_KEY: 'K' }, fetchImpl: async (u) => (/safebrowsing/.test(u) ? { ok: true, json: async () => ({ matches: [{}] }) } : { status: 200, headers: { get: () => null } }) });
    const r = await sb.call('POST', '/listings', { body: { ...good, link: 'https://phish-shop.com', link_type: 'website' } }); assert.equal(r.code, 422); assert.ok(/dangerous/.test(r.body.error));
  });
  await t('POST /listings: duplicate in a day, 30-listing cap, and 3 severe rejections pause posting for the member', async () => {
    const m = mount({ env: { SHOP_MAX_ACTIVE: '2' } });
    assert.equal((await m.call('POST', '/listings', { body: good })).code, 201); assert.equal((await m.call('POST', '/listings', { body: good })).code, 409);
    assert.equal((await m.call('POST', '/listings', { body: { ...good, title: 'Second item' } })).code, 201); const full = await m.call('POST', '/listings', { body: { ...good, title: 'Third item' } }); assert.equal(full.code, 409); assert.ok(/2 listings/.test(full.body.error));
    const p = mount(); for (let i = 0; i < 3; i++) assert.equal((await p.call('POST', '/listings', { body: { ...good, title: 'cocaine ' + i } })).code, 422);
    const paused = await p.call('POST', '/listings', { body: good }); assert.equal(paused.code, 429); assert.equal(paused.body.code, 'paused');
    assert.equal((await p.call('POST', '/listings', { body: good, user: OTHER })).code, 201);
  });
  await t('photos: presign gives a key under the member\'s own folder; wrong type/size refused; /image redirects only for valid keys', async () => {
    const m = mount(); const ok = await m.call('POST', '/presign-image', { body: { content_type: 'image/jpeg', size_bytes: 12345 } });
    assert.equal(ok.code, 200); assert.ok(new RegExp('^shop/' + ME + '/[0-9a-f-]{36}\\.jpg$').test(ok.body.object_key)); assert.equal(ok.body.headers['Content-Type'], 'image/jpeg');
    assert.equal((await m.call('POST', '/presign-image', { body: { content_type: 'video/mp4', size_bytes: 10 } })).code, 415); assert.equal((await m.call('POST', '/presign-image', { body: { content_type: 'image/png', size_bytes: 6 * 1024 * 1024 } })).code, 413);
    assert.equal((await m.call('GET', '/image', { query: { key: ok.body.object_key }, user: null })).code, 302); assert.equal((await m.call('GET', '/image', { query: { key: 'uploads/x/y.mp4' }, user: null })).code, 400); assert.equal((await m.call('GET', '/image', { query: { key: '../../etc/passwd' }, user: null })).code, 400);
    const withImg = await m.call('POST', '/listings', { body: { ...good, image_key: ok.body.object_key } }); assert.equal(withImg.code, 201); assert.ok(/\/api\/shop\/image\?key=shop%2F/.test(withImg.body.listing.image_url));
    const stolen = await m.call('POST', '/listings', { body: { ...good, title: 'Other', image_key: ok.body.object_key }, user: OTHER }); assert.equal(stolen.code, 422); assert.equal(stolen.body.reasons[0].field, 'image');
    const k2 = `shop/${ME}/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.png`; m.calls.head[k2] = null; assert.equal((await m.call('POST', '/listings', { body: { ...good, title: 'Missing file', image_key: k2 } })).code, 422);
    const k3 = `shop/${ME}/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb.png`; m.calls.head[k3] = { size: 10, contentType: 'application/pdf' }; assert.equal((await m.call('POST', '/listings', { body: { ...good, title: 'Not image', image_key: k3 } })).code, 422);
  });
  await t('photos: with the photo check ON a rejected photo is refused, an unchecked one is held back (503), an allowed one is published', async () => {
    const key = `shop/${ME}/cccccccc-cccc-4ccc-8ccc-cccccccccccc.jpg`;
    const run = async (verdict) => { const m = mount({ imageCheck: { enabled: true, async check() { return verdict; } } }); return m.call('POST', '/listings', { body: { ...good, image_key: key } }); };
    const rej = await run({ state: 'reject', reason: 'nudity', message: 'Photos with nudity are not allowed.' }); assert.equal(rej.code, 422); assert.equal(rej.body.reasons[0].field, 'image');
    assert.equal((await run({ state: 'unchecked' })).code, 503); assert.equal((await run({ state: 'allow' })).code, 201);
    const fake = mount({ imageCheck: { enabled: true, async check() { return { state: 'allow' }; } }, storage: { async head() { return { size: 10, contentType: 'image/jpeg' }; }, async bytes() { return Buffer.from('<html>not an image'); } } });
    assert.equal((await fake.call('POST', '/listings', { body: { ...good, image_key: key } })).code, 422);
  });
  await t('reports: need a sign-in, one per member, not your own; 3 different members hide the listing', async () => {
    const m = mount(); const id = (await m.call('POST', '/listings', { body: good })).body.listing.id;
    assert.equal((await m.call('POST', '/listings/:id/report', { params: { id }, body: { reason: 'scam' } })).code, 400);
    for (const [u, expectHidden] of [[OTHER, false], [OTHER, false], [THIRD, false], [FOURTH, true]]) { const r = await m.call('POST', '/listings/:id/report', { params: { id }, body: { reason: 'scam' }, user: u }); assert.equal(r.code, 200); assert.equal(r.body.hidden, expectHidden, u); }
    assert.equal(m.store.rows[0].status, 'removed'); assert.equal(m.store.rows[0].removal_reason, 'reports'); assert.equal((await m.call('GET', '/listings', { user: null })).body.listings.length, 0);
    assert.equal((await m.call('POST', '/listings/:id/report', { params: { id }, body: {}, user: OTHER })).code, 404); assert.equal((await m.call('POST', '/listings/:id/report', { params: { id: 'nope' }, body: {}, user: OTHER })).code, 400);
  });
  await t('DELETE /listings/:id: only the owner; /mine shows own listings with removal reasons', async () => {
    const m = mount(); const id = (await m.call('POST', '/listings', { body: good })).body.listing.id;
    assert.equal((await m.call('DELETE', '/listings/:id', { params: { id }, user: OTHER })).code, 404); const mine = await m.call('GET', '/mine'); assert.equal(mine.body.listings.length, 1); assert.equal(mine.body.listings[0].status, 'active');
    assert.equal((await m.call('DELETE', '/listings/:id', { params: { id } })).code, 200); assert.equal(m.store.rows.length, 0);
  });
  await t('not ready: with no tables every route answers 503 "opening soon" (and nothing crashes)', async () => {
    const m = mount(); m.store.ready = false;
    for (const [method, path, opts] of [['GET', '/listings', { user: null }], ['GET', '/mine', {}], ['POST', '/listings', { body: good }]]) { const r = await m.call(method, path, opts); assert.equal(r.code, 503, path); assert.equal(r.body.code, 'shop_not_ready'); }
  });
  await t('re-check: removes listings whose link died, became unsafe or invalid; keeps and stamps the healthy ones', async () => {
    const store = memStore(); const mk = (link, type = 'website') => store.insert({ seller_id: ME, title: 't', description: '', category: 'other', price: 1, currency: 'NGN', link_url: link, link_type: type, image_key: null, status: 'active' });
    await mk('https://ok-shop.com'); await mk('https://dead-shop.com'); await mk('https://bit.ly/zzz'); await mk('https://wa.me/2348000000000', 'whatsapp'); await mk('https://private-shop.com');
    const lookup = async (h) => { if (h === 'dead-shop.com') throw Object.assign(new Error('x'), { code: 'ENOTFOUND' }); if (h === 'private-shop.com') return [{ address: '10.1.1.1' }]; return [{ address: '93.184.216.34' }]; };
    const r = await recheckLinks({ store, lookup, fetchImpl: aliveFetch, log: { log() {} }, env: {} });
    assert.deepEqual(r, { checked: 5, removed: 3 }); assert.deepEqual(store.rows.map((x) => x.removal_reason), [null, 'link_dead', 'link_invalid', null, 'link_unsafe']); assert.equal(store.rows[0].checked, true);
    assert.equal(store.logs.filter((l) => l.decision === 'removed').length, 3);
  });
  await t('createShop: builds the router; the timer can be off; photo check is off without settings', async () => {
    const s = createShop({ express: fakeExpress(), supabaseAdmin: null, requireUser: () => {}, rateLimit: null, env: { SHOP_RECHECK_MINUTES: '0' }, log: { log() {} } });
    assert.ok(s.router.routes.length >= 8); s.start(); s.stop(); assert.equal(s.imageCheck.enabled, false);
  });

  console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})();
