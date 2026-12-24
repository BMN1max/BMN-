/* Entry screens: "Sign in" (new account) / "Log in" (existing), email-code account creation, fallback, installed-app only.
 * Chromium EMULATION: mock Supabase auth + a FAKE /api/signup served by this test (no real email, no real account).
 * NOT provable here: a real Home-Screen launch on iOS/Android, real email delivery, real iOS keyboard / one-time-code autofill. */
const { newUser, check, sleep, summary } = require('../lib.js');
const DEV = process.env.DEVICE || 'iphone', T = DEV + ' ';
const HOST = 'https://api.entry.test', RIGHT = '123456';
const STAND = "Object.defineProperty(navigator,'standalone',{value:true,configurable:true});";
const INIT = 'window.BMN_R2_API_URL=' + JSON.stringify(HOST) + ';';
function fakeApi(o) {
  const S = Object.assign({ mode: 'ok', calls: [], created: [], existing: [] }, o || {});
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
  S.handler = async route => {
    const rq = route.request(), path = new URL(rq.url()).pathname;
    if (rq.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const json = (status, body) => route.fulfill({ status, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify(body) });
    let b = {}; try { b = JSON.parse(rq.postData() || '{}'); } catch (_) {}
    S.calls.push({ path, b });
    if (S.mode === 'off') return json(404, { error: 'not found' });
    if (path === '/api/signup/start') return json(200, { ok: true, challenge: 'ch.' + b.email, sentTo: 'a***a@example.com', expiresInSec: 600 });
    if (path === '/api/signup/complete') {
      if (b.code !== RIGHT) return json(400, { error: 'That code is not right. 4 tries left.', code: 'wrong_code' });
      if (S.existing.includes(b.email)) return json(409, { error: 'This email already has an account. Log in instead, or use Forgot password.', code: 'exists' });
      S.created.push({ email: b.email, password: b.password }); return json(200, { ok: true });
    }
    return json(404, {});
  };
  return S;
}
const shown = p => p.evaluate(() => { const e = document.getElementById('bmnEntry'); if (!e || e.dataset.open !== '1') return false; const r = e.getBoundingClientRect(), t = document.elementFromPoint(r.width / 2, r.height / 2); return r.width > 300 && !!(t && e.contains(t)); });
const txt = p => p.evaluate(() => (document.getElementById('bmnEntry') || {}).innerText || '');
const msg = p => p.evaluate(() => (document.getElementById('enMsg') || {}).textContent || '');
const click = (p, a) => p.evaluate(a => document.querySelector('#bmnEntry [data-en="' + a + '"]').click(), a);
async function session(S, init) {
  const u = await newUser(null, { settle: 2500, device: DEV, init: INIT + (init || '') });
  await u.p.route(HOST + '/**', S.handler);
  await u.p.evaluate(() => {
    window.__auth = { calls: [] };
    const rec = (n, r) => async a => { window.__auth.calls.push({ n, a }); const v = typeof r === 'function' ? r(a) : r; if (v && v.__throw) throw v.__throw; return v; };
    window.__setAuth = cfg => { const au = window.bmnSupabase.auth;
      au.signInWithPassword = rec('in', cfg.in || { data: { session: { user: { id: 'x', email: 'a@b.co' } } }, error: null });
      au.signUp = rec('up', cfg.up || { data: { user: { identities: [{}] }, session: null }, error: null });
      au.verifyOtp = rec('otp', cfg.otp || { data: { session: { user: { id: 'x' } } }, error: null });
      au.resend = rec('resend', { error: null }); au.resetPasswordForEmail = rec('forgot', { error: null }); };
    window.__setAuth({});
  });
  return u;
}
(async () => {
  const errs = [];
  // 1. installed app + signed out -> welcome with the two choices
  let S = fakeApi(), u = await session(S, STAND), p = u.p; p.on('pageerror', e => errs.push(String(e).slice(0, 160)));
  for (let i = 0; i < 20 && !(await shown(p)); i++) await sleep(500);
  check(T + 'E1: installed app, signed out: the welcome screen covers the app', await shown(p));
  const t1 = await txt(p);
  check(T + 'E2: it offers "Sign in" (create account) and "Log in" (already have one)', /Sign in/.test(t1) && /Log in/.test(t1) && /New here/.test(t1) && /already have an account/i.test(t1), t1.replace(/\s+/g, ' '));
  // 2. Log in
  await click(p, 'go-login'); await sleep(300);
  check(T + 'E3: Log in asks for email and password', await p.evaluate(() => !!document.querySelector('#enEmail') && document.querySelector('#enPass').type === 'password'));
  await p.evaluate(() => window.__setAuth({ in: { __throw: new Error('Invalid login credentials') } }));
  await p.fill('#enEmail', 'a@b.co'); await p.fill('#enPass', 'wrongpass1'); await click(p, 'login'); await sleep(500);
  check(T + 'E4: wrong password gets a plain-language message and stays open', /do not match/.test(await msg(p)) && await shown(p), await msg(p));
  await p.evaluate(() => window.__setAuth({})); await click(p, 'login'); await sleep(900);
  check(T + 'E5: correct login closes the screen and signs in', !(await shown(p)) && await p.evaluate(() => window.__auth.calls.filter(c => c.n === 'in').length >= 2));
  await u.ctx.close();

  // 3. Sign in = create account with an emailed code, verified on the server
  S = fakeApi(); u = await session(S, STAND); p = u.p; p.on('pageerror', e => errs.push(String(e).slice(0, 160)));
  for (let i = 0; i < 20 && !(await shown(p)); i++) await sleep(500);
  await click(p, 'go-signup'); await sleep(300);
  await p.fill('#enEmail', 'nope'); await p.fill('#enPass', 'longenough1'); await click(p, 'send'); await sleep(200);
  check(T + 'E6: a bad email is refused before anything is sent', /does not look right/.test(await msg(p)) && !S.calls.some(c => /signup/.test(c.path)), await msg(p));
  await p.fill('#enEmail', 'ada@example.com'); await p.fill('#enPass', 'short'); await click(p, 'send'); await sleep(200);
  check(T + 'E7: a short password is refused', /at least 8/.test(await msg(p)) && !S.calls.some(c => /signup/.test(c.path)), await msg(p));
  await p.fill('#enPass', 'correct horse'); await click(p, 'send'); await sleep(900);
  check(T + 'E8: the server is asked to email a code, and the code screen shows where it went', S.calls.filter(c => /signup/.test(c.path)).length === 1 && S.calls[0].path === '/api/signup/start' && /a\*\*\*a@example\.com/.test(await txt(p)), JSON.stringify(S.calls));
  check(T + 'E9: no account exists yet (not created before the code is verified)', S.created.length === 0 && await p.evaluate(() => !window.__auth.calls.some(c => c.n === 'in' || c.n === 'up')));
  check(T + 'E10: the code box is a one-time-code field for autofill', await p.evaluate(() => { const c = document.querySelector('#enCode'); return c.autocomplete === 'one-time-code' && c.inputMode === 'numeric' && c.maxLength === 6; }));
  await p.fill('#enCode', '000000'); await sleep(900);
  check(T + 'E11: a wrong code is refused (auto-checked at 6 digits), still no account', /not right/.test(await msg(p)) && S.created.length === 0 && await shown(p), await msg(p));
  await p.fill('#enCode', RIGHT); await sleep(1500);
  check(T + 'E12: the right code creates the account on the server with the typed email and password', S.created.length === 1 && S.created[0].email === 'ada@example.com' && S.created[0].password === 'correct horse', JSON.stringify(S.created));
  check(T + 'E13: then the app signs in and the screen closes', !(await shown(p)) && await p.evaluate(() => window.__auth.calls.some(c => c.n === 'in' && c.a.email === 'ada@example.com')));
  await u.ctx.close();

  // 4. existing email -> sent to Log in with the reason
  S = fakeApi({ existing: ['ada@example.com'] }); u = await session(S, STAND); p = u.p;
  for (let i = 0; i < 20 && !(await shown(p)); i++) await sleep(500);
  await click(p, 'go-signup'); await p.fill('#enEmail', 'ada@example.com'); await p.fill('#enPass', 'correct horse'); await click(p, 'send'); await sleep(900); await p.fill('#enCode', RIGHT); await sleep(1200);
  check(T + 'E14: an email that already has an account is sent to Log in with a clear reason', await p.evaluate(() => !!document.querySelector('[data-en="login"]')) && /already has an account/.test(await msg(p)) && S.created.length === 0, await msg(p));
  await u.ctx.close();

  // 5. server feature not switched on yet -> falls back to Supabase's own confirmation email, never a dead end
  S = fakeApi({ mode: 'off' }); u = await session(S, STAND); p = u.p;
  for (let i = 0; i < 20 && !(await shown(p)); i++) await sleep(500);
  await click(p, 'go-signup'); await p.fill('#enEmail', 'ada@example.com'); await p.fill('#enPass', 'correct horse'); await click(p, 'send'); await sleep(1000);
  check(T + 'E15: server answers "not found": the code screen still opens through Supabase signUp', await p.evaluate(() => window.__auth.calls.filter(c => c.n === 'up').length === 1) && !!(await p.evaluate(() => document.querySelector('#enCode'))));
  await p.fill('#enCode', RIGHT); await sleep(1000);
  check(T + 'E16: the code is checked with Supabase verifyOtp and the screen closes', await p.evaluate(() => window.__auth.calls.some(c => c.n === 'otp' && c.a.token === '123456' && c.a.type === 'signup')) && !(await shown(p)));
  await u.ctx.close();

  // 5b. plain-language errors on the fallback create-account path
  for (const [n, cfg, re] of [
    ['F1: email rate limit explained', { up: { data: {}, error: { status: 429, message: 'email rate limit exceeded' } } }, /Too many tries.*wait/i],
    ['F2: already registered', { up: { data: {}, error: { message: 'User already registered' } } }, /already has an account/i],
    ['F3: existing email (silent duplicate) is recognised', { up: { data: { user: { identities: [] }, session: null }, error: null } }, /already has an account/i],
    ['F4: weak password from the server', { up: { data: {}, error: { message: 'Password should be at least 6 characters', code: 'weak_password' } } }, /stronger password/i]]) {
    S = fakeApi({ mode: 'off' }); u = await session(S, STAND); p = u.p;
    for (let i = 0; i < 20 && !(await shown(p)); i++) await sleep(500);
    await p.evaluate(c => window.__setAuth(c), cfg);
    await click(p, 'go-signup'); await p.fill('#enEmail', 'new@user.com'); await p.fill('#enPass', 'Secret1234'); await click(p, 'send'); await sleep(900);
    check(T + n + ' -> "' + (await msg(p)).slice(0, 50) + '"', re.test(await msg(p)) && await shown(p) && !(await p.evaluate(() => !!document.querySelector('#enCode'))));
    await u.ctx.close();
  }

  // 5c. fallback sign-up details kept from the old sheet: redirect + username, resend
  S = fakeApi({ mode: 'off' }); u = await session(S, STAND); p = u.p;
  for (let i = 0; i < 20 && !(await shown(p)); i++) await sleep(500);
  await click(p, 'go-signup'); await p.fill('#enEmail', 'new@user.com'); await p.fill('#enPass', 'Secret1234'); await click(p, 'send'); await sleep(900);
  check(T + 'F5: fallback sign-up passes the email redirect and a username', await p.evaluate(() => { const c = window.__auth.calls.find(x => x.n === 'up'); return !!c && !!c.a.options.emailRedirectTo && c.a.options.data.username === 'new'; }));
  await p.evaluate(() => { window.BMNEntry._state.resendAt = 0; }); await sleep(1300); await p.evaluate(() => document.getElementById('enResend').click()); await sleep(600);
  check(T + 'F7: "Send a new code" asks Supabase to resend the signup email', await p.evaluate(() => { const c = window.__auth.calls.find(x => x.n === 'resend'); return !!c && c.a.type === 'signup' && c.a.email === 'new@user.com'; }));
  await u.ctx.close();

  // 6. looking around, and the other entry points
  S = fakeApi(); u = await session(S, STAND); p = u.p;
  for (let i = 0; i < 20 && !(await shown(p)); i++) await sleep(500);
  await click(p, 'skip'); await sleep(400);
  check(T + 'E17: "Just looking around" lets the visitor browse', !(await shown(p)));
  await p.reload(); await sleep(7000);
  check(T + 'E18: and it does not nag again in the same session', !(await shown(p)));
  await p.evaluate(() => { window.bmnSession = null; window.requestCommunityAuth('like'); }); await sleep(600);
  await p.evaluate(() => document.querySelector('#bmnShEmail') && document.querySelector('[data-a="up"]').click()); await sleep(600);
  check(T + 'E19: "Create account" in the old sheet now opens the new email-code flow', await shown(p) && /Create your account/.test(await txt(p)), (await txt(p)).slice(0, 80));
  await u.ctx.close();

  // 7. an ordinary browser tab is left alone
  S = fakeApi(); u = await session(S, ''); p = u.p; await sleep(7000);
  check(T + 'E20: a normal browser tab does not get the welcome screen', !(await shown(p)));
  check(T + 'E21: no page errors', errs.length === 0, errs.join(' | '));
  await u.ctx.close(); summary(); process.exit(0);
})();
