// Design phase checks: front page identity, profile (ordinary vs owner), Settings control centre. Playwright Chromium emulation. TEST ONLY.
const { newUser, check, sleep, summary, close } = require('../lib.js');
const { seed, U } = require('./seed.js');

(async () => {
  await seed();
  for (const theme of ['dark', 'light']) {
    // ---------- ordinary member ----------
    let u = await newUser(U.A, { settle: 3500, theme, scheme: theme }); let p = u.p; const T = '[' + theme + '] ';
    await p.waitForFunction(() => document.querySelectorAll('#lgttTrack .lgtt-slide').length > 0, null, { timeout: 15000 }).catch(() => {});
    const feed = await p.evaluate(() => ({ when: [...document.querySelectorAll('#lgttTrack .lgtt-slide time.lgtt-when')].map(t => t.textContent), real: [...document.querySelectorAll('#lgttTrack .lgtt-slide time.lgtt-when')].every(t => t.getAttribute('datetime') && !isNaN(Date.parse(t.getAttribute('datetime')))) }));
    check(T + 'feed posts show their real age from created_at', feed.when.length > 0 && feed.real, JSON.stringify(feed));
    await p.evaluate(() => document.querySelector('#lgttDock [data-dock="profile"]').click()); await sleep(1300);
    const pr = await p.evaluate(() => { const h = document.querySelector('#lgttProfHead'); const q = s => h.querySelector(s);
      return { cls: h.className, name: (q('.bp-name') || {}).textContent, handle: (q('.bp-handle') || {}).textContent, roles: !!q('.bp-roles'), toolsLabel: q('.bp-tools-label') && getComputedStyle(q('.bp-tools-label')).display, stats: [...h.querySelectorAll('.bp-stats [data-stat]')].map(b => b.dataset.stat),
        buttons: [...h.querySelectorAll('.lgtt-prof-actions button')].filter(b => b.offsetParent).map(b => b.textContent.trim()), tabs: [...document.querySelectorAll('#lgttProfTabs button')].map(b => b.textContent.trim()), joined: /Joined/.test(h.textContent), fakeBio: /creator.*editor|storyteller/i.test(h.textContent) }; });
    check(T + 'profile uses the new identity layout with the real name and handle', /bp-head/.test(pr.cls) && pr.name === 'Alice Test' && pr.handle === '@alice_test', JSON.stringify(pr));
    check(T + 'ordinary profile has no owner creator line and no owner tools', !pr.roles && !pr.fakeBio && !pr.buttons.some(b => /Owner moderation|Spotlight|Intelligence/.test(b)), JSON.stringify(pr.buttons));
    check(T + 'ordinary profile keeps Following / Followers / Likes', pr.stats.length === 3, JSON.stringify(pr.stats));
    check(T + 'profile keeps Edit and Share actions and all four tabs', pr.buttons.includes('Edit profile') && pr.buttons.includes('Share profile') && pr.tabs.length === 4, JSON.stringify([pr.buttons, pr.tabs]));
    // ---------- Settings control centre ----------
    await p.evaluate(() => document.querySelector('[data-act="open-settings"]').click()); await sleep(900);
    const hub = await p.evaluate(() => ({ h2: document.querySelector('#lgttSettings h2').textContent, tiles: [...document.querySelectorAll('#lgttSetBody .bs-tile')].map(t => t.querySelector('strong').textContent), owner: !!document.querySelector('#lgttSetBody .bs-owner'), stripShown: !![...document.querySelectorAll('#lgttSettings .lg-track--segmented')].find(e => e.getBoundingClientRect().height > 0 && e.getBoundingClientRect().top < 4), name: (document.querySelector('#lgttSetBody .bs-id-t strong') || {}).textContent }));
    check(T + 'Settings opens on the home with 8 areas and the member name (never "Guest" when signed in)', hub.h2 === 'Settings' && hub.tiles.length === 8 && hub.name === 'Alice Test', JSON.stringify(hub));
    check(T + 'ordinary member has no Owner console tile', !hub.owner);
    const reach = await p.evaluate(async () => { const b = document.getElementById('lgttSetBody'); b.scrollTop = b.scrollHeight; await new Promise(r => setTimeout(r, 300)); const tiles = [...b.querySelectorAll('.bs-tile')], last = tiles[tiles.length - 1].getBoundingClientRect(), foot = b.querySelector('.lgtt-foot').getBoundingClientRect(), vb = b.getBoundingClientRect(); b.scrollTop = 0; return { lastBottom: Math.round(last.bottom), footBottom: Math.round(foot.bottom), viewBottom: Math.round(vb.bottom), innerH: innerHeight }; });
    check(T + 'the last Settings tile and the footnote can be scrolled fully into view', reach.footBottom <= reach.viewBottom + 1 && reach.lastBottom <= reach.viewBottom, JSON.stringify(reach));
    check(T + 'the old tab strip is not drawn', !hub.stripShown);
    const areas = { account: 'Account', privacy: 'Privacy & security', filters: 'Blocked & filters', notif: 'Notifications', appearance: 'Appearance & accessibility', content: 'Playback', data: 'Storage & data', app: 'Help, install & about' };
    for (const [id, title] of Object.entries(areas)) {
      await p.evaluate(a => document.querySelector('#lgttSetBody [data-area="' + a + '"]').click(), id); await sleep(450);
      const r = await p.evaluate(() => ({ h2: document.querySelector('#lgttSettings h2').textContent, rows: document.querySelectorAll('#lgttSetBody .lgtt-set-row').length, area: document.getElementById('lgttSettings').dataset.setArea, ownerRow: /Owner console/.test(document.getElementById('lgttSetBody').innerText) }));
      check(T + 'area "' + id + '" opens with its title and content', r.h2 === title && r.rows > 0 && r.area === id && !r.ownerRow, JSON.stringify(r));
      await p.evaluate(() => document.querySelector('#lgttSettings .lgtt-over-h [data-act="close-layer"]').click()); await sleep(400);
      const back = await p.evaluate(() => ({ area: document.getElementById('lgttSettings').dataset.setArea, open: document.getElementById('lgttSettings').classList.contains('is-open') }));
      check(T + 'back from "' + id + '" returns to the Settings home without closing', back.area === 'hub' && back.open, JSON.stringify(back));
    }
    // honest labels
    await p.evaluate(() => document.querySelector('#lgttSetBody [data-area="privacy"]').click()); await sleep(400);
    const priv = await p.evaluate(() => [...document.querySelectorAll('#lgttSetBody .lgtt-set-row')].map(r => ({ t: r.querySelector('strong').childNodes[0].textContent, tag: (r.querySelector('.bs-tag') || {}).textContent })));
    check(T + 'privacy: no switch says "This device only" or "Not available yet" any more (choices are saved to the account; "Who can message me" is live; one real Security row opens the working sheet)', !priv.some(r => r.tag === 'Not available yet' || r.tag === 'This device only') && priv.filter(r => r.tag === 'Saved to your account').length >= 5 && priv.some(r => /Two-step verification/.test(r.t) && !r.tag), JSON.stringify(priv));
    await p.evaluate(() => document.querySelector('#lgttSettings .lgtt-over-h [data-act="close-layer"]').click()); await sleep(300);
    await p.evaluate(() => document.querySelector('#lgttSetBody [data-area="content"]').click()); await sleep(400);
    const cont = await p.evaluate(() => [...document.querySelectorAll('#lgttSetBody .lgtt-set-row')].map(r => ({ t: r.querySelector('strong').childNodes[0].textContent, tag: (r.querySelector('.bs-tag') || {}).textContent })));
    check(T + 'playback: Captions is now a working switch (no "Not available yet" tag); Autoplay and Sound are live', !cont.find(r => r.t === 'Captions').tag && !!cont.find(r => r.t === 'Compress videos before upload') && !cont.find(r => r.t === 'Autoplay').tag && !cont.find(r => r.t === 'Sound on by default').tag, JSON.stringify(cont));
    // a live toggle still works and persists
    const tg = await p.evaluate(() => { const s = document.querySelector('#lgttSetBody [data-set="autoplay"]'); const a = s.getAttribute('aria-checked'); s.click(); return { a, b: s.getAttribute('aria-checked') }; });
    check(T + 'a live toggle still flips', tg.a !== tg.b, JSON.stringify(tg));
    await p.evaluate(() => { document.querySelector('#lgttSettings .lgtt-over-h [data-act="close-layer"]').click(); }); await sleep(300);
    // notifications keep their rows (t9 covers behaviour in depth)
    await p.evaluate(() => document.querySelector('#lgttSetBody [data-area="notif"]').click()); await sleep(500);
    const nrows = await p.evaluate(() => [...document.querySelectorAll('#lgttSetBody [data-set]')].map(e => e.dataset.set));
    check(T + 'notification switches are all present', ['notif', 'nLikes', 'nComments', 'nMentions', 'nReposts', 'nFollows', 'nMessages', 'nPreview', 'nSystem'].every(k => nrows.includes(k)), JSON.stringify(nrows));
    await p.evaluate(() => document.querySelector('#lgttSettings .lgtt-over-h [data-act="close-layer"]').click()); await sleep(300);
    // theme control is real
    await p.evaluate(() => document.querySelector('#lgttSetBody [data-area="appearance"]').click()); await sleep(400);
    const other = theme === 'dark' ? 'light' : 'dark';
    await p.evaluate(m => document.querySelector('#lgttSetBody [data-tm="' + m + '"]').click(), other); await sleep(500);
    const th = await p.evaluate(() => ({ t: document.documentElement.dataset.bmnTheme, mode: document.documentElement.dataset.bmnThemeMode, on: (document.querySelector('#lgttSetBody [data-tm].on') || {}).dataset.tm }));
    check(T + 'Appearance control switches the real theme', th.t === other && th.on === other, JSON.stringify(th));
    await p.evaluate(m => document.querySelector('#lgttSetBody [data-tm="' + m + '"]').click(), theme); await sleep(300);
    // back at the home closes Settings
    await p.evaluate(() => document.querySelector('#lgttSettings .lgtt-over-h [data-act="close-layer"]').click()); await sleep(400);
    await p.evaluate(() => document.querySelector('#lgttSettings .lgtt-over-h [data-act="close-layer"]').click()); await sleep(700);
    const closed = await p.evaluate(() => !document.getElementById('lgttSettings').classList.contains('is-open'));
    check(T + 'back on the Settings home closes Settings', closed);
    // no backdrop-filter on the new surfaces
    await p.evaluate(() => document.querySelector('[data-act="open-settings"]').click()); await sleep(700);
    const bf = await p.evaluate(() => [...document.querySelectorAll('.bs-tile, .bs-tile-in, .bs-id, .bs-id-edit, .bs-tag')].filter(e => { const c = getComputedStyle(e); return (c.backdropFilter && c.backdropFilter !== 'none') || (c.webkitBackdropFilter && c.webkitBackdropFilter !== 'none'); }).length);
    check(T + 'no backdrop-filter on the new Settings surfaces', bf === 0, String(bf));

    // ---------- owner (emulated through the same hook the real owner id uses) ----------
    u = await newUser(U.D, { settle: 3500, theme, scheme: theme }); p = u.p;
    await p.evaluate(() => { window.bmnIsOwnerProfile = x => !!(x && x.me); window.bmnIsOwner = true; });
    await p.evaluate(() => document.querySelector('#lgttDock [data-dock="profile"]').click()); await sleep(4500); /* modules add the owner buttons on a 3 s tick */
    const ow = await p.evaluate(() => { const h = document.querySelector('#lgttProfHead'); return { roles: (h.querySelector('.bp-roles') || {}).textContent, stats: h.querySelectorAll('.bp-stats, .lgtt-stats').length, buttons: [...h.querySelectorAll('.lgtt-prof-actions button')].filter(b => b.offsetParent).map(b => b.textContent.trim()), mark: !!h.querySelector('.bp-mark-ico'), founder: document.getElementById('lgtt').classList.contains('lgtt-founder-profile'), bg: getComputedStyle(document.getElementById('lgttProfScroll')).backgroundColor }; });
    check(T + 'owner page shows only "Creator" as the quiet role line (no Editor / Storyteller, no Joined)', /^\s*Creator\s*$/i.test(ow.roles || ''), JSON.stringify(ow));
    check(T + "owner's own page does NOT show its own Followers / Following / Likes (other pages still do: see t_profile_stable)", ow.stats === 0, JSON.stringify(ow));
    check(T + 'owner keeps Edit, Share, Owner moderation, Spotlight, Intelligence', ['Edit profile', 'Share profile', 'Owner moderation', 'Spotlight', 'Intelligence'].every(b => ow.buttons.includes(b)), JSON.stringify(ow.buttons));
    check(T + 'owner page keeps the gold/red founder identity and a dark page in both themes', ow.founder && /^rgb\((2[0-9]|3[0-9]|[0-9]),/.test(ow.bg), JSON.stringify(ow));
    await p.evaluate(() => document.querySelector('[data-act="open-settings"]').click()); await sleep(900);
    const oh = await p.evaluate(() => ({ owner: !!document.querySelector('#lgttSetBody .bs-owner'), badge: !!document.querySelector('#lgttSetBody .bs-id-badge') }));
    check(T + 'owner sees the Owner console tile and badge in Settings', oh.owner && oh.badge, JSON.stringify(oh));
    await p.evaluate(() => document.querySelector('#lgttSetBody [data-area="account"]').click()); await sleep(400);
    check(T + 'owner Account area lists the Owner console under Verification & status', await p.evaluate(() => /Owner console/.test(document.getElementById('lgttSetBody').innerText)));
  }
  await close();
  summary();
})();
