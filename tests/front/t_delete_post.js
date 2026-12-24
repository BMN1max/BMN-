/* The author can delete their own post (Share sheet + long-press menu); nobody else sees a Delete button. Chromium emulation, fixture backend. */
const { newUser, check, sleep, summary } = require('../lib.js');
const { seed, U, P } = require('./seed.js');
const DEV = process.env.DEVICE || 'iphone', T = DEV + ' ';
(async () => {
  await seed(); const errs = [];
  const u = await newUser(U.B, { settle: 3200, theme: 'dark', scheme: 'dark', device: DEV }), p = u.p; p.on('pageerror', e => errs.push(String(e).slice(0, 160)));
  await sleep(800);
  const owner = () => p.evaluate(() => { const s = document.querySelector('#lgtt .lgtt-slide.is-active'); return s && s._post ? s._post.u : null; });
  for (let i = 0; i < 8 && (await owner()) !== 'bmn'; i++) { await p.keyboard.press('ArrowDown'); await sleep(900); }
  check(T + 'D0: reached one of my own videos in the feed (the app calls me \'bmn\')', (await owner()) === 'bmn');
  const openShare = async () => { await p.evaluate(() => document.querySelector('#lgtt .lgtt-slide.is-active [data-act="share"]').click()); await sleep(900); };
  await openShare();
  check(T + 'D1: my own video\'s Share sheet has a Delete post button', await p.evaluate(() => !!document.querySelector('#lgttShareActions [data-sa="delete"]')));
  await p.evaluate(() => document.querySelector('#lgttShare [data-close], #lgttShare .lgtt-sheet-x') && 0);
  await p.evaluate(() => document.querySelector('#lgttShareActions [data-sa="delete"]').click()); await sleep(700);
  const conf = await p.evaluate(() => ({ t: (document.getElementById('lgttConfirmT') || {}).textContent, ok: (document.getElementById('lgttConfirmOk') || {}).textContent }));
  check(T + 'D2: it asks before deleting', /Delete this video/.test(conf.t) && conf.ok === 'Delete', JSON.stringify(conf));
  const idBefore = await p.evaluate(() => document.querySelector('#lgtt .lgtt-slide.is-active')._post.id);
  await p.evaluate(() => document.getElementById('lgttConfirmOk').click()); await sleep(1500);
  const rows = await p.evaluate(async id => { const r = await window.bmnSupabase.from('posts').select('id').eq('id', id); return r.data || []; }, String(idBefore).replace(/^.*?([0-9a-f]{8}-[0-9a-f-]{27}).*$/i, '$1'));
  check(T + 'D3: the post row is really deleted from the database', rows.length === 0, JSON.stringify(rows));
  const still = await p.evaluate(id => [...document.querySelectorAll('#lgtt .lgtt-slide')].some(s => s._post && s._post.id === id), idBefore);
  check(T + 'D4: the video is gone from the feed', !still, JSON.stringify(await p.evaluate(() => [...document.querySelectorAll('#lgtt .lgtt-slide')].map(s => s._post && s._post.id))) + ' deleted=' + idBefore);
  // someone else's video: no delete button
  for (let i = 0; i < 8 && (await owner()) === 'bmn'; i++) { await p.keyboard.press('ArrowDown'); await sleep(900); }
  if ((await owner()) && (await owner()) !== 'bmn') { await openShare(); check(T + 'D5: another member\'s video has no Delete button', await p.evaluate(() => !document.querySelector('#lgttShareActions [data-sa="delete"]'))); }
  check(T + 'D6: no page errors', errs.length === 0, errs.join(' | '));
  await u.ctx.close(); summary(); process.exit(0);
})();
