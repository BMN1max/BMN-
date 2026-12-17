/* Guided tours: Chromium EMULATION only. TEST ONLY. DEVICE=iphone|android|desktop */
const { newUser, check, sleep, summary, U } = require('../lib.js');
const { seed } = require('./seed.js');
const DEV = process.env.DEVICE || 'iphone', T = DEV + ' ';
(async () => {
  await seed();
  const u = await newUser(U.A, { settle: 3500, theme: 'dark', scheme: 'dark', device: DEV, tour: true }); const p = u.p;
  await p.mouse.click(2, 2).catch(() => { });
  const state = () => p.evaluate(() => { const r = document.getElementById('bmnTour'); if (!r) return null; const c = r.querySelector('.bt-card'), s = r.querySelector('.bt-spot'); const cr = c.getBoundingClientRect(); return { title: (r.querySelector('h3') || {}).textContent, side: c.dataset.side, card: { x: cr.x, y: cr.y, w: cr.width, h: cr.height }, spot: s.getBoundingClientRect().toJSON(), vw: innerWidth, vh: innerHeight, btns: [...r.querySelectorAll('button')].map(b => b.dataset.t) }; });
  const tap = a => p.evaluate(a => { const b = document.querySelector('#bmnTour button[data-t="' + a + '"]'); b && b.click(); }, a);

  check(T + 'T1: BMNTour is loaded', await p.evaluate(() => !!window.BMNTour && BMNTour.steps.length >= 8 && BMNTour.tips.length >= 6));
  // T2: the welcome tour starts by itself on the first visit
  await p.evaluate(() => { try { localStorage.removeItem('bmn-tour-v1'); } catch (_) { } });
  await p.evaluate(() => BMNTour.reset()); await sleep(3500);
  let s = await state();
  check(T + 'T2: the welcome tour opens by itself on the feed', !!s && /Welcome/.test(s.title || ''), JSON.stringify(s && s.title));
  check(T + 'T2b: the first card is centred and fully on screen', !!s && s.card.x >= 0 && s.card.y >= 0 && s.card.x + s.card.w <= s.vw && s.card.y + s.card.h <= s.vh);
  check(T + 'T2c: the app underneath cannot be scrolled or tapped (overlay covers the screen)', await p.evaluate(() => { const r = document.getElementById('bmnTour').getBoundingClientRect(); return r.width >= innerWidth - 1 && r.height >= innerHeight - 1 && document.elementFromPoint(innerWidth / 2, innerHeight / 2).closest('#bmnTour') != null; }));

  // T3: walk through every step with Next; each card stays on screen; arrow side is valid; spotlight surrounds its target
  const seen = [s.title]; let okPos = true, bad = '';
  for (let i = 0; i < 14; i++) {
    const b = (await state()); if (!b) break;
    if (!b.btns.includes('next')) break;
    await tap('next'); await sleep(700);
    const n = await state(); if (!n) break; seen.push(n.title);
    if (!(n.card.x >= -1 && n.card.y >= -1 && n.card.x + n.card.w <= n.vw + 1 && n.card.y + n.card.h <= n.vh + 1)) { okPos = false; bad += n.title + ' ' + JSON.stringify(n.card) + '; '; }
  }
  check(T + 'T3: Next walks through the feed buttons and the dock', seen.includes('Like, comment, save') && seen.includes('Share and download') && seen.includes('Discover') && seen.includes('Create') && seen.includes('Inbox') && seen.includes('Profile'), seen.join(' > '));
  check(T + 'T3b: every card stays fully on screen', okPos, bad);
  s = await state();
  check(T + 'T3c: the last step offers Done', !!s && s.btns.includes('skip') && !s.btns.includes('next'), JSON.stringify(s && s.btns));
  await tap('skip'); await sleep(600);
  check(T + 'T4: finishing closes the tour and remembers it', !(await state()) && await p.evaluate(() => !!BMNTour.seen().welcome));

  // T5: it does not come back after a reload
  await p.reload({ waitUntil: 'load' }).catch(() => { }); await sleep(6000);
  check(T + 'T5: the welcome tour is not shown again', !(await state()) || !/Welcome/.test((await state()).title || ''));

  // T6: Skip works on a fresh start, and Back goes to the previous card
  await p.evaluate(() => BMNTour.replay()); await sleep(2500);
  s = await state(); check(T + 'T6: replay (the Settings "Show the app guide again") opens the tour', !!s && /Welcome/.test(s.title || ''), JSON.stringify(s && s.title));
  await tap('next'); await sleep(500); await tap('next'); await sleep(500);
  await tap('back'); await sleep(500); s = await state();
  check(T + 'T6b: Back returns to the previous card', !!s && /Swipe up/.test(s.title || ''), JSON.stringify(s && s.title));
  await p.keyboard.press('Escape'); await sleep(500);
  check(T + 'T6c: Escape / Skip closes it', !(await state()));

  // T7: a step whose target is missing is skipped, not faked: hide the share button and walk
  await p.evaluate(() => BMNTour.reset()); await p.evaluate(() => BMNTour.start()); await sleep(600);
  await p.evaluate(() => { document.querySelectorAll('#lgtt .lgtt-slide.is-active [data-act="repost"]').forEach(b => b.style.display = 'none'); });
  const titles = [];
  for (let i = 0; i < 12; i++) { const b = await state(); if (!b) break; titles.push(b.title); if (!b.btns.includes('next')) break; await tap('next'); await sleep(500); }
  check(T + 'T7: a hidden Repost button is skipped, not pointed at', !titles.includes('Repost to your profile') && titles.includes('Share and download'), titles.join(' > '));
  await tap('skip'); await sleep(400);
  await p.evaluate(() => { document.querySelectorAll('#lgtt .lgtt-slide.is-active [data-act="repost"]').forEach(b => b.style.display = ''); });

  // T8: translated: Spanish text appears in the card, and a spotlight step shows an arrow towards the dock
  await p.evaluate(() => { BMNI18n.set('es'); BMNTour.start(); }); await sleep(800);
  s = await state(); check(T + 'T8: the card is translated (Spanish)', !!s && /Te damos la bienvenida/.test(s.title || ''), JSON.stringify(s && s.title));
  await p.evaluate(() => BMNI18n.set('en')); await sleep(400);
  s = await state(); check(T + 'T8b: switching language while the tour is open re-draws it in English', !!s && /Welcome/.test(s.title || ''), JSON.stringify(s && s.title));
  for (let i = 0; i < 6; i++) { await tap('next'); await sleep(500); }
  s = await state();
  check(T + 'T8c: a dock step points at the dock with an arrow (card above it)', !!s && /Discover|Create|Inbox|Profile/.test(s.title || '') && s.side === 'top', JSON.stringify(s && { t: s.title, side: s.side }));
  check(T + 'T8d: the spotlight sits on the dock button', !!s && s.spot.width > 20 && s.spot.top > s.vh * 0.6, JSON.stringify(s && s.spot));
  await tap('skip'); await sleep(400);

  // T9: one-time tips: Settings area tip appears once, then never again
  await p.evaluate(() => { BMNTour.reset(); const o = BMNTour.seen(); });
  await p.evaluate(() => { try { const o = JSON.parse(localStorage.getItem('bmn-tour-v1') || '{}'); o.welcome = 1; localStorage.setItem('bmn-tour-v1', JSON.stringify(o)); } catch (_) { } });
  await p.reload({ waitUntil: 'load' }).catch(() => { }); await sleep(3500);
  await p.evaluate(() => LGTT.openSettings()); await sleep(3500);
  s = await state(); check(T + 'T9: the Settings tip appears the first time Settings opens', !!s && /Settings/.test(s.title || ''), JSON.stringify(s && s.title));
  await tap('skip'); await sleep(500);
  await p.evaluate(() => LGTT.closeAll()); await sleep(600); await p.evaluate(() => LGTT.openSettings()); await sleep(4500);
  check(T + 'T9b: and not a second time', !(await state()));
  check(T + 'T9c: Settings has a "Show the app guide again" row', await p.evaluate(() => { const t = document.querySelector('[data-area="app"]'); t && t.click(); return true; }) && (await sleep(600), await p.evaluate(() => !!document.querySelector('[data-link="guides"]'))));

  const bad2 = (u.errs || []).filter(e => !/403|Failed to load resource|net::ERR|jsdelivr|unpkg/i.test(String(e)));
  check(T + 'T10: no page errors', bad2.length === 0, bad2.slice(0, 3).join(' | '));
  const r = summary(); console.log(JSON.stringify(r)); process.exit(r.fail ? 1 : 0);
})().catch(e => { console.error('CRASH', e); process.exit(2); });
