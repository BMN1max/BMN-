// Phase 2 (Spotlight) + edge-to-edge checks (Playwright + Chromium, fixture backend). TEST ONLY.
// Usage: MEDIA_DIR=… tests/front/run.sh t_spotlight.js        DEVICE=android|desktop to repeat on other viewports.
const { newUser, check, sleep, summary, close } = require('../lib.js');
const { seed, U, P } = require('./seed.js');
const fs = require('fs');
const OUT = process.env.OUT || __dirname + '/shots';
fs.mkdirSync(OUT, { recursive: true });
const DEV = process.env.DEVICE || 'iphone';
const shot = (p, n) => p.screenshot({ path: OUT + '/' + DEV + '-' + n + '.png' });
const spotOpen = p => p.evaluate(() => { const v = document.getElementById('bmnSpotlight'); return !!v && !v.hidden && document.getElementById('lgttStage').dataset.view === 'spotlight'; });
const playing = p => p.evaluate(() => [...document.querySelectorAll('#lgtt video')].filter(v => !v.paused && !v.ended).length);
const openSpot = async p => { await p.evaluate(() => document.querySelector('#lgttTop [data-act="goto-discover"]').click()); await sleep(900); };
const rankIds = p => p.evaluate(() => [...document.querySelectorAll('#bspRank .bsp-row')].map(b => b.dataset.id || b.dataset.u || '?'));
const rankText = p => p.evaluate(() => (document.getElementById('bspRank') || {}).innerText || '');
const cat = async (p, c) => { await p.evaluate(c => document.querySelector('[data-spot-cat="' + c + '"]').click(), c); await sleep(700); };

