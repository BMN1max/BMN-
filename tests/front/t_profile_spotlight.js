/* Profile counts + pictures for everyone, and Spotlight events on the page the search icon opens (Playwright + Chromium, fixture backend).
 * Chromium EMULATION only. TEST ONLY: never shipped, never sent to Supabase.  DEVICE=iphone|android|desktop */
const { newUser, check, sleep, summary } = require('../lib.js');
const { seed, U, P, API } = require('./seed.js');
const DEV = process.env.DEVICE || 'iphone';
const T = DEV + ' ';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const ev = (i, o) => Object.assign({ id: 'e0000000-0000-4000-8000-00000000000' + i, kind: 'holiday', title: 'Test event ' + i, subtitle: 'Sub ' + i, accent: 'gold', emoji: '🎉', status: 'published', show_in_search: true, show_on_profiles: false, priority: 10 - i, created_at: new Date().toISOString() }, o);

(async () => {
  await seed({ extra: {
    follows: [{ follower_id: U.C, following_id: U.B }, { follower_id: U.B, following_id: U.D }],   // plus the fixture's own Alice -> Bob
    bmn_spotlights: [
      ev(1, { image_url: 'https://img.test/a.png' }),                 // good https picture
      ev(2, { image_url: 'http://localhost:8130/img/x.png' }),        // not https -> must never be drawn
      ev(3, { image_url: 'https://img.test/missing.png' }),           // https but fails to load -> card falls back cleanly
      ev(4, { emoji: '🎬' })                                          // no picture at all
    ] } });
  const u = await newUser(U.A, { settle: 3500, theme: 'dark', scheme: 'dark', device: DEV }); const p = u.p;
  await p.route('https://img.test/a.png', r => r.fulfill({ contentType: 'image/png', body: PNG }));
  await p.route('https://img.test/missing.png', r => r.fulfill({ status: 404, body: '' }));
  await sleep(500);

  // ---------- A. Spotlight events on the page the search icon opens
  await p.evaluate(() => document.querySelector('#lgttTop [data-act="goto-discover"]').click()); await sleep(1800);
  const cards = () => p.evaluate(() => [...document.querySelectorAll('#bspEvents .bmn-sp')].map(c => ({ t: (c.querySelector('.bmn-sp-t') || {}).textContent, img: !!c.querySelector('img.bmn-sp-img'), has: c.classList.contains('has-img'), w: c.getBoundingClientRect().width })));
  let c = await cards();
  check(T + 'A1: opening search shows the Spotlight events on that page', c.length === 4 && c[0].t === 'Test event 1', JSON.stringify(c.map(x => x.t)));
  check(T + 'A2: an https picture is drawn and loads', await p.evaluate(() => { const i = document.querySelector('#bspEvents .bmn-sp-img'); return !!i && i.complete && i.naturalWidth > 0; }));
  check(T + 'A3: a non-https picture is never drawn', c[1] && !c[1].img && !c[1].has, JSON.stringify(c[1]));
  check(T + 'A4: a picture that fails to load falls back to the plain card (title still there, no broken image)', c[2] && !c[2].img && !c[2].has && c[2].t === 'Test event 3', JSON.stringify(c[2]));
  check(T + 'A5: the plain card (no picture) is unchanged', c[3] && !c[3].img && /Test event 4/.test(c[3].t));
  check(T + 'A6: the card keeps its title + subtitle next to the picture', await p.evaluate(() => { const k = document.querySelector('#bspEvents .bmn-sp.has-img'); return !!k && /Test event 1/.test(k.innerText) && /Sub 1/.test(k.innerText); }));
  check(T + 'A7: events sit above the trends and fit the screen width', await p.evaluate(() => { const e = document.getElementById('bspEvents'), b = document.getElementById('bspBody'), s = document.getElementById('bspScroll'); return e.getBoundingClientRect().bottom <= b.getBoundingClientRect().top + 1 && s.scrollWidth <= s.clientWidth + 1; }));
  await p.fill('#bspSearch', 'clip two'); await sleep(500);
  check(T + 'A8: while searching, the events step aside', await p.evaluate(() => document.getElementById('bspEvents').hidden === true && document.getElementById('bspEvents').getBoundingClientRect().height === 0));
  await p.fill('#bspSearch', ''); await sleep(500);
  check(T + 'A9: clearing the search brings them back', await p.evaluate(() => document.getElementById('bspEvents').hidden === false && document.querySelectorAll('#bspEvents .bmn-sp').length === 4));
  if (process.env.SHOT_DIR) await p.screenshot({ path: process.env.SHOT_DIR + '/spotlight_events_' + DEV + '.png' });
  await p.evaluate(() => document.querySelector('[data-spot="back"]').click()); await sleep(600);
  await p.evaluate(() => document.querySelector('#lgttTop [data-act="goto-discover"]').click()); await sleep(900);
  check(T + 'A10: reopening does not duplicate the cards', await p.evaluate(() => document.querySelectorAll('#bspEvents .bmn-sp').length) === 4);
  await p.evaluate(() => document.querySelector('[data-spot="back"]').click()); await sleep(500);

  // ---------- B. Another person's profile: real counts, picture and cover
  await p.evaluate(() => { const pr = window.bmnProfiles || {}; Object.values(pr).forEach(x => { delete x.cover_display_url; delete x.avatar_display_url; }); });   // the state the feed loader used to leave behind
  await p.evaluate(b => window.LGTT.openProfile(b), U.B); await sleep(2800);
  const stats = () => p.evaluate(() => [...document.querySelectorAll('#lgttProfHead .bp-stats .lgtt-stat')].map(b => ({ l: b.querySelector('span').textContent, n: b.querySelector('b').dataset.to })));
  let st = await stats();
  const get = l => (st.find(x => x.l === l) || {}).n;
  check(T + 'B1: following count shown (Bob follows 1 person)', get('Following') === '1', JSON.stringify(st));
  check(T + 'B2: followers count shown (Alice and Cara follow Bob = 2)', get('Followers') === '2', JSON.stringify(st));
  check(T + 'B3: likes count shown (Bob\'s posts have 3 likes)', get('Likes') === '3', JSON.stringify(st));
  check(T + 'B4: the cover loads for someone else even when the feed loader left it unsigned', await p.evaluate(() => { const i = document.querySelector('#lgttProfHead .bp-cover-img'); return !!i && /\/img\//.test(i.src); }));
  check(T + 'B5: their profile picture loads too', await p.evaluate(() => { const i = document.querySelector('#lgttProfHead .bp-avatar img'); return !!i && /\/img\//.test(i.src); }));
  // follow / unfollow adjusts the number straight away
  const fb = () => p.evaluate(() => document.querySelector('#lgttProfHead [data-act="follow"]').click());
  await fb(); await sleep(700); st = await stats();
  const f1 = get('Followers');
  await fb(); await sleep(700); st = await stats();
  const f2 = get('Followers');
  check(T + 'B6: following/unfollowing changes Followers by exactly one', Math.abs(Number(f1) - Number(f2)) === 1 && [f1, f2].every(x => ['2', '3'].includes(x)), f1 + ' / ' + f2);

  // ---------- C. Someone with no posts / no followers shows zeros, not dashes; own profile has counts too
  await p.evaluate(b => window.LGTT.openProfile(b), U.C); await sleep(2200); st = await stats();
  check(T + 'C1: Cara (2 posts with 2+3 likes, follows Bob, no followers) shows exact numbers, no dashes', get('Following') === '1' && get('Followers') === '0' && get('Likes') === '5', JSON.stringify(st));
  await p.evaluate(() => window.LGTT.openProfile('bmn')); await sleep(2200); st = await stats();
  const mine = await p.evaluate(() => { const b = document.querySelector('#lgttProfHead .bp-stats'); return !!b; });
  check(T + 'C2: your own profile shows counts as well', mine && ['Following', 'Followers', 'Likes'].every(l => /^\d+$/.test(get(l) || '')), JSON.stringify(st));
  check(T + 'D1: no page errors', u.errs.length === 0, JSON.stringify(u.errs.slice(0, 3)));
  console.log(JSON.stringify(summary())); process.exit(0);
})().catch(e => { console.error('CRASH', e); process.exit(1); });
