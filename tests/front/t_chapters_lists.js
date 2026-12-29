/* Video chapters (from caption timestamps) + playlists / series. Chromium EMULATION, TEST ONLY.
 * The database is the fixture (generic fake, NOT real Postgres/RLS); the real SQL was checked on a scratch Postgres 16 earlier. */
const { newUser, check, sleep, summary } = require('../lib.js');
const { seedMessages, U } = require('./msg_seed.js');
const DB = 'http://localhost:8130';
(async () => {
  await seedMessages({ long: 0 });
  const u = await newUser(U.A, { settle: 3500, theme: 'dark', scheme: 'dark' }); const p = u.p;

  /* ---- chapters ---- */
  const c = await p.evaluate(async () => {
    const X = window.BMNVX, out = {};
    out.parse = X.parseChapters('Intro talk\n0:00 Intro\n0:30 - The middle\n1:05 End\n#tag');
    out.hours = X.parseChapters('0:00 Start\n1:02:03 Late').map(x => x.t);
    out.one = X.parseChapters('0:30 only one').length;
    out.none = X.parseChapters('see you at 10:30 for dinner').length;
    out.bad = X.parseChapters('0:00 A\n0:75 bad seconds').length;
    out.dup = X.parseChapters('0:10 A\n0:10 B\n0:20 C').length;
    const fake = document.createElement('div'), v = document.createElement('video'); fake.appendChild(v);
    let t = 0; Object.defineProperty(v, 'currentTime', { get: () => t, set: x => { t = x; } }); Object.defineProperty(v, 'duration', { value: 60 }); v.play = () => { out.played = true; return Promise.resolve(); };
    const post = { id: 'c1', cap: '0:00 Intro\n0:30 Middle\n1:05 Past the end', src: 'x.mp4' };
    const items = X.menuItems(fake, post); out.menu = items.map(i => i.label);
    items.find(i => /^Chapters/.test(i.label)).fn(); await new Promise(r => setTimeout(r, 400));
    { const sh = document.querySelector('.vx-sheet'), r = sh.getBoundingClientRect(), top = document.elementFromPoint(r.left + r.width / 2, r.top + 40); out.seen = r.width > 200 && !!(top && top.closest('.vx-scrim')); }
    out.rows = [...document.querySelectorAll('.vx-sheet [data-vx="seek"]')].map(b => b.textContent.replace(/\s+/g, ' ').trim());
    document.querySelectorAll('.vx-sheet [data-vx="seek"]')[1].click(); await new Promise(r => setTimeout(r, 450));
    out.t = t; out.closed = !document.querySelector('.vx-scrim'); 
    out.menuNone = X.menuItems(fake, { id: 'c2', cap: 'no times here', src: 'x.mp4' }).map(i => i.label);
    return out;
  });
  check('chapters: lines like "0:30 - The middle" are read, other text is ignored', c.parse.length === 3 && c.parse[1].t === 30 && c.parse[1].title === 'The middle', JSON.stringify(c.parse));
  check('chapters: hour:minute:second works', JSON.stringify(c.hours) === '[0,3723]', JSON.stringify(c.hours));
  check('chapters: one timestamp is not a chapter list', c.one === 0);
  check('chapters: a time in a sentence is not a chapter', c.none === 0);
  check('chapters: seconds above 59 are rejected', c.bad === 0);
  check('chapters: duplicate times are collapsed', c.dup === 2, String(c.dup));
  check('chapters: the long-press menu offers Chapters with the count', c.menu.includes('Chapters · 3'), JSON.stringify(c.menu));
  check('chapters: the sheet is really visible on screen', c.seen === true);
  check('chapters: a chapter past the end of the video is not listed', c.rows.length === 2, JSON.stringify(c.rows));
  check('chapters: tapping a chapter jumps there, plays, and closes the sheet', c.t === 30 && c.played === true && c.closed === true, JSON.stringify({ t: c.t, p: c.played, c: c.closed }));
  check('chapters: no menu item when the caption has no timestamps', !c.menuNone.some(l => /^Chapters/.test(l)), JSON.stringify(c.menuNone));

  /* ---- playlists / series: hidden until the tables exist ---- */
  const h = await p.evaluate(async () => {
    const X = window.BMNVX, real = window.bmnSupabase.from.bind(window.bmnSupabase), out = {};
    window.bmnSupabase.from = t => t === 'playlists' || t === 'playlist_items' ? { select: () => ({ limit: async () => ({ data: null, error: { code: '42P01', message: 'relation "public.playlists" does not exist' } }) }) } : real(t);
    X._reset(); const ok0 = await X.lists(); out.notMigrated = ok0;
    const fake = document.createElement('div'); fake.appendChild(document.createElement('video'));
    out.menuHidden = !X.menuItems(fake, { id: 'a1', cap: 'x', src: 'x.mp4', u: 'bmn' }).some(i => /playlist/i.test(i.label));
    out.settingsHidden = !X.known('lists');
    window.bmnSupabase.from = real; return out;
  });
  check('lists: without the tables the probe says false', h.notMigrated === false);
  check('lists: without the tables there is no menu item and no settings row', h.menuHidden && h.settingsHidden);

  const me = await p.evaluate(() => window.bmnSession.user.id);
  const g = await p.evaluate(async (me) => {
    const X = window.BMNVX, out = {};
    X._reset(); out.ok = await X.lists(); out.known = X.known('lists');
    const fake = document.createElement('div'); fake.appendChild(document.createElement('video'));
    out.ownMenu = X.menuItems(fake, { id: 'own1', cap: 'mine', src: 'x.mp4', u: 'bmn' }).map(i => i.label);
    const add = X.menuItems(fake, { id: 'own1~2', cap: 'mine', src: 'x.mp4', u: 'bmn' }).find(i => /playlist/i.test(i.label));
    add.fn(); await new Promise(r => setTimeout(r, 600));
    out.emptyMsg = (document.querySelector('.vx-body') || {}).textContent || '';
    out.btns = [...document.querySelectorAll('.vx-btns button')].map(b => b.textContent);
    // create a series with no name -> refused
    document.querySelector('[data-vx="mk-series"]').click(); await new Promise(r => setTimeout(r, 300));
    out.stillOpen = !!document.querySelector('.vx-scrim');
    document.querySelector('[data-vx-name]').value = 'My show'; document.querySelector('[data-vx="mk-series"]').click(); await new Promise(r => setTimeout(r, 900));
    out.closed = !document.querySelector('.vx-scrim.on');
    return out;
  }, me);
  check('lists: with the tables the probe says true and settings may show the row', g.ok === true && g.known === true);
  check('lists: long-press menu offers Add to playlist or series', g.ownMenu.includes('Add to playlist or series'), JSON.stringify(g.ownMenu));
  check('lists: an empty account is told to make one; own video offers playlist and series', /no playlists or series yet/i.test(g.emptyMsg) && g.btns.length === 2, g.emptyMsg + JSON.stringify(g.btns));
  check('lists: an empty name is refused (sheet stays open)', g.stillOpen === true);
  check('lists: a named series is created and the sheet closes', g.closed === true);
  const st = await (await fetch(DB + '/state')).json();
  const pl = (st.tables.playlists || []), pi = (st.tables.playlist_items || []);
  check('lists: exactly one series row saved for me', pl.length === 1 && pl[0].kind === 'series' && pl[0].title === 'My show' && pl[0].owner_id === me, JSON.stringify(pl));
  check('lists: the video was added as episode 1 using its real id (no slide suffix)', pi.length === 1 && pi[0].post_id === 'own1' && pi[0].position === 1 && pi[0].playlist_id === pl[0].id, JSON.stringify(pi));

  // add a second own video, then another person's video (playlist only)
  const g2 = await p.evaluate(async () => {
    const X = window.BMNVX, out = {}; const fake = document.createElement('div'); fake.appendChild(document.createElement('video'));
    X.menuItems(fake, { id: 'own2', cap: 'two', src: 'x.mp4', u: 'bmn' }).find(i => /playlist/i.test(i.label)).fn(); await new Promise(r => setTimeout(r, 600));
    out.ownRows = [...document.querySelectorAll('[data-vx="add"]')].map(b => b.textContent.replace(/\s+/g, ' ').trim());
    document.querySelector('[data-vx="add"]').click(); await new Promise(r => setTimeout(r, 700));
    X.menuItems(fake, { id: 'own2', cap: 'two', src: 'x.mp4', u: 'bmn' }).find(i => /playlist/i.test(i.label)).fn(); await new Promise(r => setTimeout(r, 600));
    document.querySelector('[data-vx="add"]').click(); await new Promise(r => setTimeout(r, 700));
    out.dupToast = true;
    X.menuItems(fake, { id: 'other1', cap: 'theirs', src: 'x.mp4', u: 'someone' }).find(i => /playlist/i.test(i.label)).fn(); await new Promise(r => setTimeout(r, 600));
    out.otherRows = document.querySelectorAll('[data-vx="add"]').length; out.otherBtns = [...document.querySelectorAll('.vx-btns button')].map(b => b.textContent);
    document.querySelector('[data-vx-name]').value = 'Favourites'; document.querySelector('[data-vx="mk-playlist"]').click(); await new Promise(r => setTimeout(r, 900));
    return out;
  });
  check('lists: the series row shows its name, type and count', /My show.*Series.*1 video/.test(g2.ownRows[0] || ''), JSON.stringify(g2.ownRows));
  check('lists: another person\'s video cannot go into a series (no series row, no New series button)', g2.otherRows === 0 && g2.otherBtns.length === 1 && g2.otherBtns[0] === 'New playlist', JSON.stringify(g2));
  const st2 = await (await fetch(DB + '/state')).json();
  const items2 = (st2.tables.playlist_items || []).slice().sort((a, b) => a.position - b.position);
  check('lists: adding the same video twice does not duplicate it; second episode is position 2', items2.filter(i => i.playlist_id === st2.tables.playlists[0].id).map(i => i.post_id + ':' + i.position).join() === 'own1:1,own2:2', JSON.stringify(items2));
  check('lists: a playlist was created with the other video inside', (st2.tables.playlists || []).some(x => x.kind === 'playlist' && x.title === 'Favourites') && (st2.tables.playlist_items || []).some(i => i.post_id === 'other1'));

  // open the lists screen, open the series, remove an episode, delete
  const o = await p.evaluate(async () => {
    const X = window.BMNVX, out = {}; X.openLists(); await new Promise(r => setTimeout(r, 700));
    out.lists = [...document.querySelectorAll('[data-vx="list"]')].map(b => b.textContent.replace(/\s+/g, ' ').trim());
    const ser = [...document.querySelectorAll('[data-vx="list"]')].find(b => /My show/.test(b.textContent)); ser.click(); await new Promise(r => setTimeout(r, 900));
    out.eps = [...document.querySelectorAll('.vx-body .vx-t strong')].map(s => s.textContent.trim());
    document.querySelector('[data-vx="rm"]').click(); await new Promise(r => setTimeout(r, 600));
    out.afterRm = document.querySelectorAll('[data-vx="open"]').length;
    window.confirm = () => true; document.querySelector('[data-vx="del"]').click(); await new Promise(r => setTimeout(r, 900));
    out.backList = [...document.querySelectorAll('[data-vx="list"]')].map(b => b.textContent.replace(/\s+/g, ' ').trim());
    return out;
  });
  check('lists: the lists screen shows both, with type and count', o.lists.length === 2 && o.lists.some(x => /My show.*Series.*2 videos/.test(x)) && o.lists.some(x => /Favourites.*Playlist.*1 video/.test(x)), JSON.stringify(o.lists));
  check('lists: a series shows numbered episodes in order', o.eps.some(x => /^Episode 1/.test(x)) && o.eps.some(x => /^Episode 2/.test(x)), JSON.stringify(o.eps));
  check('lists: removing an episode removes just that one', o.afterRm === 1, String(o.afterRm));
  check('lists: deleting the series returns to the list screen without it', o.backList.length === 1 && /Favourites/.test(o.backList[0]), JSON.stringify(o.backList));
  summary(); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
