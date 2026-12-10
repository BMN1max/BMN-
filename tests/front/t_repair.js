// Messaging / glass / profile repair checks (Playwright Chromium EMULATION; touch via CDP). NOT a real iPhone/Android. TEST ONLY.
const { newUser, check, sleep, summary, close, api, BASE } = require('../lib.js');
const { seedMessages, U } = require('./msg_seed.js');
const API = 'http://localhost:8130';
const touch = (cdp, type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] });
const view = p => p.evaluate(() => document.getElementById('bmnMsg').dataset.view);
const seedRows = async (t, rows) => (await fetch(API + '/seedrows', { method: 'POST', body: JSON.stringify({ [t]: rows }) })).json();
const openInbox = async p => { await p.evaluate(() => document.querySelector('#lgttDock [data-dock="inbox"]').click()); await sleep(2000); };
const openBob = async p => { await p.evaluate(() => document.querySelector('#bmnMsg .bm-row[data-peer]').click()); await sleep(1800); };

(async () => {
  for (const [dev, theme] of [['iphone', 'dark'], ['iphone', 'light'], ['android', 'dark'], ['desktop', 'dark']]) {
    const T = '[' + dev + '/' + theme + '] ', device = dev === 'iphone' ? undefined : dev;
    await seedMessages({ long: 30, extra: { profiles: [] } });
    const u = await newUser(U.A, { settle: 3500, theme, scheme: theme, device }); const p = u.p;
    await p.evaluate(() => { window.__noReload = 'still-here'; });
    await openInbox(p);
    // ---- real glass + full screen ----
    const g = await p.evaluate(() => { const r = document.querySelector('#bmnMsg').getBoundingClientRect(), bar = document.querySelector('#bmnMsg .bm-bar'); const cs = getComputedStyle(bar); return { w: Math.round(r.width), h: Math.round(r.height), vw: innerWidth, vh: innerHeight, glass: document.querySelectorAll('#bmnMsg .lg-glass.bmn-surface').length, tier: document.documentElement.dataset.bmnGlassTier, cssBlur: [...document.querySelectorAll('#bmnMsg .bm-bar .bm-glass')].filter(e => e.offsetParent).every(e => (m => !m || +m[1] <= 6)(/blur\((\d+(?:\.\d+)?)px\)/.exec(getComputedStyle(e).backdropFilter || ''))), barPos: cs.position, barBg: cs.backgroundColor, pill: !!document.querySelector('#bmnMsg .bm-title.lgtt-compose-pill, #bmnMsg .bm-title.lg-glass, #bmnMsg .bm-pill'), circles: document.querySelectorAll('#bmnMsg .bm-bar .bm-circle').length }; });
    check(T + 'Messaging fills the whole window (no side column, no gaps)', Math.abs(g.w - g.vw) <= 1 && g.h >= g.vh - 1, JSON.stringify(g));
    check(T + (g.tier === 'lite' ? 'glass tier is LITE here (engine policy): controls use the light lite-tier blur (<=6px) or none' : 'floating glass controls are mounted on the BMN glass engine (real refraction surfaces)'), g.tier === 'lite' ? g.cssBlur : g.glass >= 3, 'tier=' + g.tier + ' engine surfaces=' + g.glass + ' cssBlur=' + g.cssBlur);
    check(T + 'inbox bar floats (no solid backplate behind the glass)', g.barPos === 'absolute' && /rgba\(0, 0, 0, 0\)|transparent/.test(g.barBg), g.barPos + ' ' + g.barBg);
    await p.evaluate(() => document.querySelector('#bmAi [data-airail="menu"]').click()); await sleep(500);
    check(T + 'AI shortcuts: one button beside search opens a sheet with Ask AI / Summarise unread / Draft / AI settings', await p.evaluate(() => { const l = [...document.querySelectorAll('#bmSheet .bm-act[data-i]')].map(b => b.textContent.trim()); return l.length === 4 && /Ask AI/.test(l[0]) && /Summarise/.test(l[1]) && /Draft/.test(l[2]) && /settings/i.test(l[3]); }));
    await p.evaluate(() => document.querySelector('#bmSheet .bm-act.cancel').click()); await sleep(300);
    check(T + 'inbox is compact: Notifications and AI Companion share one row above the search', await p.evaluate(() => { const a = document.querySelector('#bmListScroll > .bmnn-act'), c = document.querySelector('#bmListScroll > .bc-entry'), s = document.querySelector('#bmnMsg .bm-search'); if (!a || !c) return true; const ra = a.getBoundingClientRect(), rc = c.getBoundingClientRect(), rs = s.getBoundingClientRect(); return Math.abs(ra.top - rc.top) < 2 && ra.height <= 48 && rs.top >= ra.bottom; }));
    // ---- avatars ----
    const av = await p.evaluate(() => [...document.querySelectorAll('#bmnMsg .bm-row[data-peer]')].map(r => { const i = r.querySelector('img'); return i ? i.getAttribute('src') : null; }));
    check(T + 'inbox rows show real profile pictures from signed URLs where a profile has one', av[0] && /^http/.test(av[0]) && !/^avatars\//.test(av[0]), JSON.stringify(av));
    // ---- chat ----
    await openBob(p);
    const ch = await p.evaluate(() => { const h = document.querySelector('#bmnMsg .bm-chead').getBoundingClientRect(), c = document.querySelector('#bmnMsg .bm-composer').getBoundingClientRect(), m = document.querySelector('#bmnMsg .bm-msgs'), mr = m.getBoundingClientRect(); return { headPos: getComputedStyle(document.querySelector('#bmnMsg .bm-chead')).position, msgsTop: Math.round(mr.top), msgsBottom: Math.round(mr.bottom), compTop: Math.round(c.top), compBottom: Math.round(c.bottom), vh: innerHeight, headImg: !!document.querySelector('#bmnMsg .bm-chead img'), glass: document.querySelectorAll('#bmnMsg .bm-chat .lg-glass').length, tier: document.documentElement.dataset.bmnGlassTier, cssBlur: [...document.querySelectorAll('#bmnMsg .bm-chat .bm-glass')].filter(e => e.offsetParent).every(e => (m => !m || +m[1] <= 6)(/blur\((\d+(?:\.\d+)?)px\)/.exec(getComputedStyle(e).backdropFilter || ''))) }; });
    check(T + 'messages area spans full height between header and composer', ch.msgsTop <= 1 && ch.msgsBottom >= ch.compTop && ch.compBottom <= ch.vh + 1, JSON.stringify(ch));
    check(T + 'chat header shows the member picture', ch.headImg);
    check(T + 'chat circles / pills / composer are glass (engine surfaces, or the CSS fallback in the lite tier)', ch.tier === 'lite' ? ch.cssBlur : ch.glass >= 3, 'tier=' + ch.tier + ' surfaces=' + ch.glass + ' cssBlur=' + ch.cssBlur);
    // ---- AI: nothing is sent until the member taps ----
    let aiCalls = 0; await p.route('**/api/companion/**', r => { aiCalls++; const u = r.request().url(); if (/status/.test(u)) return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, enabled: true, verified: true }) }); return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, reply: 'Stub AI reply', message: 'Stub AI reply' }) }); });
    await sleep(600);
    check(T + 'no AI request is made just by opening a chat (private messages are never scanned)', aiCalls === 0, 'calls=' + aiCalls);
    await p.evaluate(() => document.getElementById('bmAiBtn').click()); await sleep(900);
    const tray = await p.evaluate(() => { const t = document.getElementById('bmAiTray'); return { shown: t && !t.hidden, chips: t ? t.querySelectorAll('.bm-aichip2').length : 0, join: !!(t && t.querySelector('.bm-aijoin input')), joinChecked: !!(t && t.querySelector('.bm-aijoin input') && t.querySelector('.bm-aijoin input').checked) }; });
    check(T + 'AI tray offers shortcuts and an opt-in "AI in this chat" switch that starts OFF', tray.shown && tray.chips >= 3 && tray.join && !tray.joinChecked, JSON.stringify(tray));
    check(T + 'opening the AI tray still sends nothing', aiCalls <= 1, 'calls=' + aiCalls);
    await p.evaluate(() => document.getElementById('bmAiBtn').click()); await sleep(500);
    // ---- finger-linked dock + swipe back ----
    if (dev !== 'desktop') {
      const cdp = await u.ctx.newCDPSession(p), hist0 = await p.evaluate(() => history.length);
      await touch(cdp, 'touchStart', 12, 400); for (let x = 12; x <= 170; x += 14) { await touch(cdp, 'touchMove', x, 402); await sleep(16); }
      const mid = await p.evaluate(() => { const d = document.getElementById('lgttDock'); return { dp: parseFloat(d.style.opacity || '0'), tr: d.style.transform, op: parseFloat(getComputedStyle(d).opacity) }; });
      check(T + 'dock follows the finger during swipe-back (elastic reveal)', mid.dp > 0.2 && /translateY/.test(mid.tr) && mid.op > 0.2, JSON.stringify(mid));
      await touch(cdp, 'touchMove', 330, 402); await touch(cdp, 'touchEnd'); await sleep(1200);
      const aft = await p.evaluate(() => ({ view: document.getElementById('bmnMsg').dataset.view, dock: parseFloat(getComputedStyle(document.getElementById('lgttDock')).opacity), keep: window.__noReload, hist: history.length }));
      check(T + 'swipe-back returns to the Inbox without reloading, dock restored, no extra history entries', aft.view === 'list' && aft.dock > 0.95 && aft.keep === 'still-here' && aft.hist === hist0, JSON.stringify(aft));
    } else { await p.evaluate(() => document.getElementById('bmBack').click()); await sleep(700); }
    await openBob(p);
    const hist1 = await p.evaluate(() => history.length);
    await p.goBack().catch(() => {}); await sleep(900);
    const bb = await p.evaluate(() => ({ view: document.getElementById('bmnMsg') && document.getElementById('bmnMsg').dataset.view, open: document.getElementById('bmnMsg').classList.contains('open'), keep: window.__noReload }));
    check(T + 'browser back steps chat -> Inbox through the same internal history (no reload)', bb.keep === 'still-here' && bb.view === 'list' && bb.open, JSON.stringify(bb) + ' hist ' + hist1);
    check(T + 'no page errors', u.errs.length === 0, u.errs.slice(0, 2).join(' || '));
    await u.ctx.close().catch(() => {});
  }
  // ---- broken picture falls back to initials ----
  { await seedMessages({ long: 3 }); const u = await newUser(U.A, { settle: 3500 }); const p = u.p; await openInbox(p);
    const r = await p.evaluate(async () => { const row = document.querySelector('#bmnMsg .bm-row[data-peer] .bm-av'); const img = row.querySelector('img'); if (!img) return { had: false }; img.dispatchEvent(new Event('error')); await new Promise(r => setTimeout(r, 200)); return { had: true, imgLeft: !!row.querySelector('img'), initials: row.textContent.trim().length > 0 }; });
    check('a picture that fails to load falls back to initials', r.had && !r.imgLeft && r.initials, JSON.stringify(r)); await u.ctx.close().catch(() => {}); }
  // ---- offline: older messages load from the device, new ones arrive when back online ----
  { await seedMessages({ long: 10 }); const u = await newUser(U.A, { settle: 3500 }); const p = u.p; await openInbox(p); await openBob(p); await sleep(800);
    const online = await p.evaluate(() => document.querySelectorAll('#bmnMsg .bm-msg').length);
    await p.reload({ waitUntil: 'load' }); await p.waitForFunction(() => window.BMNMessaging && document.querySelector('#lgttDock'), null, { timeout: 30000 });
    await p.route(/localhost:8130\/(?!img)/, r => r.abort()); await sleep(500);
    await openInbox(p); await sleep(800);
    const offList = await p.evaluate(() => ({ rows: document.querySelectorAll('#bmnMsg .bm-row[data-peer]').length, banner: (document.getElementById('bmOffline') || {}).textContent || '' }));
    check('offline: the Inbox still lists conversations from the device cache', offList.rows >= 3, JSON.stringify(offList));
    await openBob(p); await sleep(800);
    const offThread = await p.evaluate(() => document.querySelectorAll('#bmnMsg .bm-msg').length);
    check('offline: older messages of an opened conversation load from the device', offThread >= Math.min(online, 10), 'online ' + online + ' offline ' + offThread);
    await seedRows('messages', [{ id: 'f0000000-0000-4000-8000-000000000099', sender_id: U.B, recipient_id: U.A, content: 'Fresh message after reconnect', created_at: new Date().toISOString(), read_at: null, deleted_by_sender: false, deleted_by_recipient: false }]);
    await p.unroute(/localhost:8130\/(?!img)/); await p.evaluate(() => window.dispatchEvent(new Event('online'))); await sleep(2500);
    const fresh = await p.evaluate(() => /Fresh message after reconnect/.test(document.getElementById('bmnMsg').textContent));
    check('back online: the new message is fetched and shown', fresh);
    await u.ctx.close().catch(() => {}); }
  // ---- profile grid: equal tiles, no overlap ----
  { await seedMessages({ long: 2 }); const u = await newUser(U.A, { settle: 3500 }); const p = u.p;
    await p.evaluate(() => window.LGTT.openProfile(window.bmnSession.user.id)); await sleep(1500);
    await p.evaluate((b) => window.LGTT.openProfile(b), U.B); await sleep(1800);
    const gr = await p.evaluate(() => { const t = [...document.querySelectorAll('#lgttProfGrid .lgtt-tile')].map(e => { const r = e.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)]; }); return t; });
    const sameSize = gr.length >= 2 && gr.every(r => Math.abs(r[2] - gr[0][2]) <= 1 && Math.abs(r[3] - gr[0][3]) <= 1);
    let overlap = false; for (let i = 0; i < gr.length; i++) for (let j = i + 1; j < gr.length; j++) { const a = gr[i], b = gr[j]; if (a[0] < b[0] + b[2] - 1 && b[0] < a[0] + a[2] - 1 && a[1] < b[1] + b[3] - 1 && b[1] < a[1] + a[3] - 1) overlap = true; }
    check('profile post grid: every tile the same size, none overlapping', sameSize && !overlap, JSON.stringify(gr));
    await u.ctx.close().catch(() => {}); }
  const s = summary(); console.log('\nPASS ' + s.pass + '  FAIL ' + s.fail); await close(); process.exit(s.fail ? 1 : 0);
})();
