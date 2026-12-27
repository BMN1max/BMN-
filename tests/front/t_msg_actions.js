// Message actions on the LIVE (original) messages schema: long-press menu, swipe-to-reply, forward, save, delete, report, reactions, New group.
// Fixture = frontdb.js, which mirrors the live messages table (reply_to_message_id, edited_at; no reply_to_id / M3 RPCs / group tables).
// Playwright Chromium EMULATION (touch via CDP). NOT a real iPhone/Android. TEST ONLY.
const { newUser, check, sleep, summary } = require('../lib.js');
const { seedMessages, U } = require('./msg_seed.js');
const DB = 'http://localhost:8130';
const state = async () => (await fetch(DB + '/state')).json();
const touch = (cdp, type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] });
const mid = (p, txt) => p.evaluate(t => { const own = e => { const c = e.cloneNode(true); c.querySelectorAll('.bm-quote').forEach(q => q.remove()); return c.textContent; }; const el = [...document.querySelectorAll('#bmnMsg .bm-msg[data-id]')].find(e => own(e).includes(t)); if (!el) return null; const b = (el.querySelector('.bm-bub') || el).getBoundingClientRect(); return { id: el.dataset.id, x: Math.round(b.left + b.width / 2), y: Math.round(b.bottom - 9) }; }, txt);
const menu = p => p.evaluate(() => [...document.querySelectorAll('#bmnMsg .bm-ctx-item span')].map(s => s.textContent));
async function openMenu(p, cdp, txt) {
  const pos = await mid(p, txt); if (!pos) return null;
  if (cdp) { await touch(cdp, 'touchStart', pos.x, pos.y); await sleep(620); await touch(cdp, 'touchEnd'); }
  else await p.evaluate(id => document.querySelector('#bmnMsg .bm-msg[data-id="' + id + '"]').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })), pos.id);
  await sleep(450); return pos;
}
const pick = async (p, label) => { await p.evaluate(l => { [...document.querySelectorAll('#bmnMsg .bm-ctx-item')].find(b => b.textContent.trim() === l).click(); }, label); await sleep(500); };
const sheetBtn = async (p, label) => { await p.evaluate(l => { [...document.querySelectorAll('#bmnMsg .bm-sheetbox .bm-act')].find(b => b.textContent.trim() === l).click(); }, label); await sleep(700); };
const msgs = async () => (await state()).tables.messages;
const inThread = (p, t) => p.evaluate(x => { const own = e => { const c = e.cloneNode(true); c.querySelectorAll('.bm-quote').forEach(q => q.remove()); return c.textContent; }; return [...document.querySelectorAll('#bmnMsg .bm-msg[data-id]')].some(e => own(e).includes(x)); }, t);

