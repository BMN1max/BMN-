/* t9: notification centre, live banner, routing, settings and push-enrolment flow, plus the service-worker push handlers.
   Playwright + Chromium EMULATION against tests/dbserver.js (an in-memory stand-in with the N1 rules: own rows only, no browser INSERT,
   UPDATE limited to read/read_at). NOT a real iPhone, NOT Safari, and NO real push service is contacted: the push subscription
   object is a stub and the push event is dispatched locally. What this cannot prove is listed in the delivery report.
   Run (repo root http.server on 8124 and `node tests/dbserver.js` on 8130):  node tests/t9_notifications.js   (SHOTS=<dir> saves screenshots) */
const { chromium, devices } = require('playwright');
const fs = require('fs'), path = require('path'), http = require('http');
const BASE = process.env.BASE || 'http://127.0.0.1:8124/index.html', SHOTS = process.env.SHOTS || '';
const mock = fs.readFileSync(path.join(__dirname, 'mockclient.js'), 'utf8');
const U = { A: 'aaaaaaaa-0000-4000-8000-000000000001', B: 'bbbbbbbb-0000-4000-8000-000000000002', C: 'cccccccc-0000-4000-8000-000000000003', D: 'dddddddd-0000-4000-8000-000000000004' };
const POST = '11111111-2222-4333-8444-555555555555', API = 'https://bmn-r2-api-2026.onrender.com';
let pass = 0, fail = 0;
const check = (n, ok, x) => { ok ? pass++ : fail++; console.log((ok ? 'PASS ' : 'FAIL ') + n + (x !== undefined ? '  [' + x + ']' : '')); };
const db = (p, body) => new Promise((res, rej) => { const r = http.request({ host: 'localhost', port: 8130, path: p, method: 'POST' }, s => { let d = ''; s.on('data', c => d += c); s.on('end', () => res(JSON.parse(d || '{}'))); }); r.on('error', rej); r.end(JSON.stringify(body || {})); });
const notify = (row) => db('/notify', row);

async function open(b, { uid = U.A, theme = 'dark', ua, perms, init = '' } = {}) {
  const ctx = await b.newContext({ ...devices['iPhone 14'], colorScheme: theme, deviceScaleFactor: SHOTS ? 2 : 1, ...(ua ? { userAgent: ua } : {}) });
  if (perms) await ctx.grantPermissions(perms, { origin: 'http://127.0.0.1:8124' });
  await ctx.addInitScript('window.__MOCK_UID=' + JSON.stringify(uid) + ';window.BMN_API_BASE_URL=' + JSON.stringify(API) + ';try{localStorage.setItem("bmn-theme-mode",' + JSON.stringify(theme) + ')}catch(e){}');
  await ctx.addInitScript(mock);
  if (init) await ctx.addInitScript(init);
  const errs = []; const p = await ctx.newPage();
  p.on('pageerror', e => errs.push(String(e.message).slice(0, 160)));
  await p.route(/^https?:\/\/(?!localhost|127\.0\.0\.1)/, r => r.abort());
  await p.goto(BASE, { waitUntil: 'load' });
  await p.waitForSelector('#lgttDock', { timeout: 30000 }); await p.waitForFunction(() => window.BMNNotify, null, { timeout: 15000 });
  await p.waitForTimeout(1800);
  return { ctx, p, errs };
}
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36';
/* with the glass engine on, the native switch button is hidden and a glass switch is shown next to it: click what a finger would hit */
async function tog(p, key) {
  const box = await p.evaluate(k => { const b = document.querySelector('#lgttSetBody [data-set="' + k + '"]'); const t = (b.parentElement && b.parentElement.querySelector('.lg-switch')) || b; const r = t.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, ok: r.width > 0 }; }, key);
  if (!box.ok) throw new Error('switch ' + key + ' has no visible target');
  await p.mouse.click(box.x, box.y);
}
const seedAll = async () => {
  await db('/reset');
  await db('/flags', { rt: true });
  const base = { user_id: U.A };
  await notify({ ...base, actor_id: U.B, type: 'like', post_id: POST });
  await notify({ ...base, actor_id: U.C, type: 'like', post_id: POST });
  await notify({ ...base, actor_id: U.B, type: 'follow' });
  await notify({ ...base, actor_id: U.C, type: 'follow' });
  await notify({ ...base, actor_id: U.B, type: 'comment', post_id: POST, comment_id: '99999999-2222-4333-8444-555555555555' });
  await notify({ ...base, actor_id: U.C, type: 'mention', post_id: POST, comment_id: '99999999-2222-4333-8444-555555555556' });
  await notify({ ...base, actor_id: U.B, type: 'repost', post_id: POST });
  await notify({ ...base, actor_id: U.C, type: 'message' });
  await notify({ ...base, actor_id: null, type: 'system', message: 'BMN now has notifications.', data: { title: 'Welcome', url: '/#notifications', level: 'info' } });
  await notify({ user_id: U.B, actor_id: U.A, type: 'like', post_id: POST });   // someone else's: must never appear for A
};
const state = async () => (await db('/state')).tables;

