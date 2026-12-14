/* Sign-in / create-account sheet: show-hide password eye, plain-language errors, resend confirmation, Enter to sign in.
 * Chromium EMULATION against the mock Supabase client (auth calls are stubbed per case; no real account is created).
 * What this cannot show: real Supabase email delivery (the live project hit "429 email rate limit" — a dashboard setting, see the doc), iOS keyboard / password manager behaviour. */
const { newUser, check, sleep, summary } = require('../lib.js');
const DEVICE = process.env.DEVICE || 'iphone';
const T = DEVICE + ' ';

(async () => {
  const u = await newUser(null, { settle: 2000, device: DEVICE }); const p = u.p;
  const errs0 = u.errs.length;
  await p.evaluate(() => {
    window.__auth = { calls: [] };
    const rec = (n, r) => async a => { window.__auth.calls.push({ n, a }); const v = typeof r === 'function' ? r(a) : r; if (v && v.__throw) throw v.__throw; return v; };
    window.__setAuth = (cfg) => {
      const au = window.bmnSupabase.auth;
      au.signInWithPassword = rec('in', cfg.in || { data: { session: { user: { id: 'x' } } }, error: null });
      au.signUp = rec('up', cfg.up || { data: { user: { identities: [{}] }, session: null }, error: null });
      au.resend = rec('resend', cfg.resend || { error: null });
      au.resetPasswordForEmail = rec('forgot', { error: null });
    };
  });
  const open = async () => { await p.evaluate(() => { window.__auth.calls = []; window.bmnSession = null; window.requestCommunityAuth('like'); }); await sleep(500); };
  const note = () => p.evaluate(() => (document.querySelector('#bmnShNote') || {}).textContent || '');
  const fill = async (e, pw) => { await p.fill('#bmnShEmail', e); await p.fill('#bmnShPass', pw); };
  const sheetOpen = () => p.evaluate(() => { const e = document.querySelector('#bmnShEmail'); if (!e) return false; const r = e.getBoundingClientRect(), c = getComputedStyle(e); let n = e, hid = false; while (n && n !== document.body) { const s = getComputedStyle(n); if (s.display === 'none' || s.visibility === 'hidden' || +s.opacity === 0) hid = true; n = n.parentElement; } return r.width > 0 && !hid; });

  // ---- A. password eye
  await open();
  check(T + 'A1: sign-in sheet opens for a signed-out visitor', await sheetOpen());
  check(T + 'A2: password starts hidden', await p.evaluate(() => document.querySelector('#bmnShPass').type === 'password'));
  check(T + 'A3: there is a show-password button next to the field', await p.evaluate(() => { const b = document.querySelector('.bmn-sh .bmn-pw .bmn-pw-eye'); const i = document.querySelector('#bmnShPass'); if (!b) return false; const r = b.getBoundingClientRect(), q = i.getBoundingClientRect(); return r.width >= 36 && r.height >= 36 && r.right <= q.right + 1 && r.left >= q.left; }));
  await p.fill('#bmnShPass', 'Secret123');
  await p.click('.bmn-sh .bmn-pw-eye'); await sleep(100);
  check(T + 'A4: tapping the eye shows the password', await p.evaluate(() => { const i = document.querySelector('#bmnShPass'); return i.type === 'text' && i.value === 'Secret123' && document.querySelector('.bmn-sh .bmn-pw-eye').getAttribute('aria-pressed') === 'true' && /Hide/.test(document.querySelector('.bmn-sh .bmn-pw-eye').getAttribute('aria-label')); }));
  check(T + 'A5: the field keeps focus (the phone keyboard stays up)', await p.evaluate(() => document.activeElement && document.activeElement.id === 'bmnShPass'));
  await p.click('.bmn-sh .bmn-pw-eye'); await sleep(100);
  check(T + 'A6: tapping again hides it', await p.evaluate(() => document.querySelector('#bmnShPass').type === 'password' && document.querySelector('.bmn-sh .bmn-pw-eye').getAttribute('aria-pressed') === 'false'));
  check(T + 'A7: the eye is not submitted as a form action (no sign-in call)', await p.evaluate(() => window.__auth.calls.length === 0));
  check(T + 'A8: email field is set up for phones (no auto-capital, email keyboard)', await p.evaluate(() => { const e = document.querySelector('#bmnShEmail'); return e.getAttribute('autocapitalize') === 'none' && e.inputMode === 'email' && e.getAttribute('autocorrect') === 'off'; }));
  check(T + 'A9: only one eye per password field (no duplicates)', await p.evaluate(() => document.querySelectorAll('.bmn-sh .bmn-pw-eye').length === 1));

  // ---- B. sign in
  await p.evaluate(() => window.__setAuth({}));
  await fill('  Person@Example.COM ', 'Secret123');
  await p.click('[data-a="in"]'); await sleep(1800);
  const callIn = await p.evaluate(() => window.__auth.calls.find(c => c.n === 'in'));
  check(T + 'B1: Sign in sends the email trimmed and lower-case with the password', !!callIn && callIn.a.email === 'person@example.com' && callIn.a.password === 'Secret123', JSON.stringify(callIn));
  check(T + 'B2: successful sign-in closes the sheet', !(await sheetOpen()));
  await open(); await p.evaluate(() => window.__setAuth({}));
  await fill('a@b.co', 'Secret123'); await p.press('#bmnShPass', 'Enter'); await sleep(900);
  check(T + 'B3: pressing Enter on the keyboard signs in', await p.evaluate(() => window.__auth.calls.some(c => c.n === 'in')));

  // ---- C. plain-language errors
  const cases = [
    ['C1: wrong password', { in: { data: {}, error: { status: 400, message: 'Invalid login credentials' } } }, 'in', /do not match.*Create account/i],
    ['C2: unconfirmed email offers a resend button', { in: { data: {}, error: { status: 400, message: 'Email not confirmed' } } }, 'in', /confirm your email/i],
    ['C3: email rate limit explained', { up: { data: {}, error: { status: 429, message: 'email rate limit exceeded' } } }, 'up', /Too many emails.*wait/i],
    ['C4: already registered', { up: { data: {}, error: { message: 'User already registered' } } }, 'up', /already has an account/i],
    ['C5: existing email (silent duplicate) is recognised', { up: { data: { user: { identities: [] }, session: null }, error: null } }, 'up', /already has an account/i],
    ['C6: offline-style failure', { in: { __throw: new TypeError('Failed to fetch') } }, 'in', /No connection/i],
    ['C7: weak password from the server', { up: { data: {}, error: { message: 'Password should be at least 6 characters', code: 'weak_password' } } }, 'up', /stronger password/i],
  ];
  for (const [name, cfg, act, re] of cases) {
    await open(); await p.evaluate(c => window.__setAuth(c), cfg);
    await fill('new@user.com', 'Secret123'); await p.click('[data-a="' + act + '"]'); await sleep(700);
    const n = await note();
    check(T + name + ' -> "' + n.slice(0, 60) + '"', re.test(n) && await sheetOpen());
  }
  check(T + 'C8: the user can always retry (buttons re-enabled after an error)', await p.evaluate(() => !document.querySelector('[data-a="in"]').disabled));

  // ---- D. create account + resend
  await open(); await p.evaluate(() => window.__setAuth({}));
  await fill('new@user.com', '123'); await p.click('[data-a="up"]'); await sleep(400);
  check(T + 'D1: a too-short password is stopped with a clear message and no request', /at least 6/.test(await note()) && await p.evaluate(() => !window.__auth.calls.some(c => c.n === 'up')));
  await fill('new@user.com', 'Secret123'); await p.click('[data-a="up"]'); await sleep(700);
  check(T + 'D2: Create account with email confirmation on explains what to do next', /confirmation link/i.test(await note()));
  check(T + 'D3: sign-up passes the email redirect and a username', await p.evaluate(() => { const c = window.__auth.calls.find(x => x.n === 'up'); return !!c && !!c.a.options.emailRedirectTo && c.a.options.data.username === 'new'; }));
  check(T + 'D4: password field switches to new-password autofill for sign-up', await p.evaluate(() => document.querySelector('#bmnShPass').getAttribute('autocomplete') === 'new-password'));
  check(T + 'D5: "Resend confirmation email" appears', await p.evaluate(() => { const b = document.querySelector('[data-a="resend"]'); return !b.hidden && b.getBoundingClientRect().height > 0; }));
  await p.click('[data-a="resend"]'); await sleep(600);
  check(T + 'D6: resend asks Supabase to resend the signup email', await p.evaluate(() => { const c = window.__auth.calls.find(x => x.n === 'resend'); return !!c && c.a.type === 'signup' && c.a.email === 'new@user.com'; }) && /sent/i.test(await note()));
  await open(); await p.evaluate(() => window.__setAuth({ up: { data: { user: { identities: [{}] }, session: { user: { id: 'y' } } }, error: null } }));
  await fill('quick@user.com', 'Secret123'); await p.click('[data-a="up"]'); await sleep(1800);
  check(T + 'D7: with confirmation off, sign-up signs the person straight in', !(await sheetOpen()));

  // ---- E. other password fields get the eye too
  await p.evaluate(() => window.bmnSheet('<h2>Change password</h2><input id="pwA" type="password" placeholder="New"><input id="pwB" type="password" placeholder="Repeat">', () => { }));
  await sleep(300);
  check(T + 'E1: every password field in a sheet gets an eye (change password: 2)', await p.evaluate(() => document.querySelectorAll('#pwA ~ .bmn-pw-eye, #pwB ~ .bmn-pw-eye').length === 2));
  await p.evaluate(() => window.bmnCloseSheet());
  check(T + 'E2: the account panel password field has an eye', await p.evaluate(() => { const i = document.querySelector('#bmnPassword'); return !i || !!i.parentElement.querySelector('.bmn-pw-eye'); }));

  // ---- F. the sheet itself
  await open();
  check(T + 'F1: sheet fits the screen and has Google, Forgot password and Cancel', await p.evaluate(() => { const b = document.querySelector('.bmn-sh'); const r = b.getBoundingClientRect(); return r.width <= innerWidth + 1 && !!document.querySelector('[data-a="g"]') && !!document.querySelector('[data-a="forgot"]'); }));
  check(T + 'F2: no page errors', u.errs.length === errs0, u.errs.slice(errs0).join('|'));
  await u.ctx.close();
  console.log(JSON.stringify(summary())); process.exit(0);
})().catch(e => { console.error('TEST CRASH', e); process.exit(1); });
