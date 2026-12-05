/* AI Companion screen (bmn-companion.js). The API is a stand-in served by Playwright route interception: it proves the screen's
   behaviour (states, request shapes, safety), NOT that a real AI provider works. Run: node t10_companion.js */
const L = require('./lib.js');
const { check } = L;
const SHOTS = process.env.SHOTS || '/tmp/claude-0/audit/';
function fakeApi(opts = {}) {
  const st = { enabled: true, configured: true, eligible: true, romantic: false, convs: [], msgs: {}, persona: null, reqs: [], failNext: null, n: 0 };
  Object.assign(st, opts);
  const j = (route, code, body) => route.fulfill({ status: code, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }, body: JSON.stringify(body) });
  st.handler = async (route) => {
    const r = route.request(), u = new URL(r.url()), path = u.pathname.replace(/^.*\/api\/companion/, '') || '/', m = r.method();
    if (m === 'OPTIONS') return j(route, 204, {});
    const body = r.postData() ? JSON.parse(r.postData()) : null;
    st.reqs.push({ m, path, q: u.search, body, auth: r.headers().authorization });
    if (st.failNext && path === st.failNext.path) { const f = st.failNext; if (!f.keep) st.failNext = null; return j(route, f.code, f.body); }
    if (path === '/status' && st.enabled && !st.eligible) return j(route, 200, { enabled: true, eligible: false, owner: false });   // like the server: an unverified member learns nothing more
    if (path !== '/status' && !st.eligible) return j(route, 403, { error: 'not_eligible', message: 'The AI Companion is available to members whose 18+ status has been verified by BMN.' });
    if (path === '/status') return j(route, 200, { enabled: st.enabled, eligible: true, configured: st.configured, romantic_enabled: st.romantic, limits: { max_message_chars: 4000, per_minute: 12, daily_tokens: 50000, daily_requests: 200 }, usage: st.enabled ? { requests_used: 0 } : null });
    if (path === '/profile' && m === 'GET') return j(route, 200, { persona: st.persona, romantic_available: st.romantic });
    if (path === '/profile' && m === 'PUT') { st.persona = body.persona; return j(route, 200, { persona: st.persona, romantic_available: st.romantic }); }
    if (path === '/conversations' && m === 'GET') return j(route, 200, { conversations: st.convs.slice().reverse(), has_more: false });
    if (path.startsWith('/conversations/') && m === 'DELETE') { const id = path.split('/')[2]; st.convs = st.convs.filter(c => c.id !== id); return j(route, 200, { deleted: true }); }
    if (path === '/history') { const id = u.searchParams.get('conversation_id'); return j(route, 200, { messages: st.msgs[id] || [], has_more: false }); }
    if (path === '/chat') {
      let c = body.conversation_id && st.convs.find(x => x.id === body.conversation_id);
      if (!c) { c = { id: '00000000-0000-4000-8000-' + String(++st.n).padStart(12, '0'), title: body.message.slice(0, 40), updated_at: new Date().toISOString() }; st.convs.push(c); st.msgs[c.id] = []; }
      const now = new Date().toISOString();
      const um = { id: 'u' + st.n + st.msgs[c.id].length, role: 'user', content: body.message, created_at: now }, am = { id: 'a' + st.n + st.msgs[c.id].length, role: 'assistant', content: st.reply || ('Reply to: ' + body.message), created_at: now };
      st.msgs[c.id].push(um, am);
      return j(route, 200, { conversation: c, user_message: um, message: am, truncated: false, usage: { requests_used: 1 }, ai: true });
    }
    return j(route, 404, { error: 'not_found', message: 'nope' });
  };
  return st;
}
async function setup(uid, opts, api) {
  const u = await L.newUser(uid, opts);
  await u.p.route(/\/api\/companion/, api.handler);
  return u;
}
const openInboxSafe = async (u) => { await L.openInbox(u); await u.p.waitForSelector('.bc-entry', { timeout: 4000 }); };
const txt = (p, s) => p.evaluate((s) => { const e = document.querySelector(s); return e ? e.innerText : null; }, s);
const vis = (p, s) => p.evaluate((s) => { const e = document.querySelector(s); if (!e) return false; const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 0 && r.height > 0 && cs.display !== 'none' && cs.visibility !== 'hidden'; }, s);
const type = async (p, t) => { await p.fill('#bmnCompanion textarea', t); };
const nbub = (p) => p.evaluate(() => document.querySelectorAll('#bmnCompanion .bc-bubble').length);

