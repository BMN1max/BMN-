/* Shop screen (Playwright + Chromium, fixture backend). The /api/shop calls are answered by a stand-in that runs the REAL word and link rules
   (shop/moderation.js, shop/links.js). Chromium EMULATION only. Real-phone feel, the real database and real R2 upload are UNVERIFIED.
   TEST ONLY: never shipped.  DEVICE=iphone|android|desktop */
const { newUser, check, sleep, summary } = require('../lib.js');
const { seed, U } = require('./seed.js');
const { moderateListing, CATEGORIES } = require('../../shop/moderation');
const { LINK_TYPES } = require('../../shop/links');
const DEV = process.env.DEVICE || 'iphone', T = DEV + ' ';
const API = 'https://api.shop.test';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

(async () => {
  await seed(); const errs = [], calls = [];
  const u = await newUser(U.A, { settle: 3000, theme: 'dark', scheme: 'dark', device: DEV }), p = u.p; p.on('pageerror', e => errs.push(String(e).slice(0, 160)));
  const state = { ready: true, reported: 0, hideOnReport: false };
  const mk = (id, o) => Object.assign({ id, title: 'Item', description: 'desc', category: 'fashion', price: 1000, currency: 'NGN', link_url: 'https://wa.me/2348012345678', link_type: 'whatsapp', image_url: null, created_at: new Date(Date.now() - id.length * 1000).toISOString(), status: 'active', seller: { id: U.B, username: 'bee', name: 'Bee Seller' } }, o);
  const rows = [
    mk('aaaaaaaa-0000-4000-8000-000000000001', { title: 'Ankara dress', category: 'fashion', price: 15000 }),
    mk('aaaaaaaa-0000-4000-8000-000000000002', { title: 'Phone case', category: 'electronics', link_type: 'website', link_url: 'https://case-store.com/p', price: 3500 }),
    mk('aaaaaaaa-0000-4000-8000-000000000003', { title: 'Jollof party tray', category: 'food', link_type: 'telegram', link_url: 'https://t.me/jollof', price: 0 })
  ];
  let me = null;
  await p.route(API + '/api/shop/**', async route => {
    const req = route.request(), url = new URL(req.url()), path = url.pathname.replace('/api/shop', ''), m = req.method();
    calls.push(m + ' ' + path + url.search);
    const json = (status, body) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }, body: JSON.stringify(body) });
    if (m === 'OPTIONS') return json(204, {});
    if (!state.ready) return json(503, { error: 'The Shop is opening soon.', code: 'shop_not_ready' });
    if (path === '/categories') return json(200, { categories: CATEGORIES, link_types: LINK_TYPES });
    if (path === '/listings' && m === 'GET') {
      const q = (url.searchParams.get('q') || '').toLowerCase(), c = url.searchParams.get('category'), l = url.searchParams.get('link_type'), s = url.searchParams.get('seller');
      return json(200, { listings: rows.filter(r => r.status === 'active' && (!q || r.title.toLowerCase().includes(q)) && (!c || r.category === c) && (!l || r.link_type === l) && (!s || r.seller.id === s)), next: null });
    }
    if (path === '/mine') return json(200, { listings: rows.filter(r => r.seller.id === me).map(r => Object.assign({}, r)) });
    if (path === '/presign-image') return json(200, { upload_url: 'https://r2.test/put?sig=1', object_key: 'shop/' + me + '/cccccccc-cccc-4ccc-8ccc-cccccccccccc.jpg', headers: { 'Content-Type': 'image/jpeg' }, max_bytes: 5242880 });
    if (path === '/listings' && m === 'POST') {
      const b = JSON.parse(req.postData() || '{}'), r = moderateListing(b);
      if (!r.ok) return json(422, { error: r.reasons[0].message, reasons: r.reasons });
      const row = mk('bbbbbbbb-0000-4000-8000-00000000000' + (rows.length + 1), { title: r.clean.title, price: r.clean.price, category: r.clean.category, link_type: r.clean.link_type, link_url: r.clean.link, image_url: b.image_key ? 'data:image/png;base64,' + PNG.toString('base64') : null, seller: { id: me, username: 'me', name: 'Me' } });
      rows.unshift(row); return json(201, { listing: row });
    }
    if (/^\/listings\/[^/]+\/report$/.test(path)) { state.reported++; if (state.hideOnReport) rows.find(x => path.includes(x.id)).status = 'removed'; return json(200, { ok: true, hidden: state.hideOnReport }); }
    if (/^\/listings\/[^/]+$/.test(path) && m === 'DELETE') { const i = rows.findIndex(x => path.endsWith(x.id)); if (i >= 0) rows.splice(i, 1); return json(200, { ok: true }); }
    return json(404, { error: 'nope' });
  });
  await p.route('https://r2.test/**', route => route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }, body: '' }));
  await sleep(600);
  me = await p.evaluate(() => { window.BMN_API_BASE_URL = 'https://api.shop.test'; window.__opened = []; window.open = (...a) => { window.__opened.push(a[0]); return null; }; return window.bmnSession && window.bmnSession.user && window.bmnSession.user.id; });
  rows.push(mk('aaaaaaaa-0000-4000-8000-000000000004', { title: 'My old bag', seller: { id: me, username: 'me', name: 'Me' } }));
  const q = (sel) => p.evaluate(s => !!document.querySelector(s), sel);
  const titles = () => p.evaluate(() => [...document.querySelectorAll('#bmnShop .card .meta span')].map(n => n.textContent));

  /* ---------- profile buttons */
  await p.evaluate(() => window.LGTT.openProfile('bmn')); await sleep(1800);
  const own = await p.evaluate(() => { const b = document.querySelector('#lgttProfHead .bp-actions [data-act="open-shop"]'); return b && { seller: b.dataset.seller, text: b.textContent.trim() }; });
  check(T + 'H1: your own profile has a Shop button that browses everything (no seller filter)', !!own && own.seller === '' && /Shop/.test(own.text), JSON.stringify(own));
  await p.evaluate(b => window.LGTT.openProfile(b), U.B); await sleep(2200);
  const oth = await p.evaluate(() => { const b = document.querySelector('#lgttProfHead .bp-actions [data-act="open-shop"]'); return b && { seller: b.dataset.seller, name: b.dataset.name }; });
  check(T + 'H2: another member\'s profile has a Shop button for that seller', !!oth && oth.seller === U.B, JSON.stringify(oth));
  const bshape = await p.evaluate(() => { const bs = [...document.querySelectorAll('#lgttProfHead .bp-actions > .lgtt-btn')].map(b => b.getBoundingClientRect()); const sc = document.querySelector('#lgttProfHead').getBoundingClientRect(); return { n: bs.length, w: sc.width, inside: bs.every(r => r.left >= sc.left - 1 && r.right <= sc.right + 1) , overlap: bs.some((a, i) => bs.some((b, j) => i < j && a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1)) }; });
  check(T + 'H3: the profile buttons stay inside the screen and do not overlap each other', bshape.inside && !bshape.overlap, JSON.stringify(bshape));

  /* ---------- open from the profile of another seller */
  await p.evaluate(() => document.querySelector('#lgttProfHead [data-act="open-shop"]').click()); await sleep(1200);
  check(T + 'H4: the Shop opens full screen', await q('#bmnShop.on'));
  check(T + 'H5: it asks the API only for that seller\'s listings', calls.some(c => /GET \/listings\?.*seller=/.test(c) && c.includes(U.B)), JSON.stringify(calls));
  check(T + 'H6: those listings are shown as cards with prices', (await titles()).length === 3, JSON.stringify(await titles()));
  const cost = await p.evaluate(() => [...document.querySelectorAll('#bmnShop .card .meta b')].map(n => n.textContent));
  check(T + 'H7: prices are formatted and a zero price says Free', cost.some(c => /15,000/.test(c)) && cost.includes('Free'), JSON.stringify(cost));
  const box = await p.evaluate(() => { const r = document.getElementById('bmnShop').getBoundingClientRect(); return [r.left, r.top, Math.round(r.width) === innerWidth, Math.round(r.height) === innerHeight, r.width, r.height, innerWidth, innerHeight]; });
  check(T + 'H8: the Shop covers the whole screen', box[0] === 0 && box[1] === 0 && box[2] && box[3], JSON.stringify(box));
  await p.evaluate(() => document.querySelector('#bmnShop [data-back]').click()); await sleep(700);
  check(T + 'H9: Back closes the Shop', !(await q('#bmnShop')));

  /* ---------- browse all, search, filters */
  await p.evaluate(() => window.BMNShop.open({})); await sleep(1100);
  check(T + 'B1: browsing all shows every active listing', (await titles()).length === 4);
  await p.fill('#bmnShop .sh-search', 'dress'); await sleep(900);
  check(T + 'B2: search narrows the list', (await titles()).join() === 'Ankara dress', JSON.stringify(await titles()));
  await p.fill('#bmnShop .sh-search', ''); await sleep(800);
  await p.evaluate(() => document.querySelector('#bmnShop [data-cat="food"]').click()); await sleep(700);
  check(T + 'B3: a category chip filters', (await titles()).join() === 'Jollof party tray', JSON.stringify(await titles()));
  await p.evaluate(() => { document.querySelector('#bmnShop [data-cat=""]').click(); }); await sleep(500);
  await p.evaluate(() => document.querySelector('#bmnShop [data-link="website"]').click()); await sleep(700);
  check(T + 'B4: a link-type chip filters (Website)', (await titles()).join() === 'Phone case', JSON.stringify(await titles()));
  await p.evaluate(() => document.querySelector('#bmnShop [data-link="whatsapp"]').click()); await sleep(700);
  check(T + 'B5: a link-type chip filters (WhatsApp)', (await titles()).length === 2 && !(await titles()).includes('Phone case'), JSON.stringify(await titles()));
  await p.evaluate(() => document.querySelector('#bmnShop [data-link=""]').click()); await sleep(500);
  await p.fill('#bmnShop .sh-search', 'zzzz'); await sleep(900);
  check(T + 'B6: no match shows a friendly empty state', await p.evaluate(() => /Nothing found/.test(document.querySelector('#bmnShop .state').textContent)));
  await p.fill('#bmnShop .sh-search', ''); await sleep(800);

  /* ---------- detail, safe link */
  await p.evaluate(() => document.querySelector('#bmnShop .card').click()); await sleep(800);
  const det = await p.evaluate(() => { const s = document.querySelector('.bmn-shs'); return s && { t: s.textContent, open: !!s.querySelector('[data-open]'), report: !!s.querySelector('[data-report]'), del: !!s.querySelector('[data-del]') }; });
  check(T + 'D1: tapping a card opens its details with Open link and Report (no Delete on other people\'s items)', !!det && det.open && det.report && !det.del && /by Bee Seller/.test(det.t), JSON.stringify(det && det.t.slice(0, 120)));
  await p.evaluate(() => document.querySelector('.bmn-shs [data-open]').click()); await sleep(900);
  const lv = await p.evaluate(() => { const s = document.querySelector('.bmn-shs'); return s && { t: s.textContent, opened: window.__opened.length }; });
  check(T + 'D2: Open link asks first ("You are leaving BMN") and shows the real domain', !!lv && /You are leaving BMN/.test(lv.t) && /wa\.me|case-store\.com|t\.me/.test(lv.t) && lv.opened === 0, JSON.stringify(lv && lv.t.slice(0, 100)));
  await p.evaluate(() => document.querySelector('.bmn-shs [data-go]').click()); await sleep(500);
  const op = await p.evaluate(() => window.__opened);
  check(T + 'D3: only after Continue is the https link opened', op.length === 1 && /^https:\/\//.test(op[0]), JSON.stringify(op));
  await sleep(500);

  /* ---------- report */
  state.hideOnReport = true;
  await p.evaluate(() => document.querySelector('#bmnShop .card').click()); await sleep(700);
  await p.evaluate(() => document.querySelector('.bmn-shs [data-report]').click()); await sleep(900);
  await p.evaluate(() => document.querySelector('.bmn-shs [data-send]').click()); await sleep(900);
  check(T + 'R1: Report is sent to the API and a listing that gets hidden leaves the grid', state.reported === 1 && (await titles()).length === 3, JSON.stringify([state.reported, await titles()]));
  state.hideOnReport = false;

  /* ---------- sell: refused */
  await p.evaluate(() => document.querySelector('#bmnShop [data-sell]').click()); await sleep(900);
  const setf = (n, v) => p.evaluate(([n, v]) => { const e = document.querySelector('.bmn-shs [data-f="' + n + '"]'); e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); }, [n, v]);
  await setf('title', 'AK-47 rifle for sale'); await setf('price', '5000'); await setf('link', 'wa.me/2348012345678');
  const before = rows.length;
  await p.evaluate(() => document.querySelector('.bmn-shs [data-post]').click()); await sleep(1200);
  const e1 = await p.evaluate(() => document.querySelector('.bmn-shs [data-err]').textContent);
  check(T + 'S1: a gun listing is refused with a clear reason and nothing is posted', /weapons|guns/i.test(e1) && rows.length === before, JSON.stringify(e1));
  await setf('title', 'Black sneakers'); await setf('link', 'https://bit.ly/abc'); await setf('link_type', 'website');
  await p.evaluate(() => document.querySelector('.bmn-shs [data-post]').click()); await sleep(1000);
  const e2 = await p.evaluate(() => document.querySelector('.bmn-shs [data-err]').textContent);
  check(T + 'S2: a shortened link is refused with a clear reason', /short/i.test(e2) && rows.length === before, JSON.stringify(e2));
  await setf('title', ''); await p.evaluate(() => document.querySelector('.bmn-shs [data-post]').click()); await sleep(300);
  check(T + 'S3: an empty title is caught before anything is sent', /title/i.test(await p.evaluate(() => document.querySelector('.bmn-shs [data-err]').textContent)));

  /* ---------- sell: accepted with a photo */
  await setf('title', 'Black sneakers'); await setf('link', 'https://my-sneaker-shop.com/p/1'); await setf('category', 'fashion');
  await p.setInputFiles('.bmn-shs [data-file]', { name: 'a.png', mimeType: 'image/png', buffer: PNG }); await sleep(900);
  check(T + 'S4: the chosen photo is previewed', await q('.bmn-shs [data-photo] img'));
  const n0 = calls.length;
  await p.evaluate(() => document.querySelector('.bmn-shs [data-post]').click()); await sleep(2000);
  const seq = calls.slice(n0).map(c => c.split('?')[0]);
  check(T + 'S5: the photo is uploaded (presign, then PUT) before the listing is posted', seq.includes('POST /presign-image') && seq.indexOf('POST /presign-image') < seq.lastIndexOf('POST /listings'), JSON.stringify(seq));
  check(T + 'S6: the new listing appears first in the grid and the sheet closes', (await titles())[0] === 'Black sneakers' && !(await q('.bmn-shs-scrim.on')), JSON.stringify(await titles()));

  /* ---------- my listings + delete */
  await p.evaluate(() => document.querySelector('#bmnShop [data-mine]').click()); await sleep(900);
  check(T + 'M1: My listings shows your own items with a Live/Removed tag', (await titles()).includes('My old bag') && await q('#bmnShop .card .st'), JSON.stringify(await titles()));
  await p.evaluate(() => [...document.querySelectorAll('#bmnShop .card')].find(c => /My old bag/.test(c.textContent)).click()); await sleep(700);
  check(T + 'M2: your own item has Delete and no Report', await p.evaluate(() => !!document.querySelector('.bmn-shs [data-del]') && !document.querySelector('.bmn-shs [data-report]')));
  await p.evaluate(() => document.querySelector('.bmn-shs [data-del]').click()); await sleep(250);
  check(T + 'M3: Delete needs a second tap', rows.some(r => r.title === 'My old bag'));
  await p.evaluate(() => document.querySelector('.bmn-shs [data-del]').click()); await sleep(1000);
  check(T + 'M4: the second tap deletes it', !rows.some(r => r.title === 'My old bag') && !(await titles()).includes('My old bag'));
  await p.evaluate(() => document.querySelector('#bmnShop [data-back]').click()); await sleep(600);

  /* ---------- opening soon + light mode + no errors */
  state.ready = false; await p.evaluate(() => window.BMNShop.open({})); await sleep(1100);
  check(T + 'N1: with no tables the Shop says it is opening soon (no error, no demo items)', await p.evaluate(() => /opening soon/i.test(document.querySelector('#bmnShop .state').textContent) && !document.querySelector('#bmnShop .card')));
  await p.evaluate(() => document.querySelector('#bmnShop [data-back]').click()); await sleep(500); state.ready = true;

  await p.evaluate(() => { document.documentElement.setAttribute('data-bmn-theme', 'light'); window.BMNShop.open({}); }); await sleep(1100);
  const lm = await p.evaluate(() => { const c = [...document.querySelectorAll('#bmnShop .chip')].find(x => !x.classList.contains('on')), cs = getComputedStyle(c), s = getComputedStyle(document.getElementById('bmnShop')); return { chip: cs.backgroundColor, shop: s.backgroundColor, input: getComputedStyle(document.querySelector('#bmnShop .sh-search')).backgroundColor }; });
  check(T + 'L1: in light mode the chips and the search field are white and the page is light', lm.chip === 'rgb(255, 255, 255)' && /^rgb\(255, 255, 255\)/.test(lm.input) && /^rgb\((2[3-5]\d)/.test(lm.shop), JSON.stringify(lm));
  check(T + 'E1: no script errors', errs.length === 0, JSON.stringify(errs));
  await u.ctx.close(); summary(); process.exit(0);
})();
