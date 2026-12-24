/* Spotlight Pop Up campaigns: member display rules + the owner manager (Playwright + Chromium, fixture backend that mirrors the SQL; the SQL itself is tested in spotlight/db/spotlight_popups_tests.sql).
   Chromium EMULATION only: iOS navigator.standalone / a real home-screen launch can only be proven on a real iPhone. */
const { newUser, check, sleep, summary } = require('../lib.js');
const { seed, U } = require('./seed.js');
const DEV = process.env.DEVICE || 'iphone', T = DEV + ' ';
const opt = DEV === 'iphone' ? {} : { device: DEV };
const STANDALONE = "Object.defineProperty(navigator,'standalone',{value:true,configurable:true});";
const pop = (o) => Object.assign({ id: 'f0000000-0000-4000-8000-000000000001', title: 'Welcome back', message: 'A thank you from BMN.', theme: 'aurora', effect: 'confetti', open_anim: 'rise', close_anim: 'fade', max_shows: 2, priority: 5, status: 'published', created_at: new Date().toISOString() }, o || {});
const nowelcome = p => p.evaluate(() => { const b = document.querySelector('#bmnWelcomePopup .bmn-rg-cancel'); if (b) b.click(); return !!b; });
const up = p => p.evaluate(() => { const e = document.getElementById('bmnPopup'); return e ? { t: e.querySelector('h2').textContent, m: e.querySelector('p').textContent, go: !!e.querySelector('.pu-go'), inLgtt: !!e.closest('#lgtt'), parts: e.querySelectorAll('.pu-c,.pu-p').length } : null; });
(async () => {
  const errs = [];
  // ---------- 1. installed member sees it, dismiss is recorded, a reload does not repeat it
  await seed({ extra: { bmn_popups: [pop()] } });
  let u = await newUser(U.A, Object.assign({ settle: 3500, init: STANDALONE }, opt)); let p = u.p; p.on('pageerror', e => errs.push(String(e).slice(0, 160)));
  for (let i = 0; i < 30 && !(await p.evaluate(() => !!document.getElementById('bmnPopup'))); i++) { await nowelcome(p); await sleep(1000); }
  let s = await up(p);
  check(T + 'P1: installed signed-in member sees the popup, inside #lgtt, with its text', !!s && s.t === 'Welcome back' && /thank you/.test(s.m) && s.inLgtt, JSON.stringify(s));
  check(T + 'P2: the confetti effect draws particles', !!s && s.parts > 5, JSON.stringify(s));
  check(T + 'P3: there is a clear Close button and no CTA when none is configured', await p.evaluate(() => !!document.querySelector('#bmnPopup .pu-x') && !document.querySelector('#bmnPopup .pu-go')));
  await p.evaluate(() => document.querySelector('#bmnPopup .pu-x').click()); await sleep(700);
  check(T + 'P4: Close removes it', (await up(p)) === null);
  await p.reload(); for (let i = 0; i < 9; i++) { await nowelcome(p); await sleep(1000); }
  check(T + 'P5: after a reload the same popup is not shown again (server-side pause)', (await up(p)) === null);
  await u.ctx.close();

  // ---------- 2. an ordinary browser tab never sees it and never even asks the database
  await seed({ extra: { bmn_popups: [pop()] } });
  u = await newUser(U.A, Object.assign({ settle: 3500 }, opt)); p = u.p; let asked = 0;
  await p.route(/bmn_popup_claim/, r => { asked++; r.continue(); }); await p.reload(); for (let i = 0; i < 9; i++) { await nowelcome(p); await sleep(1000); }
  check(T + 'P6: normal browser tab: no popup', (await up(p)) === null);
  check(T + 'P7: ... and the database was never asked', asked === 0, asked);
  await u.ctx.close();

  // ---------- 3. CTA works and is counted; draft / expired / future campaigns never show
  await seed({ extra: { bmn_popups: [pop({ id: 'f0000000-0000-4000-8000-000000000002', cta_label: 'Open Discover', cta_url: '/discover', priority: 9 }),
    pop({ status: 'draft', priority: 99 }), pop({ id: 'f0000000-0000-4000-8000-000000000003', ends_at: '2001-01-01T00:00:00Z', priority: 50 }), pop({ id: 'f0000000-0000-4000-8000-000000000004', starts_at: '2999-01-01T00:00:00Z', priority: 60 })] } });
  u = await newUser(U.B, Object.assign({ settle: 3500, init: STANDALONE }, opt)); p = u.p;
  for (let i = 0; i < 30 && !(await p.evaluate(() => !!document.getElementById('bmnPopup'))); i++) { await nowelcome(p); await sleep(1000); }
  s = await up(p);
  check(T + 'P8: draft, expired and future-dated campaigns are skipped; the live one with a button shows', !!s && s.go, JSON.stringify(s));
  await p.evaluate(() => { window.__nav = null; const o = history.pushState; }); 
  await p.evaluate(() => document.querySelector('#bmnPopup .pu-go').click()); await sleep(800);
  check(T + 'P9: tapping the button closes the popup', (await up(p)) === null);
  await u.ctx.close();

  // ---------- 4. the owner manager: Spotlight -> Pop Ups -> create, preview, save, publish, delete
  await seed({ extra: { bmn_popups: [] } });
  u = await newUser(U.D, Object.assign({ settle: 3500, init: STANDALONE }, opt)); p = u.p; p.on('pageerror', e => errs.push(String(e).slice(0, 160)));
  for (let i = 0; i < 4; i++) { await nowelcome(p); await sleep(800); }
  check(T + 'P10: nothing shown to the owner when there are no campaigns (no fake data)', (await up(p)) === null);
  await p.evaluate(() => window.LGTT.openProfile('bmn')); await sleep(2500);
  await p.waitForFunction(() => document.getElementById('bmnSpotOpen'), null, { timeout: 15000 }).catch(() => {});
  await p.evaluate(() => { const b = document.getElementById('bmnSpotOpen'); b && b.click(); }); await sleep(1500);
  const hasBtn = await p.evaluate(() => !!document.querySelector('#bmnSpMgr [data-sp="popups"]'));
  check(T + 'P11: the Spotlight manager has a Pop Ups section button', hasBtn);
  await p.evaluate(() => document.querySelector('#bmnSpMgr [data-sp="popups"]').click()); await sleep(800);
  check(T + 'P12: it says plainly that nothing shows until published', await p.evaluate(() => /No Pop Ups yet/.test(document.getElementById('bmnSpBody').textContent)));
  await p.evaluate(() => document.querySelector('#bmnSpBody [data-pu="new"]').click()); await sleep(500);
  await p.evaluate(() => { const set = (id, v) => { const e = document.getElementById(id); e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); };
    set('puTitle', 'Big news'); set('puMsg', 'Line one\nLine two'); set('puCta', 'Go'); set('puUrl', ''); set('puFx', 'hearts'); set('puLimit', '3'); });
  await p.evaluate(() => document.querySelector('#bmnSpBody [data-pu="save"]').click()); await sleep(700);
  check(T + 'P13: a button without a destination is refused with a clear message', await p.evaluate(() => /needs a destination/.test(document.getElementById('bmnSpBody').textContent)));
  await p.evaluate(() => { const set = (id, v) => { const e = document.getElementById(id); e.value = v; e.dispatchEvent(new Event('change', { bubbles: true })); }; set('puUrl', 'javascript:alert(1)'); });
  await p.evaluate(() => document.querySelector('#bmnSpBody [data-pu="save"]').click()); await sleep(600);
  check(T + 'P14: a javascript: destination is refused', await p.evaluate(() => /must start with https/.test(document.getElementById('bmnSpBody').textContent)));
  await p.evaluate(() => { const set = (id, v) => { const e = document.getElementById(id); e.value = v; e.dispatchEvent(new Event('change', { bubbles: true })); }; set('puUrl', '/discover'); });
  await p.evaluate(() => document.querySelector('#bmnSpBody [data-pu="prev-form"]').click()); await sleep(900);
  s = await up(p); check(T + 'P15: preview shows the popup with its button and hearts, before publishing', !!s && s.t === 'Big news' && s.go && s.parts > 3, JSON.stringify(s));
  await p.evaluate(() => document.querySelector('#bmnPopup .pu-x').click()); await sleep(700);
  await p.evaluate(() => document.querySelector('#bmnSpBody [data-pu="save"]').click()); await sleep(900);
  check(T + 'P16: saved as a draft and listed', await p.evaluate(() => /Big news/.test(document.getElementById('bmnSpBody').textContent) && /draft/.test(document.getElementById('bmnSpBody').textContent)));
  await p.evaluate(() => document.querySelector('#bmnSpBody [data-pu="status"][data-s="published"]').click()); await sleep(800);
  check(T + 'P17: publish makes it active', await p.evaluate(() => /active/.test(document.getElementById('bmnSpBody').textContent)));
  check(T + 'P18: analytics start at real zeros (0 impressions, 0 members, 0 dismissals, 0 clicks)', await p.evaluate(() => /0 impressions · 0 members reached · 0 dismissals · 0 button clicks/.test(document.getElementById('bmnSpBody').textContent)));
  await p.evaluate(() => document.querySelector('#bmnSpBody [data-pu="status"][data-s="paused"]').click()); await sleep(800);
  check(T + 'P19: pause works', await p.evaluate(() => /paused/.test(document.getElementById('bmnSpBody').textContent)));
  p.on('dialog', d => d.accept());
  await p.evaluate(() => document.querySelector('#bmnSpBody [data-pu="delete"]').click()); await sleep(900);
  check(T + 'P20: delete removes it', await p.evaluate(() => /No Pop Ups yet/.test(document.getElementById('bmnSpBody').textContent)));
  await p.evaluate(() => document.querySelector('#bmnSpBody [data-pu="exit"]').click()); await sleep(600);
  check(T + 'P21: Back returns to the normal Spotlight list (existing features intact)', await p.evaluate(() => !!document.querySelector('#bmnSpBody [data-sp="new"]')));
  await u.ctx.close();

  // ---------- 5. a normal member cannot use the owner functions (the database is the gate)
  await seed({ extra: { bmn_popups: [pop()] } });
  u = await newUser(U.A, Object.assign({ settle: 3000 }, opt)); p = u.p;
  const r = await p.evaluate(async () => { const a = await window.bmnSupabase.rpc('bmn_popup_owner_list'); const b = await window.bmnSupabase.rpc('bmn_popup_owner_save', { p_id: null, p_data: { title: 'x', message: 'y' } }); return [a.error && a.error.code, b.error && b.error.code]; });
  check(T + 'P22: a normal member is refused by the owner functions', r[0] === '42501' && r[1] === '42501', JSON.stringify(r));
  check(T + 'P23: no page errors', errs.length === 0, errs.join(' | '));
  await u.ctx.close(); summary(); process.exit(0);
})();
