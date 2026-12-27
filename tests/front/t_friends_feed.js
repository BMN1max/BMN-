/* Friends dock = a full-screen feed of videos by people I follow who follow me back; Following = people I follow (not me). Chromium EMULATION. TEST ONLY. */
const { newUser, check, sleep, summary } = require('../lib.js');
const { seedMessages, U } = require('./msg_seed.js');
(async () => {
  await seedMessages({ long: 0 });
  const u = await newUser(U.A, { settle: 3500, theme: 'dark', scheme: 'dark' }); const p = u.p;
  await p.evaluate(() => {
    window.LGTT.setUser({ id: 'fr1', name: 'Fran Friend', handle: 'fran' }); window.LGTT.setUser({ id: 'fo1', name: 'Fol Lower', handle: 'fol' }); window.LGTT.setUser({ id: 'st1', name: 'Stan Stranger', handle: 'stan' });
    const mk = (id, uid) => ({ id, u: uid, cap: 'cap ' + id, music: 'm', src: '/__none__/' + id + '.mp4' });
    window.LGTT.setPosts([mk('pf', 'fr1'), mk('po', 'fo1'), mk('ps', 'st1')]);
    const A = new Set(['fr1', 'fo1']), B = new Set(['fr1']); Object.defineProperty(window, 'bmnFollowing', { configurable: true, get: () => A, set: () => {} }); Object.defineProperty(window, 'bmnFollowers', { configurable: true, get: () => B, set: () => {} });
  });
  const ids = () => p.evaluate(() => [...document.querySelectorAll('#lgtt .lgtt-slide[data-id]')].filter(s => !s.classList.contains('is-end')).map(s => s.dataset.id));
  await p.evaluate(() => window.LGTT.setFeedMode('friends')); await sleep(800);
  const f = await ids(); check('friends feed shows only the mutual follow (fr1)', f.length === 1 && f[0] === 'pf', JSON.stringify(f));
  await p.evaluate(() => window.LGTT.setFeedMode('following')); await sleep(800);
  const g = await ids(); check('following feed shows everyone I follow, nobody else', g.length === 2 && g.includes('pf') && g.includes('po') && !g.includes('ps'), JSON.stringify(g));
  await p.evaluate(() => document.querySelector('#lgttDock [data-dock="discover"]').click()); await sleep(1200);
  const m = await p.evaluate(() => ({ mode: document.getElementById('lgtt').dataset.feedMode, view: document.getElementById('lgtt').dataset.view || (document.querySelector('#lgttStage') || {}).dataset && document.querySelector('#lgttStage').dataset.view }));
  check('the Friends dock button opens the friends feed', m.mode === 'friends', JSON.stringify(m));
  await p.evaluate(() => document.querySelector('#lgttDock [data-dock="feed"]').click()); await sleep(1000);
  const h = await p.evaluate(() => document.getElementById('lgtt').dataset.feedMode); check('Home goes back to For You', h === 'fyp', h);
  await u.ctx.close(); summary(); process.exit(0);
})();
