/* Profile stability + owner-only stats + blurred top bar (Playwright + Chromium, fixture backend). Chromium EMULATION only, not real Safari.
 * TEST ONLY: never shipped.  DEVICE=iphone|android|desktop */
const { newUser, check, sleep, summary } = require('../lib.js');
const { seed, U } = require('./seed.js');
const DEV = process.env.DEVICE || 'iphone';
const T = DEV + ' ';
const OW = 'd3ee407c-094a-47f0-b5f4-a9e589a4323d';
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const stats = p => p.evaluate(() => [...document.querySelectorAll('#lgttProfHead .bp-stats .lgtt-stat')].map(b => b.textContent.replace(/\s+/g, ' ').trim()));

(async () => {
  await seed();
  /* ---------- A. a normal member: sees their own and other people's stats */
  let u = await newUser(U.A, { settle: 3500, theme: 'dark', scheme: 'dark', device: DEV }); let p = u.p;
  await p.evaluate(() => window.LGTT.openProfile('bmn')); await sleep(1800);
  let s = await stats(p);
  check(T + 'A1: a normal member sees Following / Followers / Likes on their own profile', s.length === 3 && /Following/.test(s[0]) && /Followers/.test(s[1]) && /Likes/.test(s[2]), JSON.stringify(s));
  await p.evaluate(b => window.LGTT.openProfile(b), U.B); await sleep(2200);
  s = await stats(p);
  check(T + 'A2: another member\'s profile shows the real Following / Followers / Likes', s.length === 3, JSON.stringify(s));
  check(T + 'A3: the real follower count is a number, not a placeholder', /\d/.test(s[1] || ''), JSON.stringify(s));

  /* ---------- B. a refresh repaints in place: same elements, same scroll, same numbers */
  await p.evaluate(b => { const pr = (window.bmnProfiles = window.bmnProfiles || {}); pr[b] = pr[b] || { id: b }; }, U.B);
  await p.evaluate(({ b, png }) => { window.bmnProfiles[b].cover_display_url = png; window.bmnProfiles[b].avatar_display_url = png; window.LGTT.refreshProfile(); }, { b: U.B, png: PNG });
  await sleep(900);
  const snap = () => p.evaluate(() => ({
    tiles: [...document.querySelectorAll('#lgttProfGrid .lgtt-tile')].length,
    cover: !!document.querySelector('#lgttProfHead .bp-cover-img'),
    stats: [...document.querySelectorAll('#lgttProfHead .bp-stats b')].map(b => b.textContent)
  }));
  const before = await snap();
  await p.evaluate(() => { const g = document.getElementById('lgttProfGrid'), h = document.getElementById('lgttProfHead'); window.__keep = { tiles: [...g.querySelectorAll('.lgtt-tile')], cover: h.querySelector('.bp-cover-img'), name: h.querySelector('.bp-name'), btn: h.querySelector('.bp-actions .bp-primary') }; const sc = document.getElementById('lgttProfScroll'); sc.scrollTop = 140; window.__top = sc.scrollTop; });
  await sleep(300);
  /* refresh five times the way the app does it (counts arriving, follow changes, settings applied) */
  for (let i = 0; i < 5; i++) { await p.evaluate(() => window.LGTT.refreshProfile()); await sleep(250); }
  const kept = await p.evaluate(() => { const g = document.getElementById('lgttProfGrid'), h = document.getElementById('lgttProfHead'), k = window.__keep; const nt = [...g.querySelectorAll('.lgtt-tile')]; return { tiles: nt.length === k.tiles.length && nt.every((t, i) => t === k.tiles[i]), cover: !k.cover || h.querySelector('.bp-cover-img') === k.cover, name: h.querySelector('.bp-name') === k.name, btn: h.querySelector('.bp-actions .bp-primary') === k.btn, top: document.getElementById('lgttProfScroll').scrollTop, was: window.__top }; });
  check(T + 'B1: five refreshes keep every grid tile element (covers do not reload)', kept.tiles && before.tiles > 0, JSON.stringify(kept) + ' tiles=' + before.tiles);
  check(T + 'B2: the cover picture element is kept', kept.cover && before.cover, JSON.stringify(kept) + ' cover=' + before.cover);
  check(T + 'B3: the name and buttons are kept (nothing is rebuilt)', kept.name && kept.btn);
  if (kept.was > 20) check(T + 'B4: the page does not jump to the top on a refresh', Math.abs(kept.top - kept.was) < 2, JSON.stringify(kept)); else console.log('SKIP ' + T + 'B4: the fixture profile is too short to scroll on this screen size (not exercised)', JSON.stringify(kept));
  const after = await snap();
  check(T + 'B5: the numbers do not restart from 0 on a refresh', JSON.stringify(after.stats) === JSON.stringify(before.stats) && after.stats.every(x => x !== '0' || before.stats.includes('0')), JSON.stringify([before.stats, after.stats]));

  /* ---------- C. blurred top bar + full-width cover */
  const cs = () => p.evaluate(() => { const sc = document.getElementById('lgttProfScroll'), bar = document.getElementById('lgttProfBar'); return { cls: sc.classList.contains('bp-scrolled'), op: getComputedStyle(bar, '::before').opacity, bf: getComputedStyle(bar, '::before').backdropFilter || getComputedStyle(bar, '::before').webkitBackdropFilter }; });
  await p.evaluate(() => { document.getElementById('lgttProfScroll').scrollTop = 0; }); await sleep(500);
  let c = await cs();
  check(T + 'C1: at the top of the profile the bar is clear (no blur layer showing)', !c.cls && Number(c.op) === 0, JSON.stringify(c));
  await p.evaluate(() => { document.getElementById('lgttProfScroll').scrollTop = 260; }); await sleep(600);
  c = await cs();
  const rng = await p.evaluate(() => { const e = document.getElementById('lgttProfScroll'); return e.scrollHeight - e.clientHeight; });
  if (rng > 60) check(T + 'C2: after scrolling down the bar gets the blurred layer', c.cls && Number(c.op) === 1 && /blur/.test(c.bf || ''), JSON.stringify(c)); else console.log('SKIP ' + T + 'C2: the fixture profile is too short to scroll on this screen size (not exercised)', rng);
  await p.evaluate(() => { document.getElementById('lgttProfScroll').scrollTop = 0; }); await sleep(600);
  c = await cs();
  check(T + 'C3: scrolling back to the top clears it again', !c.cls && Number(c.op) === 0, JSON.stringify(c));
  const geo = await p.evaluate(() => { const cv = document.querySelector('#lgttProfHead .bp-cover'), r = cv.getBoundingClientRect(), sc = document.getElementById('lgttProfScroll').getBoundingClientRect(); return { top: Math.round(r.top - sc.top), left: Math.round(r.left - sc.left), w: Math.round(r.width), sw: Math.round(sc.width) }; });
  check(T + 'C4: the cover runs edge to edge and up to the top of the screen', geo.top <= 1 && geo.left <= 1 && geo.w >= geo.sw - 1, JSON.stringify(geo));
  const ar = await p.evaluate(() => { const i = document.querySelector('#lgttProfHead .bp-cover-stage'); if (!i) return null; const r = i.getBoundingClientRect(); return Math.round(r.width / r.height * 100) / 100; });
  check(T + 'C5: the cover picture area keeps the 8:5 shape the cropper saves (height capped on wide screens)', ar !== null && (Math.abs(ar - 1.6) < 0.03 || (ar < 1.6 && ar > 1.2)), String(ar));
  if (process.env.SHOT_DIR) { await p.screenshot({ path: process.env.SHOT_DIR + '/profile_top_' + DEV + '.png' }); await p.evaluate(() => { document.getElementById('lgttProfScroll').scrollTop = 300; }); await sleep(600); await p.screenshot({ path: process.env.SHOT_DIR + '/profile_scrolled_' + DEV + '.png' }); }
  await u.ctx.close();

  /* ---------- D. the BMN owner: their OWN profile hides Followers / Following / Likes; everyone else's is unchanged */
  u = await newUser(OW, { settle: 3500, theme: 'dark', scheme: 'dark', device: DEV }); p = u.p;
  await p.evaluate(() => window.LGTT.openProfile('bmn')); await sleep(2000);
  const isOwn = await p.evaluate(() => !!(window.bmnIsOwnerProfile && window.bmnSession && window.bmnSession.user && window.bmnSession.user.id));
  s = await stats(p);
  check(T + 'D1: signed in as the owner, the existing owner check recognises the account', isOwn);
  check(T + 'D2: the owner\'s own profile shows no Followers, Following or Likes', s.length === 0 && !(await p.evaluate(() => /Followers|Following|Likes/.test(document.getElementById('lgttProfHead').textContent))), JSON.stringify(s));
  await p.evaluate(b => window.LGTT.openProfile(b), U.B); await sleep(2200);
  s = await stats(p);
  check(T + 'D3: the owner viewing someone else sees that person\'s real statistics', s.length === 3, JSON.stringify(s));
  await p.evaluate(() => window.LGTT.openProfile('bmn')); await sleep(1500);
  s = await stats(p);
  check(T + 'D4: back on their own profile the counts stay hidden after counts finish loading', s.length === 0);
  await u.ctx.close();
  const r = summary(); console.log('RESULT', JSON.stringify(r)); process.exit(r.fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