(async () => {
  const opt = DEV === 'iphone' ? {} : { device: DEV };
  // ---------------- 1. normal user, migration 004 present ----------------
  await seed();
  let u = await newUser(U.A, Object.assign({ settle: 3500 }, opt));
  let p = u.p;
  await p.waitForFunction(() => document.querySelectorAll('#lgttTrack .lgtt-slide video').length > 0, null, { timeout: 15000 }).catch(() => {});
  await sleep(800);

  await openSpot(p);
  check('search icon opens Spotlight (not Friends)', await spotOpen(p));
  check('no video plays behind Spotlight', (await playing(p)) === 0, await playing(p));
  await sleep(600); await shot(p, 'spotlight');
  const want = await p.evaluate(async () => { const r = await window.bmnSupabase.rpc('bmn_trending', { p_category: 'all', p_hours: 168, p_limit: 20 }); return (r.data.posts || []).map(x => x.post_id); });
  const hero = await p.evaluate(() => { const h = document.querySelector('.bsp-hero'); return h ? { id: h.dataset.id, txt: h.innerText } : null; });
  check('hero = #1 real trend, labelled as automatic', hero && hero.id === want[0] && /ranked automatically/i.test(hero.txt), JSON.stringify(hero));
  check('no "Featured by BMN" label while nothing is featured', !(await p.evaluate(() => /Featured by BMN/.test(document.getElementById('bspBody').textContent))));
  const ids = await rankIds(p);
  check('Top Trends order equals the server ranking', JSON.stringify(ids) === JSON.stringify(want.slice(0, ids.length)) && ids.length === want.length, JSON.stringify({ ids, want }));
  check('posts with no activity in 7 days are not ranked (P4 none, P5 only old likes)', !ids.includes(P(4)) && !ids.includes(P(5)), JSON.stringify(ids));
  check('ranked rows show exact counts (P1: 3 likes, 1 comment, 3 views)', /3 likes · 1 comment · 3 views/.test(await rankText(p)), (await rankText(p)).slice(0, 200));
  await cat(p, 'sports'); check('Sports = the #football / #afcon post only', JSON.stringify(await rankIds(p)) === JSON.stringify([P(1)]), JSON.stringify(await rankIds(p)));
  await cat(p, 'music'); check('Music = the #afrobeats post only', JSON.stringify(await rankIds(p)) === JSON.stringify([P(2)]), JSON.stringify(await rankIds(p)));
  await cat(p, 'technology'); check('Technology with no recent activity says so (no padding)', (await rankIds(p)).length === 0 && /No Technology posts/.test(await rankText(p)), await rankText(p));
  await cat(p, 'creators'); const cr = await rankText(p);
  check('Creators ranks real creators with real totals', (await rankIds(p)).length >= 2 && /likes/.test(cr), cr.slice(0, 160));
  await cat(p, 'all');
  check('trending hashtags show real post counts', await p.evaluate(() => [...document.querySelectorAll('.bsp-tags button')].some(b => b.dataset.tag === 'football' && /1 post/.test(b.innerText))));
  check('Manage button hidden for a normal user', await p.evaluate(() => document.querySelector('.bsp-manage').hidden));
  check('Spotlight does not overflow sideways', await p.evaluate(() => { const s = document.getElementById('bspScroll'); return s.scrollWidth <= s.clientWidth + 1; }));
  const lazy = await p.evaluate(() => ({ total: document.querySelectorAll('#bmnSpotlight video').length, loaded: [...document.querySelectorAll('#bmnSpotlight video')].filter(v => v.getAttribute('src')).length, autoplay: [...document.querySelectorAll('#bmnSpotlight video')].filter(v => v.autoplay || !v.paused).length }));
  check('Spotlight previews never autoplay', lazy.autoplay === 0, JSON.stringify(lazy));

  await p.evaluate(() => document.querySelector('[data-spot="info"]').click()); await sleep(500);
  check('"How this works" explains the ranking', await p.evaluate(() => /last 7 days of real activity/.test((document.querySelector('.bsp-sheet') || {}).innerText || '')));
  await p.evaluate(() => document.querySelector('.bsp-sheet [data-sheet="close"]').click()); await sleep(300);

  // search → result → opens the right post
  await p.fill('#bspSearch', 'clip two'); await sleep(500);
  const res = await p.evaluate(() => [...document.querySelectorAll('#bspResults .bsp-tile')].map(t => t.dataset.id));
  check('search finds the real matching post', JSON.stringify(res) === JSON.stringify([P(2)]), JSON.stringify(res));
  await p.fill('#bspSearch', 'zzzz-nothing'); await sleep(400);
  check('search with no match says so', /No posts match/.test(await p.evaluate(() => document.getElementById('bspResults').innerText)));
  await p.fill('#bspSearch', 'clip two'); await sleep(400);
  await p.evaluate(() => document.querySelector('#bspResults .bsp-tile').click()); await sleep(1200);
  const act = await p.evaluate(() => ({ view: document.getElementById('lgttStage').dataset.view, id: (document.querySelector('#lgttTrack .lgtt-slide.is-active') || {}).dataset?.id }));
  check('tapping a result opens that post in the feed', act.view === 'feed' && String(act.id || '').startsWith(P(2)), JSON.stringify(act));

  // hashtag in a caption opens Spotlight filtered by that tag
  await p.evaluate(() => { const t = document.querySelector('#lgttTrack .lgtt-slide.is-active .tag') || document.querySelector('#lgttTrack .tag'); t.click(); }); await sleep(800);
  const tagRes = await p.evaluate(() => ({ q: document.getElementById('bspSearch').value, n: document.querySelectorAll('#bspResults .bsp-tile').length }));
  check('#hashtag opens Spotlight with that tag', (await spotOpen(p)) && /^#\w+/.test(tagRes.q) && tagRes.n >= 1, JSON.stringify(tagRes));
  await p.evaluate(() => document.querySelector('[data-spot="back"]').click()); await sleep(900);
  check('back returns to the feed', await p.evaluate(() => document.getElementById('lgttStage').dataset.view === 'feed'));

  // Friends in the dock is untouched
  await p.evaluate(() => document.querySelector('#lgttDock [data-dock="discover"]').click()); await sleep(900);
  check('Friends dock button still opens Friends', await p.evaluate(() => document.getElementById('lgttStage').dataset.view === 'discover' && !!document.querySelector('#lgttDiscScroll [class^="bmn-friends-home"]')));
  await p.evaluate(() => document.querySelector('#lgttDock [data-dock="feed"]').click()); await sleep(600);

  // client cannot feature anything (server refuses)
  const forged = await p.evaluate(async () => { const r = await window.bmnSupabase.rpc('bmn_featured_save', { p_item: { item_type: 'post', post_id: 'p0000000-0000-4000-8000-000000000003', headline: 'hack' } }); return r.error ? r.error.code : 'saved'; });
  check('a normal user calling the owner RPC directly is refused', forged === '42501', forged);

  // ---------------- 2. edge-to-edge (emulated notch) ----------------
  if (DEV === 'iphone') {
    const cdp = await p.context().newCDPSession(p);
    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 59, bottom: 34, left: 0, right: 0 } });
    await sleep(1200);
    const e = await p.evaluate(() => {
      const h = document.querySelector('#lgttTop .bmn-gs-host'), hr = h && h.getBoundingClientRect(), fill = document.getElementById('bmnSbFill');
      const v = document.querySelector('#lgttTrack .lgtt-slide.is-active video'), vr = v && v.getBoundingClientRect();
      const d = document.getElementById('lgttDock'), dr = d.getBoundingClientRect(), lab = getComputedStyle(d.querySelector('.lgtt-dk'));
      const ico = { width: parseFloat(getComputedStyle(d.querySelector('.lgtt-dk:not(.on) svg')).width) };
      return { gsTop: hr && Math.round(hr.top), fill: fill ? getComputedStyle(fill).display : 'none', vTop: vr && Math.round(vr.top), vBot: vr && Math.round(vr.bottom), H: innerHeight, W: innerWidth, dock: [Math.round(dr.left), Math.round(dr.right), Math.round(dr.top), Math.round(dr.bottom)], label: lab.fontSize, ico: Math.round(ico.width) };
    });
    /* 20 Dec 2026: the owner asked for the top buttons to move UP and the feed to use more of the screen. The tabs now start 4px above the safe-area line (55-56px on a 59px inset) which still clears the Dynamic Island (it ends at about 48px). Contract was >= 59. UNVERIFIED on a real iPhone. */
    check('Following/For You glass switch re-measures below the Dynamic Island (island ends ~48px)', e.gsTop >= 52, JSON.stringify(e));
    check('no black status-bar strip is drawn', e.fill === 'none', e.fill);
    check('video runs edge to edge (top 0 to the bottom edge)', e.vTop === 0 && e.vBot === e.H, JSON.stringify(e));
    check('dock: Telegram-like size (64px tall, 12px labels, 26px icons, 16px side margins)', e.dock[3] - e.dock[2] === 64 && e.label === '12px' && e.ico === 26 && e.dock[0] === 16 && e.W - e.dock[1] === 16, JSON.stringify(e));
    check('dock clears the home indicator (≥ 12px from the bottom edge)', e.H - e.dock[3] >= 12, JSON.stringify(e));
    await shot(p, 'notch');
    await openSpot(p); await sleep(400);
    const sp = await p.evaluate(() => ({ bgTop: Math.round(document.getElementById('bmnSpotlight').getBoundingClientRect().top), head: Math.round(document.querySelector('.bsp-h').getBoundingClientRect().top) }));
    check('Spotlight background reaches the top edge, its header sits below the island', sp.bgTop === 0 && sp.head >= 59, JSON.stringify(sp));
    await shot(p, 'notch-spotlight');
    await p.evaluate(() => document.querySelector('[data-spot="back"]').click()); await sleep(400);
  }
  check('no page errors (normal user)', u.errs.length === 0, u.errs.slice(0, 3).join(' || '));
  await u.ctx.close();

  // ---------------- 3. owner curates; normal user sees the label ----------------
  const o = await newUser(U.D, Object.assign({ settle: 3500 }, opt)); p = o.p;
  await openSpot(p); await sleep(500);
  check('Manage button shown to the owner (server-confirmed)', await p.evaluate(() => !document.querySelector('.bsp-manage').hidden));
  await p.evaluate(() => document.querySelector('.bsp-manage').click()); await sleep(800);
  await p.evaluate((pid) => { const f = document.querySelector('.bsp-form'); f.elements.post_id.value = pid; f.elements.slot.value = 'hero'; f.elements.headline.value = 'Owner pick of the week'; f.elements.blurb.value = 'Chosen by BMN'; }, P(3));
  await p.evaluate(() => document.querySelector('.bsp-form [type=submit]').click()); await sleep(900);
  const row = await p.evaluate(() => (document.querySelector('.bsp-mrow') || {}).innerText || '');
  check('owner saves a featured item as a draft', /Owner pick/.test(row) && /draft/.test(row), row);
  await p.evaluate(() => { document.querySelector('.bsp-form').elements.item_type.value = 'link'; document.querySelector('.bsp-form').elements.item_type.dispatchEvent(new Event('change')); const f = document.querySelector('.bsp-form'); f.elements.link_url.value = 'javascript:alert(1)'; f.elements.headline.value = 'bad'; f.querySelector('[type=submit]').click(); });
  await sleep(300);
  check('a non-https link is refused before saving', /https/.test(await p.evaluate(() => document.querySelector('.bsp-err').textContent)));
  await p.evaluate(() => document.querySelector('.bsp-mrow [data-m="published"]').click()); await sleep(1200);
  check('after publishing, the hero shows the owner pick labelled "Featured by BMN"', await p.evaluate(() => { const h = document.querySelector('.bsp-hero'); return !!h && /Featured by BMN/.test(h.textContent) && /Owner pick/.test(h.textContent); }));
  await p.evaluate(() => { const c = document.querySelector('.bsp-sheet [data-sheet="close"]'); c && c.click(); }); await sleep(300);
  await shot(p, 'owner-featured');
  check('no page errors (owner)', o.errs.length === 0, o.errs.slice(0, 3).join(' || '));
  await o.ctx.close();
  const v = await newUser(U.B, Object.assign({ settle: 3000 }, opt)); p = v.p;
  await openSpot(p); await sleep(600);
  check('other users see the featured hero with its label', await p.evaluate(() => /Featured by BMN/.test((document.querySelector('.bsp-hero') || {}).textContent || '')));
  check('...and still no Manage button', await p.evaluate(() => document.querySelector('.bsp-manage').hidden));
  await v.ctx.close();

  // ---------------- 4. migration 004 NOT applied: honest fallback ----------------
  await seed({ flags: { trendsRpc: false, featuredRpc: false } });
  const f = await newUser(U.A, Object.assign({ settle: 3500 }, opt)); p = f.p;
  await openSpot(p); await sleep(700);
  const fb = await rankText(p);
  check('without 004: says "Popular recent posts" and why', /Popular recent posts/.test(fb) && /Spotlight server update/.test(fb), fb.slice(0, 200));
  const fbIds = await rankIds(p);
  check('without 004: ranked only from exact loaded counts (P1, P2, P3; never P4/P5)', fbIds[0] === P(1) && !fbIds.includes(P(4)) && !fbIds.includes(P(5)), JSON.stringify(fbIds));
  await cat(p, 'sports');
  check('without 004: categories show a note instead of a guess', (await rankIds(p)).length === 0 && /Showing nothing rather than a guess/.test(await rankText(p)));
  check('no page errors (fallback)', f.errs.length === 0, f.errs.slice(0, 3).join(' || '));
  await f.ctx.close();

  // ---------------- 5. classic mode keeps the old routing ----------------
  await seed();
  const c = await newUser(U.A, Object.assign({ settle: 2500 }, opt)); p = c.p;
  const U2 = new URL(p.url()); U2.hash = ''; U2.search = '?front=classic'; await p.goto(U2.href, { waitUntil: 'load' }); await sleep(3000);
  await p.evaluate(() => document.querySelector('#lgttTop [data-act="goto-discover"]').click()); await sleep(700);
  check('?front=classic switches Spotlight off (old routing kept)', await p.evaluate(() => !document.documentElement.classList.contains('bmn-front') && document.getElementById('lgttStage').dataset.view !== 'spotlight'));
  U2.search = '?front=on'; await p.goto(U2.href, { waitUntil: 'load' }); await sleep(800);
  await c.ctx.close();

  const s = summary(); console.log('\nRESULT ' + DEV + ': ' + s.pass + ' passed, ' + s.fail + ' failed');
  await close(); process.exit(s.fail ? 1 : 0);
})().catch(async e => { console.error(e); await close(); process.exit(1); });
