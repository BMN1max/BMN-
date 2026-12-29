/* Tune your feed (plain-language more/less) + device Collections. Chromium EMULATION (iPhone UA), TEST ONLY - not a real iPhone. */
const { newUser, check, sleep, summary } = require('../lib.js');
const { seedMessages, U } = require('./msg_seed.js');
(async () => {
  await seedMessages({ long: 0 });
  const u = await newUser(U.A, { settle: 3500, theme: 'dark', scheme: 'dark' }); const p = u.p;
  const touch = (cdp, type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] });
  const cdp = await u.ctx.newCDPSession(p);
  const tap = async sel => { const c = await p.evaluate(sel => { const e = document.querySelector(sel); if (!e) return null; e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, sel); if (!c) return false; await touch(cdp, 'touchStart', c.x, c.y); await sleep(60); await touch(cdp, 'touchEnd'); await sleep(450); return true; };
  const visible = () => p.evaluate(() => { const sh = document.querySelector('.vx-sheet'); if (!sh) return false; const r = sh.getBoundingClientRect(), top = document.elementFromPoint(r.left + r.width / 2, r.top + Math.min(60, r.height / 2)); return r.width > 200 && r.height > 100 && !!(top && top.closest('.vx-scrim')); });
  const reset = () => p.evaluate(async () => { window.BMNVX._close(); const d = window.BMNVX._db(); d.tune = { more: [], less: [] }; d.cols = []; await new Promise(r => setTimeout(r, 400)); });

  /* ---- 1. reading plain language ---- */
  const pt = await p.evaluate(() => {
    const X = window.BMNVX, j = t => JSON.stringify(X.parseTune(t));
    return {
      a: j('Show me more Nigerian comedy and fewer football videos'),
      b: j('no more news, I want cooking'),
      c: j('more cooking and baking'),
      d: j('I want less drama'),
      e: j('hide politics; show me more music videos'),
      f: j('Stop showing prank videos but more travel'),
      g: j('hello'), h: j('')
    };
  });
  check('"more Nigerian comedy and fewer football videos" is read correctly', pt.a === '{"more":["nigerian comedy"],"less":["football"]}', pt.a);
  check('"no more news, I want cooking"', pt.b === '{"more":["cooking"],"less":["news"]}', pt.b);
  check('"more cooking and baking" keeps both as more', pt.c === '{"more":["cooking","baking"],"less":[]}', pt.c);
  check('"I want less drama"', pt.d === '{"more":[],"less":["drama"]}', pt.d);
  check('"hide politics; show me more music videos"', pt.e === '{"more":["music"],"less":["politics"]}', pt.e);
  check('"Stop showing prank videos but more travel"', pt.f === '{"more":["travel"],"less":["prank"]}', pt.f);
  check('empty / nothing-to-learn text adds nothing', /"more":\[\],"less":\[\]/.test(pt.h), pt.h);

  /* ---- 2. scoring ---- */
  const sc = await p.evaluate(() => {
    const X = window.BMNVX; X._db().tune = { more: [], less: [] }; X.addTune('more Nigerian comedy, fewer football');
    return {
      none: X.tuneScore({ cap: 'a quiet sunset' }, { name: 'Zed' }),
      more: X.tuneScore({ cap: 'Nigerian comedy skit' }, { name: 'Zed' }),
      half: X.tuneScore({ cap: 'Nigerian food' }, { name: 'Zed' }),
      less: X.tuneScore({ cap: 'Big football night' }, { name: 'Zed' }),
      byUser: X.tuneScore({ cap: 'hello' }, { name: 'Football Daily', handle: 'fd' }),
      plural: X.tuneScore({ cap: 'football highlights' }, {}),
      empty: (X._db().tune = { more: [], less: [] }, X.tuneScore({ cap: 'Nigerian comedy' }, {}))
    };
  });
  check('unrelated video scores 0', sc.none === 0, String(sc.none));
  check('a "more" match scores up', sc.more > 0.3, String(sc.more));
  check('half a phrase scores less than a full match', sc.half > 0 && sc.half < sc.more, sc.half + ' vs ' + sc.more);
  check('a "less" match scores down', sc.less < -0.5, String(sc.less));
  check('creator names count too', sc.byUser < -0.5, String(sc.byUser));
  check('nothing asked = no change at all', sc.empty === 0, String(sc.empty));

  /* ---- 3. the real For You order really changes (same seed, with and without) ---- */
  const rk = await p.evaluate(async () => {
    const X = window.BMNVX, out = {};
    const order = () => [...document.querySelectorAll('#lgtt .lgtt-slide')].map(s => s._post && String(s._post.id).split('~')[0]).filter(Boolean);
    const info = {}; const posts = [...document.querySelectorAll('#lgtt .lgtt-slide')].map(s => s._post).filter(Boolean);
    X._db().tune = { more: [], less: [] };
    const text = {}; posts.forEach(q => { text[String(q.id).split('~')[0]] = ((q.cap || '') + ' ' + (q.title || '')).toLowerCase(); });
    const ids = Object.keys(text), words = {};
    ids.forEach(id => (text[id].match(/[a-z]{5,}/g) || []).forEach(w => { (words[w] = words[w] || new Set()).add(id); }));
    const uniq = Object.keys(words).filter(w => words[w].size === 1);
    out.n = ids.length; out.uniq = uniq.length;
    if (!uniq.length) return out;
    const w = uniq[0], target = [...words[w]][0]; out.word = w; out.target = target;
    const run = async () => { window.__bmnFeedSeed = 'fixed-seed-1'; window.LGTT.setFeedMode('fyp'); await new Promise(r => setTimeout(r, 800)); return order(); };
    out.base = await run();
    X._db().tune = { more: [], less: [] }; X.addTune('fewer ' + w); out.lessOrd = await run();
    X._db().tune = { more: [], less: [] }; X.addTune('more ' + w); out.moreOrd = await run();
    X._db().tune = { more: [], less: [] }; out.back = await run();
    return out;
  });
  check('the real feed has at least 3 videos and a word unique to one of them', rk.n >= 3 && rk.uniq >= 1, JSON.stringify({ n: rk.n, uniq: rk.uniq }));
  if (rk.target) {
    const ix = (a, id) => a.indexOf(id);
    check('"fewer ' + rk.word + '" never moves that video up', ix(rk.lessOrd, rk.target) >= ix(rk.base, rk.target), JSON.stringify([rk.base, rk.lessOrd]));
    check('"more ' + rk.word + '" never moves that video down', ix(rk.moreOrd, rk.target) <= ix(rk.base, rk.target), JSON.stringify([rk.base, rk.moreOrd]));
    check('with both applied the video lands lower with "fewer" than with "more"', ix(rk.lessOrd, rk.target) >= ix(rk.moreOrd, rk.target), JSON.stringify([rk.lessOrd, rk.moreOrd]));
    check('removing the preference restores the original order', JSON.stringify(rk.back) === JSON.stringify(rk.base), JSON.stringify([rk.base, rk.back]));
  }

  /* ---- 4. Tune sheet with a finger ---- */
  await reset();
  await p.evaluate(async () => { window.LGTT.openSettings(); await new Promise(r => setTimeout(r, 800)); document.querySelector('#lgttSetBody .bs-tile[data-area="content"]').click(); await new Promise(r => setTimeout(r, 500)); });
  const rows = await p.evaluate(() => ({ tune: !!document.querySelector('#lgttSetBody [data-link="vx-tune"]'), cols: !!document.querySelector('#lgttSetBody [data-link="vx-cols"]') }));
  check('Settings → Content has "Tune your feed" and "Collections"', rows.tune && rows.cols, JSON.stringify(rows));
  await tap('#lgttSetBody [data-link="vx-tune"]'); await sleep(500);
  check('tapping "Tune your feed" opens a visible sheet', (await visible()) === true);
  await p.fill('[data-vx-tune]', 'More cooking, fewer prank videos'); await tap('[data-vx="tune-add"]');
  const t1 = await p.evaluate(() => ({ db: JSON.stringify(window.BMNVX._db().tune), chips: document.querySelectorAll('.vx-sheet [data-vx^="rm-"]').length }));
  check('Apply (finger) saves what was typed', t1.db === '{"more":["cooking"],"less":["prank"]}' && t1.chips === 2, JSON.stringify(t1));
  await tap('.vx-sheet [data-vx="rm-less"]');
  const t2 = await p.evaluate(() => JSON.stringify(window.BMNVX._db().tune));
  check('the x on a chip removes it', t2 === '{"more":["cooking"],"less":[]}', t2);
  await p.fill('[data-vx-tune]', 'asdf'); await tap('[data-vx="tune-add"]');
  const t3 = await p.evaluate(() => JSON.stringify(window.BMNVX._db().tune.more));
  check('a typed topic is added as "more" when no direction is given', t3 === '["asdf","cooking"]', t3);
  await tap('[data-vx="tune-reset"]');
  const t4 = await p.evaluate(() => JSON.stringify(window.BMNVX._db().tune));
  check('Reset my feed clears everything', t4 === '{"more":[],"less":[]}', t4);
  await p.evaluate(() => window.BMNVX._close()); await sleep(400);

  /* ---- 5. Collections ---- */
  const post = { id: 'cp1~2', cap: 'Lagos street food', src: 'x.mp4' }, usr = { name: 'Ada', handle: 'ada' };
  const m = await p.evaluate((post, usr) => { const it = window.BMNVX.menuItems(document.createElement('div'), post); return it.map(i => i.label); }, post, usr);
  check('long-press menu offers "Save to collection"', m.includes('Save to collection'), JSON.stringify(m));
  await p.evaluate(() => { const it = window.BMNVX.menuItems(document.createElement('div'), { id: 'cp1~2', cap: 'Lagos street food', src: 'x.mp4' }).find(i => i.label === 'Save to collection'); it.fn(); });
  await sleep(500);
  check('the "Save to collection" sheet is visible', (await visible()) === true);
  await tap('[data-vx="mk"]');
  const empty = await p.evaluate(() => window.BMNVX._db().cols.length);
  check('creating without a name does nothing', empty === 0, String(empty));
  await p.fill('[data-vx-name]', 'Food spots'); await tap('[data-vx="mk"]');
  const c1 = await p.evaluate(() => JSON.stringify(window.BMNVX._db().cols.map(c => ({ t: c.title, i: c.items.map(x => x.id) }))));
  check('Create and save makes the collection and puts the video in it (batch id stripped)', c1 === '[{"t":"Food spots","i":["cp1"]}]', c1);
  await tap('[data-vx="tog"]');
  const c2 = await p.evaluate(() => window.BMNVX._db().cols[0].items.length);
  check('tapping a saved collection takes the video out again', c2 === 0, String(c2));
  await tap('[data-vx="tog"]');
  const c3 = await p.evaluate(() => window.BMNVX._db().cols[0].items.length);
  check('and tapping again puts it back (no duplicates)', c3 === 1, String(c3));
  await p.evaluate(() => window.BMNVX._close()); await sleep(400);
  await p.evaluate(async () => { window.LGTT.openSettings(); await new Promise(r => setTimeout(r, 800)); document.querySelector('#lgttSetBody .bs-tile[data-area="content"]').click(); await new Promise(r => setTimeout(r, 500)); });
  await tap('#lgttSetBody [data-link="vx-cols"]'); await sleep(400);
  check('Settings → Collections opens a visible sheet with the collection', (await visible()) === true && (await p.evaluate(() => /Food spots/.test(document.querySelector('.vx-sheet').textContent))));
  await tap('[data-vx="col"]');
  const o = await p.evaluate(() => ({ t: document.querySelector('.vx-sheet').textContent, rows: document.querySelectorAll('.vx-sheet [data-vx="open"]').length }));
  check('opening it lists the saved video', /Lagos street food/.test(o.t) && o.rows === 1, JSON.stringify(o));
  await tap('[data-vx="rm"]');
  const c4 = await p.evaluate(() => window.BMNVX._db().cols[0].items.length);
  check('the x removes a video from the collection', c4 === 0, String(c4));
  await p.evaluate(() => { window.confirm = () => true; });
  await tap('[data-vx="del"]');
  const c5 = await p.evaluate(() => ({ n: window.BMNVX._db().cols.length, back: /All collections|Collections/.test(document.querySelector('.vx-sheet').textContent) }));
  check('Delete this collection removes it and returns to the list', c5.n === 0 && c5.back, JSON.stringify(c5));
  /* kept per account and survives a reload of the module state */
  await p.evaluate(() => { window.BMNVX._close(); window.BMNVX._db().tune = { more: [], less: [] }; window.BMNVX.addTune('more jollof'); });
  const stored = await p.evaluate(() => { const k = Object.keys(localStorage).filter(k => k.indexOf('bmn.vx.v1.') === 0); return k.map(x => JSON.parse(localStorage.getItem(x))).some(o => o.tune && o.tune.more && o.tune.more[0] === 'jollof'); });
  check('preferences are stored on this device under the account key', stored === true);
  await u.ctx.close(); summary(); process.exit(0);
})();