(async () => {
  for (const dev of ['iphone', 'android', 'desktop']) {
    const T = '[' + dev + '] ', device = dev === 'iphone' ? undefined : dev;
    await seedMessages({ long: 0 });
    const u = await newUser(U.A, { settle: 3500, device }); const p = u.p;
    const cdp = dev === 'desktop' ? null : await u.ctx.newCDPSession(p);
    await p.evaluate(() => { window.__copied = null; try { navigator.clipboard.writeText = t => { window.__copied = t; return Promise.resolve(); }; } catch (_) {} });
    await p.evaluate(() => document.querySelector('#lgttDock [data-dock="inbox"]').click()); await sleep(1800);
    await p.evaluate(() => document.querySelector('#bmnMsg .bm-row[data-peer]').click()); await sleep(1800);   // Bob

    // ---- long-press menu ----
    await openMenu(p, cdp, 'Let me know');
    const m1 = await menu(p);
    const react = await p.evaluate(() => document.querySelectorAll('#bmnMsg .bm-ctx-react button').length);
    check(T + 'long-press on a received message opens the menu with Reply, Copy, Forward, Save, Select, Hide for me, Report', ['Reply', 'Copy', 'Forward', 'Save', 'Select', 'Hide for me', 'Report'].every(x => m1.includes(x)), JSON.stringify(m1));
    check(T + 'the emoji reaction row is there', react === 6, String(react));
    check(T + 'Pin is not offered (needs the M3 update) and no fake Unsend on someone else\'s message', !m1.includes('Pin') && !m1.includes('Unsend for everyone'));

    // ---- copy ----
    await pick(p, 'Copy');
    check(T + 'Copy puts the text on the clipboard', (await p.evaluate(() => window.__copied)) === 'Let me know');

    // ---- reply from the menu ----
    await openMenu(p, cdp, 'Let me know'); await pick(p, 'Reply');
    const rb = await p.evaluate(() => { const r = document.querySelector('#bmnMsg .bm-rbar'); return r ? r.textContent : null; });
    check(T + 'Reply shows "Replying to Bob" above the composer', /Replying to Bob/.test(rb || '') && /Let me know/.test(rb || ''), rb);
    await p.fill('#bmInput', 'Sure, Friday works'); await p.evaluate(() => document.getElementById('bmSend').click()); await sleep(1200);
    let rows = await msgs(); const sent = rows.find(m => m.content === 'Sure, Friday works'), target = rows.find(m => m.content === 'Let me know');
    check(T + 'the reply is stored with the live column reply_to_message_id', sent && target && sent.reply_to_message_id === target.id, JSON.stringify(sent && sent.reply_to_message_id));
    const quote = await p.evaluate(() => { const q = document.querySelector('#bmnMsg .bm-quote'); return q ? q.textContent : null; });
    check(T + 'the quoted message shows inside the reply bubble', /Let me know/.test(quote || ''), quote);

    // ---- swipe to reply (touch devices) ----
    if (cdp) {
      const pos = await mid(p, 'Thanks, posting the next one tonight');
      await touch(cdp, 'touchStart', pos.x - 40, pos.y); for (const dx of [-20, 0, 25, 50, 80]) { await touch(cdp, 'touchMove', pos.x + dx, pos.y); await sleep(16); } await touch(cdp, 'touchEnd'); await sleep(500);
      const sw = await p.evaluate(() => { const r = document.querySelector('#bmnMsg .bm-rbar'); return r ? r.textContent : null; });
      check(T + 'swiping a message to the right starts a reply', /Replying to Bob/.test(sw || '') && /Thanks, posting/.test(sw || ''), sw);
      await p.evaluate(() => { const x = document.querySelector('#bmnMsg .bm-rbar button, #bmnMsg [data-reply-x], #bmnMsg .bm-reply [aria-label]'); if (x) x.click(); }); await sleep(300);
    }

    // ---- forward ----
    await openMenu(p, cdp, 'Want to collab on Friday?'); await pick(p, 'Forward');
    await p.evaluate(() => { const r = [...document.querySelectorAll('#bmnMsg #bmFwdList [data-k]')].find(b => b.textContent.includes('Cara')); r && r.click(); }); await sleep(300);
    await p.evaluate(() => document.getElementById('bmFwdGo').click()); await sleep(1200);
    rows = await msgs();
    check(T + 'Forward sends a copy to the chosen chat as you', rows.some(m => m.sender_id === U.A && m.recipient_id === U.C && m.content === 'Want to collab on Friday?'));

    // ---- save ----
    await openMenu(p, cdp, 'Did you see the new clip?'); await pick(p, 'Save'); await sleep(600);
    rows = await msgs();
    check(T + 'Save keeps a copy in your own saved messages', rows.some(m => m.sender_id === U.A && m.recipient_id === U.A && m.content === 'Did you see the new clip?'));

    // ---- reaction ----
    await openMenu(p, cdp, 'Thanks, posting the next one tonight');
    await p.evaluate(() => document.querySelector('#bmnMsg .bm-ctx-react button').click()); await sleep(900);
    let st = await state();
    check(T + 'a reaction is stored (message_reactions.reaction)', (st.tables.message_reactions || []).some(r => r.user_id === U.A && r.reaction === '\u{1F44D}'), JSON.stringify(st.tables.message_reactions));

    // ---- report ----
    await openMenu(p, cdp, 'Let me know'); await pick(p, 'Report');
    await p.evaluate(() => { [...document.querySelectorAll('#bmnMsg .bm-sheetbox .bm-act')].find(b => /Spam/.test(b.textContent)).click(); }); await sleep(900);
    st = await state(); const rep = (st.tables.content_reports || [])[0];
    check(T + 'Report files a report for the sender with the reason', rep && rep.reporter_id === U.A && rep.reported_user_id === U.B && rep.reason === 'spam', JSON.stringify(rep));

    // ---- hide a received message (this database lets only the sender change a row) ----
    await openMenu(p, cdp, 'Let me know'); await pick(p, 'Hide for me'); await sheetBtn(p, 'Hide');
    rows = await msgs(); const recv = rows.find(m => m.content === 'Let me know');
    check(T + 'Hide for me removes a received message from the chat on this device only', !(await inThread(p, 'Let me know')) && recv && !recv.deleted_by_recipient);

    // ---- edit / unsend / delete my own ----
    await sleep(1500); /* let the thread finish re-laying out after the hidden message leaves, so the long-press lands on the bubble */ await openMenu(p, cdp, 'Sure, Friday works'); const mine = await menu(p);
    check(T + 'my own message offers Edit, Delete for me and Unsend for everyone', ['Edit', 'Delete for me', 'Unsend for everyone', 'Reply', 'Copy', 'Forward'].every(x => mine.includes(x)) && !mine.includes('Report'), JSON.stringify(mine));
    await pick(p, 'Edit'); await p.fill('#bmInput', 'Sure, Friday works for me'); await p.evaluate(() => document.getElementById('bmSend').click()); await sleep(1200);
    rows = await msgs();
    check(T + 'Edit updates the text and edited_at in place', rows.some(m => m.content === 'Sure, Friday works for me' && m.edited_at) && !rows.some(m => m.content === 'Sure, Friday works'));
    await openMenu(p, cdp, 'Yes! The ending is great'); await pick(p, 'Delete for me'); await sheetBtn(p, 'Delete for me');
    rows = await msgs(); const del = rows.find(m => m.content === 'Yes! The ending is great');
    check(T + 'Delete for me on my own message sets deleted_by_sender and removes it from view', del && del.deleted_by_sender === true && !(await inThread(p, 'Yes! The ending is great')));
    await openMenu(p, cdp, 'Sure, Friday works for me'); await pick(p, 'Unsend for everyone'); await sheetBtn(p, 'Unsend for everyone');
    rows = await msgs();
    check(T + 'Unsend for everyone replaces my message with the unsent marker', rows.some(m => m.content === 'bmn-unsent:' && m.sender_id === U.A) && !(await inThread(p, 'Sure, Friday works for me')));

    // ---- hidden stays hidden after reopening ----
    await p.evaluate(() => document.getElementById('bmBack').click()); await sleep(700);
    await p.evaluate(() => document.querySelector('#bmnMsg .bm-row[data-peer]').click()); await sleep(1800);
    check(T + 'a hidden message stays hidden when the chat is reopened', !(await inThread(p, 'Let me know')));

    // ---- New group ----
    await p.evaluate(() => document.getElementById('bmBack').click()); await sleep(700);
    await p.evaluate(() => document.getElementById('bmNew').click()); await sleep(600);
    const ng = await p.evaluate(() => { const b = document.getElementById('bmNewGroup'); if (!b) return null; const r = b.getBoundingClientRect(); return { txt: b.textContent.trim(), h: Math.round(r.height), vis: r.width > 0 }; });
    check(T + 'the New group button is back in the New message sheet', ng && /New group/.test(ng.txt) && ng.vis && ng.h >= 44, JSON.stringify(ng));
    await p.evaluate(() => document.getElementById('bmNewGroup').click()); await sleep(600);
    const gs = await p.evaluate(() => { const b = document.querySelector('#bmnMsg .bm-sheetbox'); return b ? b.textContent : null; });
    check(T + 'without the groups tables it explains the one database update instead of failing silently', /Groups need one database update/.test(gs || '') && /M2_groups\.sql/.test(gs || ''), (gs || '').slice(0, 80));
    check(T + 'no page errors', u.errs.length === 0, JSON.stringify(u.errs.slice(0, 2)));
    await u.ctx.close().catch(() => {});
  }
  const r = summary(); console.log('\n' + (r.fail ? 'FAIL' : 'PASS') + ' ' + r.pass + ' passed, ' + r.fail + ' failed'); process.exit(r.fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
