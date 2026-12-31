/* Back guard: an iPhone edge swipe / Android back / browser Back steps back INSIDE the app one level and never reloads or leaves it.
 * history.back() = the same popstate a real swipe makes. A window marker proves the page was never reloaded. Chromium EMULATION only: the real iOS edge-swipe animation is UNVERIFIED on device. TEST ONLY. */
const { newUser, check, sleep, summary } = require('../lib.js');
const { seedMessages, U } = require('./msg_seed.js');
const DEV = process.env.DEVICE || 'iphone', T = DEV + ' ';
const id = n => 'e0000000-0000-4000-8000-' + String(n).padStart(12, '0');
(async () => {
  await seedMessages({ long: 5, extra: { reads_books: [{ id: id(1), author_id: U.B, title: 'Moonlight Over Lagos', about: 'x', cover_url: null, tags: ['drama'], status: 'published', created_at: new Date().toISOString(), updated_at: new Date().toISOString() }], reads_chapters: [] } });
  const u = await newUser(U.A, { settle: 3800, theme: 'dark', scheme: 'dark', device: DEV === 'iphone' ? undefined : DEV }), p = u.p;
  const errs = []; p.on('pageerror', e => errs.push(String(e).slice(0, 160)));
  await p.evaluate(() => { window.__marker = 'same-document'; }); await sleep(1500);
  const back = async () => { await p.evaluate(() => history.back()); await sleep(1100); };
  const st = () => p.evaluate(() => ({ keep: window.__marker === 'same-document', comm: document.documentElement.classList.contains('bmn-community-app'), inbox: document.body.classList.contains('bmn-real-inbox-open'), chat: (() => { const e = document.getElementById('bmInput'); if (!e) return false; for (let n = e; n; n = n.parentElement) if (getComputedStyle(n).display === 'none') return false; const b = e.getBoundingClientRect(); return b.width > 4 && b.height > 4 && b.right > 0 && b.left < innerWidth; })(), view: (document.getElementById('lgttStage') || { dataset: {} }).dataset.view || '', guard: !!(history.state && history.state.bmnGuard), reads: !!(document.getElementById('rdView') && document.getElementById('rdView').classList.contains('on')), set: !!document.querySelector('#lgtt .lgtt-sheet.is-open, #lgtt .lgtt-sheet.on, #lgtt .lgtt-sheet.open') }));
  const s0 = await st();
  check(T + 'B0: the guard entry is on top once the app is up', s0.guard && s0.comm, JSON.stringify(s0));
  // Messages: chat -> list -> closed
  await p.evaluate(() => document.querySelector('#lgttDock [data-dock="inbox"]').click()); await sleep(1800);
  await p.evaluate(() => document.querySelector('#bmnMsg .bm-row[data-peer]').click()); await sleep(1800);
  const c1 = await st(); check(T + 'B1: a chat is open', c1.inbox && c1.chat, JSON.stringify(c1));
  await back(); const c2 = await st();
  check(T + 'B2: swipe back from a chat shows the chat list (no reload)', c2.keep && c2.inbox && !c2.chat, JSON.stringify(c2));
  await back(); const c3 = await st();
  check(T + 'B3: next swipe closes Messages (no reload)', c3.keep && !c3.inbox, JSON.stringify(c3));
  check(T + 'B3b: the guard is back on top after every swipe', c3.guard, JSON.stringify(c3));
  // top of the app: swiping does nothing and never reloads
  for (let i = 0; i < 3; i++) await back(); const c4 = await st();
  check(T + 'B4: extra swipes at the top of the app never reload or leave it', c4.keep && c4.comm && c4.guard, JSON.stringify(c4));
  // a tab other than Home: back returns to the feed
  await p.evaluate(() => document.querySelector('#lgttDock [data-dock="profile"]').click()); await sleep(1400);
  const t1 = await st(); await back(); const t2 = await st();
  check(T + 'B5: swipe back from the Profile tab returns to the feed (no reload)', t2.keep && (t1.view !== t2.view) && t2.view === 'feed', JSON.stringify([t1, t2]));
  // settings sheet closes first
  await p.evaluate(() => window.LGTT.openSettings()); await sleep(1100);
  const s1 = await p.evaluate(() => !!document.querySelector('#lgttSetBody'));
  await back(); const s2 = await p.evaluate(() => { const b = document.getElementById('lgttSetBody'); if (!b) return 'gone'; for (let n = b; n; n = n.parentElement) if (getComputedStyle(n).display === 'none' || getComputedStyle(n).visibility === 'hidden') return 'hidden'; const r = b.getBoundingClientRect(); return r.width > 4 && r.height > 4 && r.right > 0 && r.left < innerWidth ? 'shown' : 'offscreen'; });
  check(T + 'B6: swipe back closes the Settings sheet first (no reload)', s1 && s2 !== 'shown' && (await st()).keep, s2);
  // Reads: page -> Reads home -> closed
  for (let i = 0; i < 20 && !(await p.evaluate(() => window.BMNReads && BMNReads.known())); i++) await sleep(500);
  await p.evaluate(() => window.BMNReads && BMNReads.open()); await sleep(1300);
  const r1 = await st(); check(T + 'B7: Reads is open', r1.reads, JSON.stringify(r1));
  await p.evaluate(() => { const c = document.querySelector('#rdView .rd-card'); if (c) c.click(); }); await sleep(900);
  const crumb = await p.evaluate(() => (document.getElementById('rdTitle') || {}).textContent);
  await back(); const r2 = await st(); const crumb2 = await p.evaluate(() => (document.getElementById('rdTitle') || {}).textContent);
  check(T + 'B8: swipe back inside Reads goes up one page, Reads stays open', r2.keep && r2.reads && crumb !== crumb2, JSON.stringify([crumb, crumb2, r2]));
  await back(); const r3 = await st();
  check(T + 'B9: next swipe closes Reads (no reload)', r3.keep && !r3.reads, JSON.stringify(r3));
  check(T + 'B10: no page errors', errs.length === 0, errs.join(' | '));
  await u.ctx.close(); summary(); process.exit(0);
})();