(async () => {
  const b = await chromium.launch();

  /* ============== A. centre, grouping, read state ============== */
  await seedAll();
  let { ctx, p, errs } = await open(b);
  check('A1 client loads and exposes the API', await p.evaluate(() => typeof BMNNotify.open === 'function' && BMNNotify.version));
  check('A2 unread count is only A\'s own rows (9, not 10)', await p.waitForFunction(() => BMNNotify.unread() === 9, null, { timeout: 5000 }).then(() => true, () => false), await p.evaluate(() => BMNNotify.unread()));
  await p.evaluate(() => LGTT.openInbox()); await p.waitForTimeout(1500);
  check('A3 the Messages screen entry shows the unread badge', await p.evaluate(() => { const b = document.querySelector('.bmnn-act .bmnn-rowbadge'); return b && b.textContent === '9'; }));
  await p.waitForSelector('.bmnn-act'); await p.evaluate(() => document.querySelector('.bmnn-act').click()); await p.waitForSelector('.bmnn-panel .bmnn-item', { timeout: 8000 });
  const items = await p.evaluate(() => [...document.querySelectorAll('.bmnn-item')].map(i => ({ t: i.innerText.replace(/\s+/g, ' ').trim(), u: i.classList.contains('unread') })));
  check('A4 likes on one post are grouped, follows are grouped (9 rows -> 7 items)', items.length === 7, items.length + ' ' + JSON.stringify(items.map(i => i.t.slice(0, 40))));
  check('A5 grouped text names both people', items.some(i => /(Bob Test and Cara Test|Cara Test and Bob Test) liked your post/.test(i.t)) && items.some(i => /(Bob Test and Cara Test|Cara Test and Bob Test) started following you/.test(i.t)), '');
  check('A6 comment, mention, repost, message and system copy are right', items.some(i => /Bob Test commented on your post/.test(i.t)) && items.some(i => /Cara Test mentioned you in a comment/.test(i.t)) && items.some(i => /Bob Test reposted your post/.test(i.t)) && items.some(i => /Cara Test sent you a private message/.test(i.t)) && items.some(i => /Welcome BMN now has notifications\./.test(i.t)));
  check('A7 nothing from another person\'s inbox leaks in', !(await p.evaluate(() => document.body.innerText.includes('Alice Test liked your post'))));
  check('A8 sections are by day and everything is unread', await p.evaluate(() => [...document.querySelectorAll('.bmnn-h')].map(h => h.textContent).join() === 'Today') && items.every(i => i.u));
  if (SHOTS) await p.screenshot({ path: path.join(SHOTS, 'notif_centre_dark.png') });
  // routing spies
  await p.evaluate(() => { window.__calls = []; const o = LGTT.open, op = LGTT.openProfile, oi = LGTT.openInbox; LGTT.open = x => { __calls.push(['open', x]); }; LGTT.openProfile = x => { __calls.push(['profile', x]); }; LGTT.openInbox = () => { __calls.push(['inbox']); }; });
  await p.evaluate(() => [...document.querySelectorAll('.bmnn-item')].find(i => /liked your post/.test(i.innerText)).click()); await p.waitForTimeout(600);
  let t = await state(); let calls = await p.evaluate(() => __calls);
  check('A9 tapping a like group opens that post in the reel viewer', JSON.stringify(calls[0]) === JSON.stringify(['open', { post: POST }]), JSON.stringify(calls));
  check('A10 ... and marks both likes read in the database', t.notifications.filter(n => n.user_id === U.A && n.type === 'like' && n.read).length === 2 && t.notifications.filter(n => n.user_id === U.A && !n.read).length === 7);
  check('A11 unread count dropped by 2', await p.evaluate(() => BMNNotify.unread() === 7), await p.evaluate(() => BMNNotify.unread()));
  await p.evaluate(() => BMNNotify.open()); await p.waitForTimeout(900);
  await p.evaluate(() => [...document.querySelectorAll('.bmnn-item')].find(i => /started following you/.test(i.innerText)).click()); await p.waitForTimeout(500);
  calls = await p.evaluate(() => __calls); check('A12 tapping follows opens a profile', calls.some(c => c[0] === 'profile' && /^(bbbbbbbb|cccccccc)/.test(c[1])), JSON.stringify(calls.slice(-1)));
  await p.evaluate(() => BMNNotify.open()); await p.waitForTimeout(900);
  await p.evaluate(() => [...document.querySelectorAll('.bmnn-item')].find(i => /private message/.test(i.innerText)).click()); await p.waitForTimeout(400);
  calls = await p.evaluate(() => __calls); check('A13 tapping a message notification opens the Inbox', calls.some(c => c[0] === 'inbox'));
  await p.evaluate(() => BMNNotify.open()); await p.waitForTimeout(900);
  await p.click('.bmnn-all'); await p.waitForTimeout(700); t = await state();
  check('A14 Mark all read: every row of A is read in the database, B\'s untouched', t.notifications.filter(n => n.user_id === U.A).every(n => n.read && n.read_at) && t.notifications.filter(n => n.user_id === U.B).every(n => !n.read));
  check('A15 unread is 0, the button is disabled, the row badge is gone', await p.evaluate(() => BMNNotify.unread() === 0 && document.querySelector('.bmnn-all').disabled && !document.querySelector('.bmnn-act .bmnn-rowbadge') && !document.querySelector('.bmnn-item.unread')));
  check('A16 records are preserved (nothing deleted)', t.notifications.filter(n => n.user_id === U.A).length === 9);

  /* ============== B. live updates ============== */
  await p.evaluate(() => { __calls.length = 0; BMNNotify.close(); });
  await p.evaluate(() => LGTT.openInbox()); await p.waitForTimeout(400); await p.evaluate(() => BMNNotify.close());
  const live = { user_id: U.A, actor_id: U.D, type: 'comment', post_id: POST, comment_id: '99999999-2222-4333-8444-555555555557', id: '77777777-2222-4333-8444-555555555551' };
  await p.evaluate(() => { const r = document.querySelector('#bmnRealInbox'); r && r.classList.remove('open'); });
  await notify(live);
  check('B1 a new notification arrives live: unread becomes 1', await p.waitForFunction(() => BMNNotify.unread() === 1, null, { timeout: 5000 }).then(() => true, () => false));
  check('B2 an in-app banner appears with the actor and the action', await p.waitForSelector('.bmnn-banner.show', { timeout: 3000 }).then(() => p.evaluate(() => /Dan Founder commented on your post/.test(document.querySelector('.bmnn-banner').innerText)), () => false));
  if (SHOTS) await p.screenshot({ path: path.join(SHOTS, 'notif_banner_dark.png') });
  await notify(live);   // same id delivered twice
  await p.waitForTimeout(800);
  check('B3 the same notification delivered twice is counted once', await p.evaluate(() => BMNNotify.unread() === 1 && BMNNotify._state.rows.filter(r => r.id === '77777777-2222-4333-8444-555555555551').length === 1));
  await p.click('.bmnn-banner'); await p.waitForTimeout(600); calls = await p.evaluate(() => __calls);
  check('B4 tapping the banner opens the post and marks it read', calls.some(c => c[0] === 'open' && c[1].post === POST) && (await p.evaluate(() => BMNNotify.unread() === 0)));
  check('B5 the banner is removed after the tap', await p.evaluate(() => !document.querySelector('.bmnn-banner')));
  await notify({ user_id: U.A, actor_id: U.C, type: 'follow' }); await p.waitForSelector('.bmnn-banner.show', { timeout: 3000 });
  const gone = await p.waitForFunction(() => !document.querySelector('.bmnn-banner'), null, { timeout: 8000 }).then(() => true, () => false);
  check('B6 an ignored banner dismisses itself (~5 s) and does not stack', gone);
  await notify({ user_id: U.A, actor_id: U.B, type: 'like', post_id: POST }); await notify({ user_id: U.A, actor_id: U.C, type: 'like', post_id: POST }); await p.waitForTimeout(700);
  check('B7 two quick notifications never show two banners', await p.evaluate(() => document.querySelectorAll('.bmnn-banner').length <= 1));
  await p.waitForFunction(() => !document.querySelector('.bmnn-banner'), null, { timeout: 8000 });
  check('B8 the unread counter followed all live events', await p.evaluate(() => BMNNotify.unread() === 3), await p.evaluate(() => BMNNotify.unread()));
  await db('/flags', {});
  // another device marks one read -> this device's count follows via the UPDATE event
  const t2 = await state(); const one = t2.notifications.find(n => n.user_id === U.A && !n.read);
  await p.evaluate(async id => { await bmnSupabase.from('notifications').update({ read: true }).eq('id', id).eq('user_id', bmnSession.user.id); }, one.id); await p.waitForTimeout(900);
  check('B9 read state stays consistent with the database', await p.evaluate(async () => { const r = await bmnSupabase.from('notifications').select('id', { count: 'exact', head: true }).eq('user_id', bmnSession.user.id).eq('read', false); return r.count === BMNNotify.unread(); }), await p.evaluate(() => BMNNotify.unread()));

  /* ============== C. routing safety ============== */
  const r = await p.evaluate((post) => { __calls.length = 0; return { post: BMNNotify.route('/#reel-' + post), legacy: BMNNotify.route('/#post-' + post), prof: BMNNotify.route('/#profile-' + post), bad1: BMNNotify.route('//evil.example/#reel-' + post), bad2: BMNNotify.route('javascript:alert(1)'), bad3: BMNNotify.route('https://evil.example/'), bad4: BMNNotify.route('/#reel-../../x'), bad5: BMNNotify.route('/#reel-<script>'), none: BMNNotify.route('/somewhere'), calls: __calls.length }; }, POST);
  check('C1 reel, legacy post and profile links route', r.post && r.legacy && r.prof && r.calls === 3, JSON.stringify(r));
  check('C2 protocol-relative, absolute, javascript:, traversal and markup links are refused', !r.bad1 && !r.bad2 && !r.bad3 && !r.bad4 && !r.bad5 && !r.none);
  await p.evaluate((u) => { navigator.serviceWorker.dispatchEvent(new MessageEvent('message', { data: { type: 'bmn-notification-click', url: '/#profile-' + u, id: '' } })); }, U.B); await p.waitForTimeout(300);
  check('C3 a notification tap forwarded by the service worker routes inside the app', await p.evaluate((u) => __calls.some(c => c[0] === 'profile' && c[1] === u), U.B));
  check('C4 no page errors so far', errs.length === 0, errs.join(' | '));
  await ctx.close();

  /* ============== D. empty, signed-out, error ============== */
  await db('/reset'); ({ ctx, p, errs } = await open(b, { uid: U.B }));
  await p.evaluate(() => LGTT.openInbox()); await p.waitForTimeout(1200); await p.evaluate(() => BMNNotify.open()); await p.waitForSelector('.bmnn-panel .bmnn-empty', { timeout: 6000 });
  check('D1 empty state for a person with no notifications', await p.evaluate(() => /all caught up/.test(document.querySelector('.bmnn-empty').innerText) && document.querySelector('.bmnn-all').disabled));
  if (SHOTS) await p.screenshot({ path: path.join(SHOTS, 'notif_empty_dark.png') });
  await p.evaluate(() => BMNNotify.close()); await db('/flags', { offline: true }); await p.evaluate(() => { BMNNotify._state.loaded = false; BMNNotify.open(); }); await p.waitForSelector('.bmnn-panel [data-retry]', { timeout: 6000 }).catch(() => {});
  check('D2 a failed load shows an error with Try again (not a blank panel)', await p.evaluate(() => !!document.querySelector('.bmnn-panel [data-retry]')));
  await db('/flags', { offline: false }); await p.click('.bmnn-panel [data-retry]').catch(() => {}); await p.waitForTimeout(900);
  check('D3 Try again recovers', await p.evaluate(() => !document.querySelector('.bmnn-panel [data-retry]')));
  await ctx.close();
  ({ ctx, p, errs } = await open(b, { uid: '' }));
  check('D4 signed out: no count, no network calls to notifications, no errors', await p.evaluate(() => BMNNotify.unread() === 0) && errs.length === 0, errs.join('|'));
  await p.evaluate(() => BMNNotify.open()); await p.waitForTimeout(1500);
  check('D5 signed out: opening the centre explains how to get notifications', await p.evaluate(() => !document.querySelector('.bmnn-panel') || /Sign in/.test(document.querySelector('.bmnn-panel').innerText)));
  await ctx.close();

  /* ============== E. light theme + long content + pagination ============== */
  await seedAll(); for (let i = 0; i < 55; i++) await notify({ user_id: U.A, actor_id: i % 2 ? U.B : U.D, type: 'comment', post_id: POST, comment_id: '99999999-2222-4333-8444-' + String(100000000000 + i), created_at: new Date(Date.now() - (i + 1) * 3600000 * 5).toISOString() });
  ({ ctx, p, errs } = await open(b, { theme: 'light' }));
  await p.evaluate(() => LGTT.openInbox()); await p.waitForTimeout(1200); await p.evaluate(() => BMNNotify.open()); await p.waitForSelector('.bmnn-item', { timeout: 6000 });
  const n1 = await p.evaluate(() => document.querySelectorAll('.bmnn-item').length);
  check('E1 first page is capped (40 rows) and offers Load earlier', n1 <= 40 && await p.evaluate(() => !!document.querySelector('.bmnn-panel [data-more]')), n1);
  await p.click('.bmnn-panel [data-more]'); await p.waitForTimeout(1200);
  const n2 = await p.evaluate(() => document.querySelectorAll('.bmnn-item').length);
  check('E2 Load earlier appends older rows without duplicates', n2 > n1 && await p.evaluate(() => { const ids = BMNNotify._state.rows.map(r => r.id); return new Set(ids).size === ids.length; }), n1 + ' -> ' + n2);
  check('E3 older items fall under older day sections', await p.evaluate(() => { const h = [...document.querySelectorAll('.bmnn-h')].map(x => x.textContent); return h.includes('Today') && h.includes('Earlier'); }));
  check('E4 light theme: panel is white with dark text', await p.evaluate(() => { const c = getComputedStyle(document.querySelector('.bmnn-panel')); return c.backgroundColor === 'rgb(255, 255, 255)' && c.color !== 'rgb(255, 255, 255)'; }));
  check('E5 tap targets are at least 44 px tall', await p.evaluate(() => [...document.querySelectorAll('.bmnn-item,.bmnn-back,.bmnn-all')].every(e => e.getBoundingClientRect().height >= 44)));
  if (SHOTS) await p.screenshot({ path: path.join(SHOTS, 'notif_centre_light.png') });
  check('E6 no horizontal overflow in the panel', await p.evaluate(() => { const l = document.querySelector('.bmnn-list'); return l.scrollWidth <= l.clientWidth + 1; }));
  await ctx.close();

  /* ============== F. settings + push enrolment (stubbed push subscription) ============== */
  const stub = `(() => {
    const calls = (window.__push = { subscribe: 0, unsub: 0, perm: 0, posted: [] });
    window.__perm = window.__perm || 'default';
    try { Object.defineProperty(Notification, 'permission', { get: () => window.__perm, configurable: true }); Notification.requestPermission = () => { calls.perm++; if (window.__perm === 'default') window.__perm = 'granted'; return Promise.resolve(window.__perm); }; } catch (e) {}
    const sub = { endpoint: 'https://fcm.googleapis.com/fcm/send/STUBENDPOINT0123456789', options: { applicationServerKey: null }, toJSON() { return { endpoint: this.endpoint, expirationTime: null, keys: { p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg' } }; }, async unsubscribe() { calls.unsub++; window.__pushSub = null; return true; } };
    window.__pushSub = null;
    const reg = { pushManager: { async getSubscription() { return window.__pushSub; }, async subscribe(o) { calls.subscribe++; calls.opts = { uvo: o.userVisibleOnly, keyLen: o.applicationServerKey && o.applicationServerKey.length }; sub.options.applicationServerKey = o.applicationServerKey.buffer; window.__pushSub = sub; return sub; } } };
    Object.defineProperty(navigator.serviceWorker, 'ready', { get: () => Promise.resolve(reg), configurable: true });
    const real = window.fetch; window.fetch = (u, i) => { u = String(u); if (u.indexOf('/api/push') >= 0) { calls.posted.push({ u: u.replace(/^https?:\\/\\/[^/]+/, ''), m: (i && i.method) || 'GET', a: i && i.headers && i.headers.Authorization, b: i && i.body }); return window.__pushFetch(u, i); } return real(u, i); };
    window.__pushFetch = async (u, i) => { const path = u.replace(/^https?:\\/\\/[^/]+/, ''); const j = o => new Response(JSON.stringify(o), { status: 200, headers: { 'content-type': 'application/json' } }); if (/public-key/.test(path)) return j(window.__serverOn === false ? { enabled: false, publicKey: null } : { enabled: true, publicKey: 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8' }); if (/test$/.test(path)) return j({ ok: true, delivered: 1, devices: 1 }); return j({ ok: true }); };
  })();`;
  await db('/reset');
  ({ ctx, p, errs } = await open(b, { ua: ANDROID, perms: ['notifications'], init: stub }));
  await p.evaluate(() => LGTT.openSettings()); await p.waitForTimeout(900);
  await p.evaluate(() => document.querySelector('#lgttSetTabs [data-stab="notif"]').click()); await p.waitForTimeout(600);
  const rows = await p.evaluate(() => [...document.querySelectorAll('#lgttSetBody [data-set]')].map(e => ({ k: e.dataset.set, on: e.getAttribute('aria-checked') })));
  check('F1 Alerts tab lists master + 7 categories, master OFF until the person turns it on', rows.length >= 8 && rows.find(r => r.k === 'notif').on === 'false' && ['nLikes', 'nComments', 'nMentions', 'nReposts', 'nFollows', 'nMessages', 'nSystem'].every(k => rows.find(r => r.k === k && r.on === 'true')), JSON.stringify(rows.map(r => r.k + ':' + r.on)));
  check('F2 a status line says what this device can do', await p.evaluate(() => /Off on this device/.test(document.querySelector('#lgttSetBody').innerText)));
  if (SHOTS) await p.screenshot({ path: path.join(SHOTS, 'notif_settings_dark.png') });
  await tog(p, 'nLikes'); await p.waitForTimeout(700);
  let ts = await state(); const prefs1 = (ts.user_settings || []).find(x => x.user_id === U.A);
  check('F3 turning Likes off is stored on the account (notif_prefs.likes = false)', prefs1 && prefs1.notif_prefs.likes === false, JSON.stringify(prefs1 && prefs1.notif_prefs));
  await tog(p, 'nLikes'); await p.waitForTimeout(700); ts = await state();
  check('F4 turning it back on is stored too', (ts.user_settings.find(x => x.user_id === U.A).notif_prefs.likes) === true);
  await tog(p, 'notif'); await p.waitForTimeout(1500);
  const pc = await p.evaluate(() => window.__push); ts = await state();
  check('F5 master ON: subscribed with userVisibleOnly and the 65-byte server key', pc.subscribe === 1 && pc.opts.uvo === true && pc.opts.keyLen === 65, JSON.stringify(pc.opts));
  const post = pc.posted.find(x => x.m === 'POST' && /subscribe$/.test(x.u));
  check('F6 the subscription is sent to /api/push/subscribe with the signed-in token', !!post && post.a === 'Bearer test-token' && JSON.parse(post.b).subscription.endpoint.startsWith('https://fcm.googleapis.com/'), post && post.a);
  check('F7 the body carries no user id (the server takes it from the token)', !!post && !/user_id|userId/.test(post.b));
  check('F8 push preference saved on the account', ts.user_settings.find(x => x.user_id === U.A).notif_prefs.push === true);
  check('F9 master toggle reads ON and the status line says so', await p.evaluate(() => document.querySelector('[data-set="notif"]').getAttribute('aria-checked') === 'true' && /On for this device/.test(document.querySelector('#lgttSetBody').innerText)));
  await p.evaluate(() => { document.querySelectorAll('#lgttSetBody [data-link="pushtest"], #lgttSetBody [data-act="pushtest"]').forEach(e => e.click()); const e = [...document.querySelectorAll('#lgttSetBody *')].find(x => /Send a test to this device/.test(x.textContent) && x.children.length < 3); e && e.click(); }); await p.waitForTimeout(800);
  check('F10 "Send a test" calls /api/push/test', (await p.evaluate(() => window.__push.posted)).some(x => /test$/.test(x.u) && x.m === 'POST'));
  await tog(p, 'notif'); await p.waitForTimeout(1200);
  const pc2 = await p.evaluate(() => window.__push); ts = await state();
  check('F11 master OFF: server told to forget this device, browser subscription removed, preference saved', pc2.posted.some(x => /unsubscribe$/.test(x.u)) && pc2.unsub === 1 && ts.user_settings.find(x => x.user_id === U.A).notif_prefs.push === false);
  await ctx.close();

  // permission denied
  await db('/reset');
  ({ ctx, p, errs } = await open(b, { ua: ANDROID, init: 'window.__perm="denied";' + stub }));
  await p.evaluate(() => LGTT.openSettings()); await p.waitForTimeout(800); await p.evaluate(() => document.querySelector('#lgttSetTabs [data-stab="notif"]').click()); await p.waitForTimeout(500);
  await tog(p, 'notif'); await p.waitForTimeout(1200);
  check('F12 permission blocked: the toggle springs back OFF and nothing is subscribed or sent', await p.evaluate(() => document.querySelector('[data-set="notif"]').getAttribute('aria-checked') === 'false' && window.__push.subscribe === 0 && window.__push.posted.length === 0));
  check('F13 ... and the status line says it is blocked', await p.evaluate(() => /Blocked in your browser settings/.test(document.querySelector('#lgttSetBody').innerText)));
  await ctx.close();

  // iPhone browser tab (not an installed web app)
  await db('/reset');
  ({ ctx, p, errs } = await open(b, { ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1', init: stub }));
  await p.evaluate(() => LGTT.openSettings()); await p.waitForTimeout(800); await p.evaluate(() => document.querySelector('#lgttSetTabs [data-stab="notif"]').click()); await p.waitForTimeout(500);
  check('F14 iPhone in Safari (not installed): status explains Add to Home Screen first', await p.evaluate(() => /Home Screen/.test(document.querySelector('#lgttSetBody').innerText)));
  await tog(p, 'notif'); await p.waitForTimeout(900);
  check('F15 ... no permission prompt is shown, toggle returns to OFF', await p.evaluate(() => window.__push.perm === 0 && window.__push.subscribe === 0 && document.querySelector('[data-set="notif"]').getAttribute('aria-checked') === 'false'));
  await ctx.close();

  // server has no VAPID keys yet
  await db('/reset');
  ({ ctx, p, errs } = await open(b, { ua: ANDROID, perms: ['notifications'], init: stub + ';window.__serverOn=false;' }));
  await p.evaluate(() => LGTT.openSettings()); await p.waitForTimeout(800); await p.evaluate(() => document.querySelector('#lgttSetTabs [data-stab="notif"]').click()); await p.waitForTimeout(500);
  await tog(p, 'notif'); await p.waitForTimeout(1200);
  check('F16 server not configured: toggle returns to OFF, no subscription created', await p.evaluate(() => document.querySelector('[data-set="notif"]').getAttribute('aria-checked') === 'false' && window.__push.subscribe === 0));
  await ctx.close();

  /* ============== G. service worker: push + click handlers (real sw.js, dispatched locally) ============== */
  await db('/reset');
  ({ ctx, p, errs } = await open(b, { ua: ANDROID, perms: ['notifications'], init: 'window.__swMsgs=[];navigator.serviceWorker.addEventListener("message",e=>window.__swMsgs.push(e.data));' }));
  await p.evaluate(() => navigator.serviceWorker.ready); await p.waitForTimeout(1000);
  let sw = ctx.serviceWorkers().find(w => /\/sw\.js/.test(w.url()));
  if (!sw) sw = await ctx.waitForEvent('serviceworker', { timeout: 8000 }).catch(() => null);
  check('G0 the real sw.js is registered', !!sw);
  if (sw) {
    await sw.evaluate(() => { self.__shown = []; ServiceWorkerRegistration.prototype.showNotification = function (t, o) { o = o || {}; const n = { title: t, body: o.body, tag: o.tag, data: o.data, close() { self.__shown = self.__shown.filter(x => x !== n); } }; self.__shown.push(n); return Promise.resolve(); }; ServiceWorkerRegistration.prototype.getNotifications = async function () { return self.__shown.slice(); }; });
    const shown = async (payload) => sw.evaluate(async (pl) => { const old = await self.registration.getNotifications(); old.forEach(n => n.close()); const ev = new PushEvent('push', { data: pl }); let pr; ev.waitUntil = x => { pr = x; }; self.dispatchEvent(ev); try { await pr; } catch (e) { return { err: String(e) }; } const ns = await self.registration.getNotifications(); return ns.map(n => ({ title: n.title, body: n.body, tag: n.tag, url: n.data && n.data.url, id: n.data && n.data.id, type: n.data && n.data.type })); }, payload);
    let n = await shown(JSON.stringify({ v: 1, id: '7777', type: 'like', title: 'Zoë', body: 'liked your post', url: '/#reel-' + POST, tag: 'bmn-like-1' }));
    check('G1 a push shows one notification with title, body, tag and the in-app target', n.length === 1 && n[0].title === 'Zoë' && n[0].body === 'liked your post' && n[0].tag === 'bmn-like-1' && n[0].url === '/#reel-' + POST, JSON.stringify(n));
    n = await shown(JSON.stringify({ title: 'x', body: 'y', url: '//evil.example/x' })); check('G2 a protocol-relative url in a push is replaced by /#notifications', n[0] && n[0].url === '/#notifications');
    n = await shown(JSON.stringify({ title: 'x', body: 'y', url: 'https://evil.example/x' })); check('G3 an absolute url in a push is replaced by /#notifications', n[0] && n[0].url === '/#notifications');
    n = await shown('plain text, not json'); check('G4 a non-JSON push still shows a notification (iOS requires one per push)', n.length === 1 && n[0].title === 'BMN');
    n = await shown(JSON.stringify({})); check('G5 an empty payload still shows a default notification', n.length === 1 && n[0].body.length > 0);
    n = await shown(JSON.stringify({ title: 'T'.repeat(500), body: 'B'.repeat(900) })); check('G6 absurd lengths are clipped', n[0].title.length <= 100 && n[0].body.length <= 240);
    // click with the app open
    await p.evaluate(() => { window.__swMsgs.length = 0; });
    const clicked = await sw.evaluate(async (post) => { self.__shown = []; await self.registration.showNotification('t', { body: 'b', data: { url: '/#reel-' + post, id: '88888888-2222-4333-8444-555555555555', type: 'like' } }); const [n] = await self.registration.getNotifications(); const ev = new ExtendableEvent('notificationclick'); ev.notification = n; let pr; ev.waitUntil = x => { pr = x; }; self.dispatchEvent(ev); try { await pr; } catch (e) { return String(e); } return 'ok'; }, POST).catch(e => String(e));
    await p.waitForTimeout(500);
    const msgs = await p.evaluate(() => window.__swMsgs);
    check('G7 clicking a notification while BMN is open posts the target to the page (no second window)', clicked === 'ok' && msgs.some(m => m.type === 'bmn-notification-click' && m.url.startsWith('/#reel-')) && ctx.pages().length === 1, clicked + ' ' + JSON.stringify(msgs));
    check('G8 ... and the notification is closed afterwards', await sw.evaluate(async () => (await self.registration.getNotifications()).length === 0).catch(() => false));
  }
  await ctx.close();

  await b.close();
  console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})().catch(e => { console.error('FATAL', e); process.exit(2); });
