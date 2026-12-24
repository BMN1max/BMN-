/* "About you" page: opens right after a new account is created, enforces birthday + country + the 13+ rule, saves into the account's own data,
 * can be edited later in Settings > Account > Personal details, and never opens for an old account. Playwright Chromium, fixture backend, mock Supabase auth. TEST ONLY. */
const { newUser, check, sleep, summary } = require('../lib.js');
const { seed, U } = require('./seed.js');
const DEV = process.env.DEVICE || 'iphone', T = DEV + ' ';
const open = p => p.evaluate(() => { const r = document.getElementById('bmnDetails'); return !!r && r.dataset.open === '1' && getComputedStyle(r).display !== 'none'; });
const fill = (p, d, m, y, c) => p.evaluate(a => { const set = (id, v) => { const e = document.querySelector(id); e.value = String(v); e.dispatchEvent(new Event('change', { bubbles: true })); }; set('#bdF', 'Ada'); set('#bdO', 'Grace Lovelace'); set('#bdD', a[0]); set('#bdM', a[1]); set('#bdY', a[2]); set('#bdC', a[3]); }, [d, m, y, c]);
(async () => {
  await seed();
  /* 1. brand-new account */
  let u = await newUser(U.A, { settle: 2500, theme: 'dark', scheme: 'dark', device: DEV, init: 'window.__MOCK_NEW_ACCOUNT=true' }); let p = u.p;
  const errs = []; p.on('pageerror', e => errs.push(String(e).slice(0, 160)));
  await sleep(1500);
  check(T + 'new account: the About-you page opens by itself', await open(p));
  const vis = await p.evaluate(() => { const r = document.getElementById('bmnDetails').getBoundingClientRect(); const top = document.elementFromPoint(r.width / 2, r.height / 2); return { w: Math.round(r.width), h: Math.round(r.height), inside: !!(top && top.closest('#bmnDetails')) }; });
  check(T + 'it covers the whole screen and is on top', vis.inside && vis.w >= 300, JSON.stringify(vis));
  check(T + 'there is no close button during sign-up (it must be answered)', await p.evaluate(() => !document.querySelector('#bmnDetails [data-bd="close"]')));
  await p.evaluate(() => { document.getElementById('bdC').value = ''; document.querySelector('#bmnDetails [data-bd="save"]').click(); }); await sleep(200);   /* the country is pre-filled from the phone language: clear it */
  const e0 = await p.evaluate(() => ({ dob: document.getElementById('bdErrDob').textContent, c: document.getElementById('bdErrCountry').textContent, calls: (window.__updateCalls || []).length, first: document.getElementById('bdErrFirst').textContent }));
  check(T + 'empty first name, birthday and country are asked for and nothing is saved', /first name/i.test(e0.first) && /birthday/i.test(e0.dob) && /country/i.test(e0.c) && e0.calls === 0, JSON.stringify(e0));
  await fill(p, 31, 2, 2000, 'NG'); await p.evaluate(() => document.querySelector('#bmnDetails [data-bd="save"]').click()); await sleep(200);
  check(T + 'a date that does not exist (31 February) is refused', /does not exist/i.test(await p.evaluate(() => document.getElementById('bdErrDob').textContent)));
  const yr = new Date().getFullYear();
  await fill(p, 1, 1, yr - 10, 'NG'); await p.evaluate(() => document.querySelector('#bmnDetails [data-bd="save"]').click()); await sleep(250);
  const under = await p.evaluate(() => ({ txt: document.querySelector('#bmnDetails').textContent, calls: (window.__updateCalls || []).length }));
  check(T + 'under 13: the page says BMN is for 13 and over and nothing is saved', /13 and over/i.test(under.txt) && under.calls === 0, JSON.stringify(under));
  await p.evaluate(() => document.querySelector('#bmnDetails [data-bd="out"]').click()); await sleep(300);
  check(T + 'under 13: OK closes the page (signs out)', !(await open(p)));
  await u.ctx.close();

  /* 2. a valid answer is saved */
  u = await newUser(U.A, { settle: 2500, theme: 'dark', scheme: 'dark', device: DEV, init: 'window.__MOCK_NEW_ACCOUNT=true' }); p = u.p; p.on('pageerror', e => errs.push(String(e).slice(0, 160)));
  await sleep(1500);
  await fill(p, 14, 6, yr - 25, 'NG');
  await p.evaluate(() => { document.getElementById('bdR').value = 'Lagos'; document.querySelector('[data-int="Music"]').click(); document.querySelector('[data-int="Tech"]').click(); document.querySelector('[data-intent="create"]').click(); });
  await p.evaluate(() => document.querySelector('#bmnDetails [data-bd="save"]').click()); await sleep(600);
  const sv = await p.evaluate(() => ({ calls: window.__updateCalls || [], meta: window.bmnSession.user.user_metadata.bmn_details, name: window.bmnSession.user.user_metadata.display_name, open: document.getElementById('bmnDetails').dataset.open }));
  const d = sv.meta || {};
  check(T + 'valid answers are saved once into the account data', sv.calls.length === 1 && d.country === 'NG' && d.region === 'Lagos' && d.dob === (yr - 25) + '-06-14' && d.interests.join() === 'Music,Tech' && d.intent === 'create' && !!d.done && d.first === 'Ada' && d.other === 'Grace Lovelace' && sv.name === 'Ada Grace Lovelace', JSON.stringify(sv));
  check(T + 'the page closes after saving', sv.open !== '1');
  check(T + 'the details stay private: nothing is written to the public profile table', await p.evaluate(() => !(window.__mockStats && window.__mockStats.profileWrites)));
  /* 3. edit in Settings */
  await p.evaluate(() => document.querySelector('[data-act="open-settings"]').click()); await sleep(700);
  await p.evaluate(() => document.querySelector('#lgttSetBody [data-area="account"]').click()); await sleep(500);
  const row = await p.evaluate(() => { const r = [...document.querySelectorAll('#lgttSetBody [data-link]')].find(x => /Personal details/.test(x.textContent)); return r ? r.textContent.replace(/\s+/g, ' ').trim() : null; });
  check(T + 'Settings > Account has a "Personal details" row that shows the saved summary', !!row && /Nigeria/.test(row) && /25 years/.test(row), String(row));
  await p.evaluate(() => [...document.querySelectorAll('#lgttSetBody [data-link]')].find(x => /Personal details/.test(x.textContent)).click()); await sleep(500);
  const ed = await p.evaluate(() => ({ open: document.getElementById('bmnDetails').dataset.open, close: !!document.querySelector('#bmnDetails [data-bd="close"]'), c: document.getElementById('bdC').value, r: document.getElementById('bdR').value, m: document.querySelector('[data-int="Music"]').getAttribute('aria-pressed') }));
  check(T + 'the edit page opens with the saved values and a close button', ed.open === '1' && ed.close && ed.c === 'NG' && ed.r === 'Lagos' && ed.m === 'true', JSON.stringify(ed));
  await p.evaluate(() => { const c = document.getElementById('bdC'); c.value = 'GH'; document.getElementById('bdR').value = 'Accra'; document.querySelector('#bmnDetails [data-bd="save"]').click(); }); await sleep(600);
  const ed2 = await p.evaluate(() => ({ calls: (window.__updateCalls || []).length, c: window.bmnSession.user.user_metadata.bmn_details.country, open: document.getElementById('bmnDetails').dataset.open }));
  check(T + 'edited details are saved and the page closes', ed2.calls === 2 && ed2.c === 'GH' && ed2.open !== '1', JSON.stringify(ed2));
  await u.ctx.close();

  /* 4. an old account is never forced */
  u = await newUser(U.A, { settle: 2500, theme: 'dark', scheme: 'dark', device: DEV }); p = u.p;
  await sleep(1200);
  check(T + 'an existing account is not interrupted', !(await open(p)));
  check(T + 'an existing account shows "Add" in Settings', await p.evaluate(() => window.BMNDetails.summary() === 'Add'));
  await u.ctx.close();
  /* 5. a failed save keeps the page open and says why */
  u = await newUser(U.A, { settle: 2500, theme: 'dark', scheme: 'dark', device: DEV, init: 'window.__MOCK_NEW_ACCOUNT=true;window.__MOCK_UPDATE_FAIL=true' }); p = u.p; await sleep(1500);
  await fill(p, 14, 6, yr - 25, 'NG'); await p.evaluate(() => document.querySelector('#bmnDetails [data-bd="save"]').click()); await sleep(500);
  const bad = await p.evaluate(() => ({ open: document.getElementById('bmnDetails').dataset.open, err: document.getElementById('bdErrAll').textContent, dis: document.querySelector('#bmnDetails [data-bd="save"]').disabled }));
  check(T + 'a failed save keeps the page open, shows the reason and lets you retry', bad.open === '1' && /could not save/i.test(bad.err) && !bad.dis, JSON.stringify(bad));
  await u.ctx.close();
  check(T + 'no script errors', errs.length === 0, JSON.stringify(errs));
  const r = summary(); console.log('RESULT', JSON.stringify(r)); process.exit(r.fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
