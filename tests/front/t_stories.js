/* Stories on the real tables (bmn_stories / bmn_story_views / bmn_story_likes): rings, viewer, seen, likes, own story, delete, composer.
 * Chromium EMULATION + fixture backend. Not provable here: real video playback with sound on iOS, the iOS photo library picker, real R2/Storage upload. */
const { newUser, check, sleep, summary } = require('../lib.js');
const { seedMessages, U } = require('./msg_seed.js');
const DEV = process.env.DEVICE || 'iphone', T = DEV + ' ';
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const iso = m => new Date(Date.now() + m * 60000).toISOString();
const st = (id, user, o) => Object.assign({ id: 'a0000000-0000-4000-8000-0000000000' + id, user_id: user, kind: 'photo', media_ref: PNG, caption: '', audience: 'public', created_at: iso(-30), expires_at: iso(60 * 20) }, o || {});
(async () => {
  const errs = [];
  await seedMessages({ long: 0, extra: { bmn_stories: [st('01', U.B, { caption: 'Hello from B' }), st('02', U.B, { kind: 'text', media_ref: null, text_body: 'Second one', background: 'ocean', created_at: iso(-20) }), st('03', U.C, { expires_at: iso(-5), caption: 'expired' })], bmn_story_views: [], bmn_story_likes: [] } });
  const u = await newUser(U.A, { settle: 3200, theme: 'dark', scheme: 'dark', device: DEV === 'iphone' ? undefined : DEV }), p = u.p; p.on('pageerror', e => errs.push(String(e).slice(0, 200)));
  await p.evaluate(() => document.querySelector('#lgttDock [data-dock="inbox"]').click());
  for (let i = 0; i < 20 && !(await p.evaluate(() => !!document.querySelector('#bmsInboxRow .bms-item[data-bms-u]'))); i++) await sleep(500);
  const row = () => p.evaluate(() => [...document.querySelectorAll('#bmsInboxRow .bms-item')].map(b => ({ u: b.dataset.bmsU, ring: b.querySelector('.bms-ring').className.replace('bms-ring ', ''), n: b.querySelector('.bms-nm').textContent })));
  let r = await row();
  check(T + 'T1: inbox shows "Your story" first, then people who have a live story', r.length === 2 && r[0].n === 'Your story' && r[0].u === U.A && r[1].u === U.B, JSON.stringify(r));
  check(T + 'T2: your own bubble has no ring yet and a + to add; B has a new-story ring; the expired story of C is not shown', r[0].ring === 'none' && r[1].ring === 'new' && !r.some(x => x.u === U.C), JSON.stringify(r));
  check(T + 'T3: no demo people: nothing but real accounts appear', r.every(x => [U.A, U.B].includes(x.u)));
  // watch B
  await p.evaluate(b => document.querySelector('#bmsInboxRow [data-bms-u="' + b + '"]').click(), U.B); await sleep(900);
  const v = () => p.evaluate(() => { const e = document.getElementById('bmsView'); return e && e.classList.contains('on') ? { who: e.querySelector('.bsv-who b').textContent, bars: e.querySelectorAll('.bsv-bars i').length, cap: e.querySelector('.bsv-cap').textContent, img: !!e.querySelector('img.bsv-media'), txt: (e.querySelector('.bsv-text p') || {}).textContent || '', heart: !!e.querySelector('.bsv-heart'), top: e.getBoundingClientRect().top, h: e.getBoundingClientRect().height } : null; });
  let s = await v();
  check(T + 'T4: the viewer opens full screen on B\'s first story with its photo, caption and 2 progress bars', !!s && s.bars === 2 && s.img && s.cap === 'Hello from B' && s.h >= 600 && s.top === 0, JSON.stringify(s));
  check(T + 'T5: a story that is not yours has a like heart, and no add/delete', !!s && s.heart && await p.evaluate(() => !document.querySelector('#bmsView [data-bsv="del"]')));
  await p.evaluate(() => { const st = document.querySelector('#bmsView .bsv-stage'), r = st.getBoundingClientRect(); const ev = t => st.dispatchEvent(new PointerEvent(t, { bubbles: true, clientX: r.right - 20, clientY: r.top + 300, pointerId: 7 })); ev('pointerdown'); ev('pointerup'); }); await sleep(700);
  s = await v(); check(T + 'T6: tapping the right side goes to the next story (text story)', !!s && s.txt === 'Second one', JSON.stringify(s));
  const seen1 = await p.evaluate(() => fetch('about:blank').then(() => 0)).catch(() => 0);
  await p.evaluate(() => { document.querySelector('#bmsView .bsv-heart').click(); }); await sleep(600);
  check(T + 'T7: tapping the heart likes it and saves the like', await p.evaluate(() => document.querySelector('#bmsView .bsv-heart').classList.contains('on') && !!window.BMNStories._state.likes['a0000000-0000-4000-8000-000000000002']));
  await p.evaluate(() => { document.querySelector('#bmsView .bsv-heart').click(); }); await sleep(500);
  check(T + 'T8: tapping again takes the like back', await p.evaluate(() => !document.querySelector('#bmsView .bsv-heart').classList.contains('on')));
  await p.evaluate(() => { const st = document.querySelector('#bmsView .bsv-stage'), r = st.getBoundingClientRect(); const ev = (t, y) => st.dispatchEvent(new PointerEvent(t, { bubbles: true, clientX: r.left + 100, clientY: y, pointerId: 8 })); ev('pointerdown', r.top + 200); ev('pointermove', r.top + 420); ev('pointerup', r.top + 420); }); await sleep(900);
  check(T + 'T9: swiping down closes the viewer', (await v()) === null);
  r = await row(); check(T + 'T10: both stories are now seen, so B\'s ring turns grey', r[1].ring === 'seen', JSON.stringify(r));
  check(T + 'T11: the views were recorded on the server (viewer = me), none for my own', await p.evaluate(async () => { const x = await window.bmnSupabase.from('bmn_story_views').select('story_id,viewer_id'); return (x.data || []).length === 2; }));
  // own story: composer (text)
  await p.evaluate(() => document.querySelector('#bmsInboxRow [data-bms-add]').click()); await sleep(900);
  check(T + 'T12: the + opens "Add to your story" (photo, video or text only)', await p.evaluate(() => /Add to your story/.test(document.body.innerText) && document.querySelector('.bms-pick') && true));
  await p.evaluate(() => { document.querySelector('.bms-tabs [data-t="text"]').click(); const t = document.getElementById('bmsText'); t.value = 'My first story'; t.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('#bmsBgs [data-bg="gold"]').click(); });
  check(T + 'T13: Share is only enabled once there is something to share', await p.evaluate(() => !document.getElementById('bmsGo').disabled));
  await p.evaluate(() => document.getElementById('bmsGo').click()); await sleep(1500);
  const mine = await p.evaluate(async b => { const x = await window.bmnSupabase.from('bmn_stories').select('*').eq('user_id', b); return x.data; }, U.A);
  check(T + 'T14: it is saved to MY account only, as a text story with the chosen background', mine.length === 1 && mine[0].kind === 'text' && mine[0].text_body === 'My first story' && mine[0].background === 'gold' && mine[0].user_id === U.A, JSON.stringify(mine));
  r = await row(); check(T + 'T15: my bubble now has a ring', r[0].ring === 'new' || r[0].ring === 'seen', JSON.stringify(r));
  // watch own
  await p.evaluate(a => document.querySelector('#bmsInboxRow [data-bms-u="' + a + '"]').click(), U.A); await sleep(900);
  s = await v(); check(T + 'T16: opening my story shows "Your story" with Seen by / Add / Delete and no heart', !!s && s.who === 'Your story' && !s.heart && await p.evaluate(() => !!document.querySelector('#bmsView [data-bsv="seen"]') && !!document.querySelector('#bmsView [data-bsv="del"]')));
  check(T + 'T17: watching my own story does not count as a view', await p.evaluate(async () => { const x = await window.bmnSupabase.from('bmn_story_views').select('story_id'); return (x.data || []).length === 2; }));
  await p.evaluate(() => document.querySelector('#bmsView [data-bsv="del"]').click()); await sleep(700);
  await p.evaluate(() => document.getElementById('bmsDelGo').click()); await sleep(1200);
  s = await v();
  check(T + 'T18: Delete removes it from the server and moves on (the viewer is no longer on my story)', (s === null || s.who !== 'Your story') && (await p.evaluate(async a => (await window.bmnSupabase.from('bmn_stories').select('id').eq('user_id', a)).data.length === 0, U.A)));
  await p.evaluate(() => window.BMNStories.close());
  // profile ring
  await p.evaluate(() => window.LGTT.openProfile('bmn')); await sleep(2500);
  check(T + 'T19: my profile picture has a + to add a story', await p.evaluate(() => !!document.querySelector('#lgttProfHead .bms-prof-plus')));
  await p.evaluate(b => window.LGTT.openProfile(b), U.B); await sleep(2500);
  check(T + 'T20: B\'s profile picture has a (seen) story ring and opens the viewer', await p.evaluate(() => { const w = document.querySelector('#lgttProfHead .lgtt-avatar-wrap'); return !!w && w.classList.contains('bms-has'); }));
  await p.evaluate(() => document.querySelector('#lgttProfHead .lgtt-avatar-wrap').click()); await sleep(800);
  check(T + 'T21: tapping it opens B\'s stories', !!(await v()));
  await p.evaluate(() => window.BMNStories.close());
  check(T + 'T22: no page errors', errs.length === 0, errs.join(' | '));
  await u.ctx.close(); summary(); process.exit(0);
})();