(async () => {
  // ---------- 0. member who is NOT a verified adult (server says eligible:false): honest state, no composer, nothing but /status requested
  {
    const api = fakeApi({ eligible: false });
    const u = await setup(L.U.A, {}, api); const p = u.p;
    await openInboxSafe(u); await p.waitForTimeout(500);
    check('ineligible: entry row says verified adults only', /verified adults only/.test(await txt(p, '.bc-entry small')), await txt(p, '.bc-entry small'));
    await p.click('.bc-entry'); await p.waitForSelector('#bmnCompanion.open'); await p.waitForTimeout(400);
    check('ineligible: screen explains the companion is for verified adults', /verified adults/.test(await txt(p, '#bmnCompanion .bc-state h2') || ''));
    check('ineligible: no composer and no message bubbles', !(await vis(p, '#bmnCompanion .bc-composer')) && (await nbub(p)) === 0);
    await p.click('#bmnCompanion .bc-circle[aria-label="Companion settings"]'); await p.waitForTimeout(200);
    check('ineligible: settings show the same explanation, no form', !(await vis(p, '#bmnCompanion form.bc-set')) && /verified adults/.test(await txt(p, '#bmnCompanion .bc-state h2') || ''));
    check('ineligible: only /status was requested (no chat, history, profile, conversations)', api.reqs.every(r => r.path === '/status') && api.reqs.length >= 1, JSON.stringify(api.reqs.map(r => r.path)));
    check('ineligible: no page errors', u.errs.length === 0, u.errs.slice(0, 2).join(' || '));
    await u.ctx.close();
  }
  // ---------- 0b. eligibility revoked while the chat is open: the next send shows the explanation and no stray bubbles remain
  {
    const api = fakeApi({});
    const u = await setup(L.U.A, {}, api); const p = u.p;
    await openInboxSafe(u); await p.click('.bc-entry'); await p.waitForSelector('#bmnCompanion .bc-composer'); await p.waitForTimeout(300);
    api.eligible = false;
    await type(p, 'hello'); await p.click('#bmnCompanion .bc-send'); await p.waitForTimeout(500);
    check('revoked: next send shows the verified-adults explanation and hides the composer', /verified adults/.test(await txt(p, '#bmnCompanion .bc-state h2') || '') && !(await vis(p, '#bmnCompanion .bc-composer')));
    check('revoked: the unsent message is not left as a bubble', (await nbub(p)) === 0);
    await u.ctx.close();
  }
  // ---------- 1. companion OFF (the default): honest unavailable state, no composer, no chat/profile requests
  {
    const api = fakeApi({ enabled: false, configured: false });
    const u = await setup(L.U.A, {}, api); const p = u.p;
    await openInboxSafe(u);
    await p.waitForTimeout(500);
    check('off: entry row is in Messages and says it is not available yet', /not available yet/.test(await txt(p, '.bc-entry small')), await txt(p, '.bc-entry small'));
    check('off: entry row sits right after Notifications', await p.evaluate(() => { const n = document.querySelector('.bmnn-act'), e = document.querySelector('.bc-entry'); return !n || n.nextElementSibling === e; }));
    await p.click('.bc-entry'); await p.waitForSelector('#bmnCompanion.open'); await p.waitForTimeout(400);
    check('off: screen says it is not available yet', /isn.t available yet/.test(await txt(p, '#bmnCompanion .bc-state h2') || ''));
    check('off: no composer is shown', !(await vis(p, '#bmnCompanion .bc-composer')));
    check('off: no fake conversation or message bubbles', (await nbub(p)) === 0);
    await p.click('#bmnCompanion .bc-circle[aria-label="Companion settings"]'); await p.waitForTimeout(200);
    check('off: settings explain they are not available (no form)', !(await vis(p, '#bmnCompanion form.bc-set')));
    check('off: only /status was requested (no chat, history, profile)', api.reqs.every(r => r.path === '/status') && api.reqs.length >= 1, JSON.stringify(api.reqs.map(r => r.path)));
    check('off: requests carry the member token', api.reqs.every(r => r.auth === 'Bearer test-token'));
    await p.keyboard.press('Escape'); await p.waitForTimeout(150);
    check('off: Escape steps back to chat view, second Escape closes', (await p.evaluate(() => document.getElementById('bmnCompanion').dataset.view)) === 'chat');
    await p.keyboard.press('Escape'); await p.waitForTimeout(250);
    check('off: closed and Messages is still open underneath', !(await vis(p, '#bmnCompanion')) && (await vis(p, '#bmnMsg')));
    check('off: no page errors', u.errs.length === 0, u.errs.slice(0, 2).join(' || '));
    await u.ctx.close();
  }
  // ---------- 2. signed out: no requests at all
  {
    const api = fakeApi();
    const u = await setup(null, {}, api); const p = u.p;
    await p.evaluate(() => window.BMNCompanion.open()); await p.waitForTimeout(600);
    check('signed out: sign-in message, no composer', /Sign in/.test(await txt(p, '#bmnCompanion .bc-state h2') || '') && !(await vis(p, '#bmnCompanion .bc-composer')));
    check('signed out: no request reached the API', api.reqs.length === 0);
    await u.ctx.close();
  }
  // ---------- 3. companion ON (stand-in API): full flow
  {
    const api = fakeApi();
    const u = await setup(L.U.A, {}, api); const p = u.p;
    await openInboxSafe(u); await p.click('.bc-entry'); await p.waitForSelector('#bmnCompanion .bc-composer:not([hidden])', { timeout: 4000 });
    check('on: empty state invites a first message and says it is an AI', /Say hi to BMN Companion/.test(await txt(p, '#bmnCompanion .bc-state h2')) && /AI companion/.test(await txt(p, '#bmnCompanion .bc-state p')));
    check('on: header labels it AI, not a person', /not a person/.test(await txt(p, '#bmnCompanion .bc-title small')));
    check('on: send disabled while empty', await p.evaluate(() => document.querySelector('#bmnCompanion .bc-send').disabled));
    await type(p, 'Hello there'); await p.press('#bmnCompanion textarea', 'Enter').catch(() => {});
    await p.click('#bmnCompanion .bc-send'); await p.waitForFunction(() => document.querySelectorAll('#bmnCompanion .bc-row.ai .bc-bubble').length === 1, null, { timeout: 4000 });
    let chat = api.reqs.filter(r => r.path === '/chat'); 
    check('on: first message starts a new chat (no conversation_id) and sends only the message', chat.length === 1 && chat[0].body.conversation_id === undefined && chat[0].body.message === 'Hello there' && !('persona' in chat[0].body), JSON.stringify(chat[0] && chat[0].body));
    check('on: reply is shown with an AI tag', /Reply to: Hello there/.test(await txt(p, '#bmnCompanion .bc-row.ai .bc-bubble')) && (await p.evaluate(() => !!document.querySelector('#bmnCompanion .bc-row.ai .bc-tag'))));
    check('on: header takes the chat title', /Hello there/.test(await txt(p, '#bmnCompanion .bc-title h1')));
    await type(p, 'And again'); await p.click('#bmnCompanion .bc-send'); await p.waitForFunction(() => document.querySelectorAll('#bmnCompanion .bc-bubble').length === 4, null, { timeout: 4000 });
    chat = api.reqs.filter(r => r.path === '/chat');
    check('on: second message continues the same chat', chat[1].body.conversation_id === api.convs[0].id);
    await p.click('#bmnCompanion .bc-circle[aria-label="New chat"]'); await p.waitForTimeout(200);
    check('on: New chat clears the screen to the empty state', (await nbub(p)) === 0 && /Say hi/.test(await txt(p, '#bmnCompanion .bc-state h2')));
    await type(p, 'Second topic'); await p.click('#bmnCompanion .bc-send'); await p.waitForFunction(() => document.querySelectorAll('#bmnCompanion .bc-bubble').length === 2, null, { timeout: 4000 });
    check('on: new chat sends no conversation_id and creates a second chat', api.reqs.filter(r => r.path === '/chat')[2].body.conversation_id === undefined && api.convs.length === 2);
    await p.click('#bmnCompanion .bc-circle[aria-label="Chat history"]'); await p.waitForSelector('#bmnCompanion .bc-conv', { timeout: 3000 });
    check('history: lists both chats, newest first', (await p.evaluate(() => [...document.querySelectorAll('#bmnCompanion .bc-conv strong')].map(e => e.textContent))).join('|') === 'Second topic|Hello there');
    await p.screenshot({ path: SHOTS + 'c_history.png' });
    await p.click('#bmnCompanion .bc-conv:nth-child(2) .bc-conv-main'); await p.waitForFunction(() => document.querySelectorAll('#bmnCompanion .bc-bubble').length === 4, null, { timeout: 3000 });
    check('history: opening a chat loads its own messages', /Hello there/.test(await txt(p, '#bmnCompanion .bc-bubble')) && api.reqs.some(r => r.path === '/history' && r.q.includes('conversation_id=' + api.convs[0].id)));
    await p.click('#bmnCompanion .bc-circle[aria-label="Chat history"]'); await p.waitForSelector('#bmnCompanion .bc-conv');
    await p.click('#bmnCompanion .bc-conv:nth-child(1) .bc-conv-del'); await p.waitForSelector('#bmnCompanion .bc-sheetbox');
    check('history: delete asks for confirmation first', api.reqs.every(r => r.m !== 'DELETE') && /permanently deleted/.test(await txt(p, '#bmnCompanion .bc-sheetbox')));
    await p.click('#bmnCompanion .bc-sheetrow .bc-btn:first-child'); await p.waitForTimeout(150);
    check('history: Cancel keeps the chat', api.convs.length === 2 && (await p.evaluate(() => document.querySelectorAll('#bmnCompanion .bc-conv').length)) === 2);
    await p.click('#bmnCompanion .bc-conv:nth-child(1) .bc-conv-del'); await p.click('#bmnCompanion .bc-sheetrow .bc-danger'); await p.waitForFunction(() => document.querySelectorAll('#bmnCompanion .bc-conv').length === 1, null, { timeout: 3000 });
    check('history: confirmed delete removes it', api.convs.length === 1 && api.reqs.some(r => r.m === 'DELETE'));
    await p.click('#bmnCompanion .bc-conv-del'); await p.click('#bmnCompanion .bc-danger'); await p.waitForSelector('#bmnCompanion .bc-state', { timeout: 3000 });
    check('history: empty state after the last chat is deleted', /No chats yet/.test(await txt(p, '#bmnCompanion .bc-state h2')));
    // settings (the header shows only Back + title + New chat in History; Settings is reached from the chat view)
    check('history: header shows only the controls that apply (no history/settings buttons on this screen)', !(await vis(p, '#bmnCompanion .bc-circle[aria-label="Companion settings"]')) && !(await vis(p, '#bmnCompanion .bc-circle[aria-label="Chat history"]')));
    await p.click('#bmnCompanion .bc-circle[aria-label="Back to chat"]'); await p.waitForTimeout(150);
    await p.click('#bmnCompanion .bc-circle[aria-label="Companion settings"]'); await p.waitForSelector('#bmnCompanion form.bc-set');
    check('settings: romantic styles are hidden while the owner switch is off', !/Girlfriend|Boyfriend/.test(await txt(p, '#bmnCompanion .bc-set')) && !(await p.evaluate(() => [...document.querySelectorAll('#bmnCompanion .bc-chip')].some(c => /Romantic/.test(c.textContent)))));
    await p.fill('#bmnCompanion .bc-set input[maxlength="30"]', 'Mira');
    await p.click('#bmnCompanion .bc-opt:nth-child(2)'); await p.click('#bmnCompanion .bc-chip:nth-child(1)'); await p.screenshot({ path: SHOTS + 'c_settings.png', fullPage: false });
    await p.click('#bmnCompanion .bc-primary'); await p.waitForFunction(() => /Saved/.test((document.querySelector('#bmnCompanion .bc-savemsg') || {}).textContent || ''), null, { timeout: 3000 });
    check('settings: saved through PUT /profile with the chosen values', api.persona && api.persona.companion_name === 'Mira' && api.persona.relationship === 'best_friend' && api.persona.traits[0] === 'funny' && !('adult_confirmed' in api.persona), JSON.stringify(api.persona));
    await p.click('#bmnCompanion .bc-circle[aria-label="Back to chat"]'); await p.waitForTimeout(150);
    check('settings: companion name now shows in the empty state', /Say hi to Mira/.test(await txt(p, '#bmnCompanion .bc-state h2') || ''));
    check('on: no page errors', u.errs.length === 0, u.errs.slice(0, 2).join(' || '));
    await u.ctx.close();
  }
  // ---------- 4. errors
  {
    const api = fakeApi();
    const u = await setup(L.U.A, {}, api); const p = u.p;
    await p.evaluate(() => window.BMNCompanion.open()); await p.waitForSelector('#bmnCompanion .bc-composer:not([hidden])', { timeout: 4000 });
    api.failNext = { path: '/chat', code: 502, body: { error: 'provider_error', message: 'The companion could not answer right now. Please try again.' } };
    await type(p, 'hi'); await p.click('#bmnCompanion .bc-send'); await p.waitForSelector('#bmnCompanion .bc-banner:not([hidden])', { timeout: 3000 });
    check('error 502: banner with Retry; the message stays on screen marked not sent', /could not answer/.test(await txt(p, '#bmnCompanion .bc-banner')) && /Not sent/.test(await txt(p, '#bmnCompanion .bc-msgs')) && (await vis(p, '#bmnCompanion .bc-retry')));
    await p.click('#bmnCompanion .bc-retry'); await p.waitForFunction(() => document.querySelectorAll('#bmnCompanion .bc-row.ai .bc-bubble').length === 1, null, { timeout: 3000 });
    check('error 502: Retry resends the same text once and succeeds without duplicating it', api.reqs.filter(r => r.path === '/chat').length === 2 && (await p.evaluate(() => document.querySelectorAll('#bmnCompanion .bc-row.me').length)) === 1);
    api.failNext = { path: '/chat', code: 429, body: { error: 'daily_limit', message: "You've reached today's chat limit. It resets at midnight UTC." } };
    await type(p, 'more'); await p.click('#bmnCompanion .bc-send'); await p.waitForSelector('#bmnCompanion .bc-banner:not([hidden])');
    check('error 429 daily limit: clear message, no Retry button, text returned to the box', /today.s chat limit/.test(await txt(p, '#bmnCompanion .bc-banner')) && !(await vis(p, '#bmnCompanion .bc-retry')) && (await p.inputValue('#bmnCompanion textarea')) === 'more');
    api.failNext = { path: '/chat', code: 400, body: { error: 'invalid_request', message: 'Write a message first.', field: 'message' } };
    await p.click('#bmnCompanion .bc-send'); await p.waitForTimeout(500);
    check('error 400: shown and nothing is lost', /Write a message first/.test(await txt(p, '#bmnCompanion .bc-banner')) && (await p.inputValue('#bmnCompanion textarea')) === 'more');
    await p.evaluate(() => document.querySelector('#bmnCompanion .bc-x').click());
    api.failNext = { path: '/chat', code: 503, body: { error: 'disabled', message: 'The companion is not available yet.' } };
    await p.click('#bmnCompanion .bc-send'); await p.waitForSelector('#bmnCompanion .bc-state', { timeout: 3000 });
    check('error 503 disabled mid-chat: falls back to the unavailable state, composer hidden', /isn.t available yet/.test(await txt(p, '#bmnCompanion .bc-state h2')) && !(await vis(p, '#bmnCompanion .bc-composer')));
    await u.ctx.close();
  }
  // ---------- 5. unexpected / hostile content is never treated as markup; a reply without ai:true is refused
  {
    const api = fakeApi({ reply: '<img src=x onerror="window.__pwn=1"><b>bold</b> & <script>window.__pwn=2</script>' });
    const u = await setup(L.U.A, {}, api); const p = u.p;
    await p.evaluate(() => window.BMNCompanion.open()); await p.waitForSelector('#bmnCompanion .bc-composer:not([hidden])');
    await type(p, 'x'); await p.click('#bmnCompanion .bc-send'); await p.waitForFunction(() => document.querySelector('#bmnCompanion .bc-row.ai .bc-bubble'), null, { timeout: 3000 });
    check('safety: reply HTML is shown as plain text, nothing executes', (await p.evaluate(() => !window.__pwn && !document.querySelector('#bmnCompanion .bc-bubble img, #bmnCompanion .bc-bubble b, #bmnCompanion .bc-bubble script'))) && /<img/.test(await txt(p, '#bmnCompanion .bc-row.ai .bc-bubble')));
    await u.ctx.close();
    const api2 = fakeApi(); const orig = api2.handler;
    api2.handler = async (route) => { if (route.request().url().includes('/chat')) return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ message: { role: 'assistant', content: 'canned reply' } }) }); return orig(route); };
    const u2 = await setup(L.U.A, {}, api2);
    await u2.p.evaluate(() => window.BMNCompanion.open()); await u2.p.waitForSelector('#bmnCompanion .bc-composer:not([hidden])');
    await type(u2.p, 'x'); await u2.p.click('#bmnCompanion .bc-send'); await u2.p.waitForSelector('#bmnCompanion .bc-banner:not([hidden])', { timeout: 3000 });
    check('safety: a response not marked ai:true is not displayed as an AI reply', (await u2.p.evaluate(() => document.querySelectorAll('#bmnCompanion .bc-row.ai .bc-bubble').length)) === 0);
    await u2.ctx.close();
  }
  // ---------- 6. layout on iPhone / Android / desktop; romantic option appears only when the owner enables it
  for (const dev of ['iphone', 'android', 'desktop']) {
    const api = fakeApi({ romantic: dev === 'desktop' });
    const u = await setup(L.U.A, { device: dev === 'iphone' ? undefined : dev }, api); const p = u.p;
    await p.evaluate(() => window.BMNCompanion.open()); await p.waitForSelector('#bmnCompanion .bc-composer:not([hidden])');
    for (let i = 0; i < 6; i++) { await type(p, 'A fairly long message number ' + i + ' to fill the screen and check wrapping behaviour on narrow phones'); await p.click('#bmnCompanion .bc-send'); await p.waitForFunction((n) => document.querySelectorAll('#bmnCompanion .bc-bubble').length === n, (i + 1) * 2, { timeout: 4000 }); }
    const g = await p.evaluate(() => { const r = document.getElementById('bmnCompanion'); const c = document.querySelector('#bmnCompanion .bc-composer').getBoundingClientRect(); const m = document.querySelector('#bmnCompanion .bc-msgs'); return { hOverflow: r.scrollWidth > r.clientWidth + 1, compBottom: Math.round(c.bottom), vh: innerHeight, msgsScrolls: m.scrollHeight > m.clientHeight, atBottom: m.scrollHeight - m.scrollTop - m.clientHeight < 4, dockHidden: getComputedStyle(document.querySelector('#lgttDock')).opacity === '0', btn: [...document.querySelectorAll('#bmnCompanion .bc-circle')].filter(b => b.offsetParent).map(b => Math.round(Math.min(b.getBoundingClientRect().width, b.getBoundingClientRect().height))) }; });
    check(dev + ': no horizontal overflow, composer inside the viewport, newest message in view', !g.hOverflow && g.compBottom <= g.vh && g.msgsScrolls && g.atBottom, JSON.stringify(g));
    check(dev + ': header buttons are at least 40px', g.btn.every(x => x >= 40), g.btn.join(','));
    check(dev + ': the dock is hidden behind the chat so it cannot cover the composer', g.dockHidden);
    await p.screenshot({ path: SHOTS + 'c_chat_' + dev + '.png' });
    if (dev === 'desktop') {
      await p.click('#bmnCompanion .bc-circle[aria-label="Companion settings"]'); await p.waitForSelector('#bmnCompanion form.bc-set');
      await p.click('#bmnCompanion .bc-opt:last-child');
      check('desktop: partner-style options appear only when COMPANION_ROMANTIC_ENABLED is on, with no client-side age checkbox (the server decides eligibility)', !(await vis(p, '#bmnCompanion input[type=checkbox]')) && /Girlfriend/.test(await txt(p, '#bmnCompanion .bc-opts')));
    }
    check(dev + ': no page errors', u.errs.length === 0, u.errs.slice(0, 2).join(' || '));
    await u.ctx.close();
  }
  console.log(JSON.stringify(L.summary())); await L.close();
})().catch(e => { console.error('SUITE ERROR', e); process.exit(1); });
