/* BMN entry screens: "Sign in" (create a new account) and "Log in" (I already have an account).
 * Shown automatically when BMN is opened from the Home Screen (installed app) and nobody is signed in, and whenever someone taps Create account.
 * New account = email + password -> a 6-digit code is emailed -> the code is checked ON THE SERVER, which then creates the (already confirmed) account -> the app signs in -> the About-you page asks name, birthday etc.
 * If the server's email feature is not switched on yet (/api/signup answers 404/503), the same screens fall back to Supabase's own confirmation email, so signing up never dead-ends.
 * No database table is added. No secret is used in the browser. */
(function () {
  'use strict';
  if (window.BMNEntry) return;
  var W = window, D = document, SKIP = 'bmn-entry-skip', root = null, st = { screen: 'welcome', email: '', pass: '', challenge: '', via: 'server', sentTo: '', reason: '', busy: false, resendAt: 0 };
  var sb = function () { return W.bmnSupabase || null; };
  var me = function () { return (W.bmnSession && W.bmnSession.user) || null; };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var toast = function (m, i) { try { W.LGTT && W.LGTT.toast && W.LGTT.toast(m, i); } catch (_) {} };
  function isInstalled() { try { return !!(navigator.standalone === true || (W.matchMedia && (matchMedia('(display-mode: standalone)').matches || matchMedia('(display-mode: fullscreen)').matches || matchMedia('(display-mode: minimal-ui)').matches))); } catch (_) { return false; } }
  var apiBase = function () { return String(W.BMN_API_BASE_URL || '').replace(/\/+$/, ''); };

  /* ---------- server calls (account creation by email code) ---------- */
  function post(path, body) {
    var ctl = typeof AbortController === 'function' ? new AbortController() : null, tm = ctl && setTimeout(function () { ctl.abort(); }, 50000);   // a sleeping free server can need ~50 s to wake up
    return fetch(apiBase() + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}), signal: ctl ? ctl.signal : undefined })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { j.__status = r.status; return j; }); })
      .catch(function (e) { return { __status: 0, error: e && e.name === 'AbortError' ? 'The server is slow to wake up. Please try again in a moment.' : 'No connection. Check your internet and try again.', code: 'network' }; })
      .then(function (j) { if (tm) clearTimeout(tm); return j; });
  }
  var serverOff = function (j) { return j.__status === 404 || (j.__status === 503 && j.code === 'not_configured') || (!apiBase() && j.__status === 0); };

  /* plain-language reasons */
  function why(err) {
    var m = String(err && err.message || err || ''), s = err && (err.status || err.code);
    if (s === 429 || /rate limit|too many|over_email_send_rate_limit|security purposes/i.test(m)) return 'Too many tries just now. Please wait a minute and try again.';
    if (/email not confirmed|not confirmed/i.test(m)) return 'Please confirm your email first. Create the account again to get a new code.';
    if (/invalid login credentials/i.test(m)) return 'That email and password do not match. New here? Go back and tap Sign in to create an account.';
    if (/already registered|already been registered|already exists/i.test(m)) return 'This email already has an account. Tap Log in instead, or use Forgot password.';
    if (/password.*(at least|short|weak)|weak_password/i.test(m)) return 'Choose a stronger password (at least 8 characters).';
    if (/valid email|invalid.*email|email address.*invalid/i.test(m)) return 'That email address does not look right.';
    if (/signups? (not allowed|are disabled)|signup_disabled/i.test(m)) return 'New accounts are switched off right now. Please try again later.';
    if (/token has expired|otp.*expired|expired/i.test(m)) return 'That code has expired. Tap Send a new code.';
    if (/token.*invalid|invalid.*token|otp/i.test(m)) return 'That code is not right.';
    if (/failed to fetch|networkerror|load failed|network request failed/i.test(m) || navigator.onLine === false) return 'No connection. Check your internet and try again.';
    return m || 'Something went wrong. Please try again.';
  }

  /* ---------- look: Apple-style glass over a soft colour field ---------- */
  var CSS = 'html.bmn-community-app body>#bmnEntry[data-open="1"]:not(#x1):not(#x2):not(#x3){display:block!important;visibility:visible!important;pointer-events:auto!important;opacity:1!important}'
    + '#bmnEntry{position:fixed;inset:0;z-index:2147483100;display:none;overflow:auto;-webkit-overflow-scrolling:touch;overscroll-behavior:contain;color:#f4f6fc;font:16px/1.4 -apple-system,BlinkMacSystemFont,"SF Pro Text",Inter,system-ui,sans-serif;background:#05060c}'
    + '#bmnEntry .en-bg{position:fixed;inset:0;z-index:0;overflow:hidden;background:radial-gradient(120% 80% at 20% -10%,#3b4fe0 0%,transparent 55%),radial-gradient(90% 70% at 100% 10%,#c23a8f 0%,transparent 55%),radial-gradient(110% 80% at 50% 120%,#e8892b 0%,transparent 60%),#070914}'
    + '#bmnEntry .en-bg i{position:absolute;border-radius:50%;filter:blur(40px);opacity:.55;animation:enFloat 16s ease-in-out infinite}#bmnEntry .en-bg i:nth-child(1){width:46vmax;height:46vmax;left:-14vmax;top:12%;background:#5b6cff}#bmnEntry .en-bg i:nth-child(2){width:40vmax;height:40vmax;right:-12vmax;top:44%;background:#ff5ea8;animation-delay:-6s}#bmnEntry .en-bg i:nth-child(3){width:34vmax;height:34vmax;left:20%;bottom:-14vmax;background:#ffb04a;animation-delay:-11s}'
    + '@keyframes enFloat{0%,100%{transform:translate3d(0,0,0) scale(1)}50%{transform:translate3d(4vmax,-3vmax,0) scale(1.08)}}'
    + '#bmnEntry .en-wrap{position:relative;z-index:1;min-height:100%;box-sizing:border-box;display:flex;flex-direction:column;justify-content:center;max-width:460px;margin:0 auto;padding:calc(env(safe-area-inset-top,0px) + 28px) 22px calc(env(safe-area-inset-bottom,0px) + 28px)}'
    + '#bmnEntry .en-card{padding:26px 22px 22px;border-radius:34px;background:linear-gradient(160deg,rgba(255,255,255,.20),rgba(255,255,255,.07) 46%,rgba(255,255,255,.12));border:1px solid rgba(255,255,255,.30);-webkit-backdrop-filter:blur(26px) saturate(1.7) brightness(1.06);backdrop-filter:blur(26px) saturate(1.7) brightness(1.06);box-shadow:0 30px 80px rgba(0,0,0,.42),inset 0 1.5px 0 rgba(255,255,255,.55),inset 0 -1px 0 rgba(255,255,255,.12),inset 0 0 28px rgba(255,255,255,.06);animation:enIn .6s cubic-bezier(.16,1,.3,1) both}'
    + '@keyframes enIn{from{opacity:0;transform:translateY(22px) scale(.97)}to{opacity:1;transform:none}}'
    + '#bmnEntry .en-mark{width:64px;height:64px;margin:0 auto 16px;border-radius:22px;display:grid;place-items:center;font-weight:800;font-size:21px;letter-spacing:-.02em;color:#fff;background:linear-gradient(145deg,#ff3b5c,#c1123a);box-shadow:0 10px 30px rgba(255,59,92,.45),inset 0 1.5px 0 rgba(255,255,255,.5)}'
    + '#bmnEntry h1{margin:0 0 8px;font-size:28px;line-height:1.12;letter-spacing:-.035em;text-align:center;font-weight:780}#bmnEntry .en-lead{margin:0 auto 20px;max-width:330px;text-align:center;opacity:.82;font-size:15px;line-height:1.5}'
    + '#bmnEntry .en-btn{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;width:100%;min-height:58px;margin:0 0 12px;padding:10px 18px;border-radius:999px;border:1px solid rgba(255,255,255,.34);color:#fff;font:inherit;font-weight:720;font-size:17px;cursor:pointer;-webkit-tap-highlight-color:transparent;background:linear-gradient(180deg,rgba(255,255,255,.26),rgba(255,255,255,.10));-webkit-backdrop-filter:blur(14px) saturate(1.5);backdrop-filter:blur(14px) saturate(1.5);box-shadow:inset 0 1.5px 0 rgba(255,255,255,.5),0 8px 22px rgba(0,0,0,.22);transition:transform .35s cubic-bezier(.2,1.4,.4,1),filter .2s;position:relative;overflow:hidden}'
    + '#bmnEntry .en-btn small{font-weight:560;font-size:12.5px;opacity:.82}#bmnEntry .en-btn:active{transform:scale(.965)}#bmnEntry .en-btn:disabled{opacity:.55}'
    + '#bmnEntry .en-btn.pri{border-color:rgba(255,255,255,.4);background:linear-gradient(180deg,#ff5a78,#e0173f);box-shadow:inset 0 1.5px 0 rgba(255,255,255,.55),0 10px 28px rgba(235,40,80,.5)}'
    + '#bmnEntry .en-link{display:block;margin:6px auto 0;min-height:44px;background:none;border:0;color:inherit;opacity:.82;font:inherit;font-size:15px;font-weight:600;cursor:pointer;text-decoration:underline;text-underline-offset:3px}'
    + '#bmnEntry label{display:block;margin:0 0 6px 4px;font-size:12px;font-weight:700;letter-spacing:.05em;text-transform:uppercase;opacity:.75}'
    + '#bmnEntry input{width:100%;box-sizing:border-box;min-height:52px;margin:0 0 14px;padding:0 16px;border-radius:18px;border:1px solid rgba(255,255,255,.26);background:rgba(8,10,20,.34);color:#fff;font:inherit;font-size:17px;-webkit-appearance:none;appearance:none;outline:none;-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px)}'
    + '#bmnEntry input::placeholder{color:rgba(255,255,255,.5)}#bmnEntry input:focus{border-color:rgba(255,255,255,.7);box-shadow:0 0 0 3px rgba(255,255,255,.16)}'
    + '#bmnEntry input.en-code{text-align:center;font-size:30px;letter-spacing:12px;font-weight:700;padding-left:24px}'
    + '#bmnEntry .en-msg{min-height:20px;margin:-4px 2px 10px;font-size:14px;font-weight:600;color:#ffb3bf}#bmnEntry .en-msg.ok{color:#9af0bf}'
    + '#bmnEntry .en-fine{margin:6px 4px 0;font-size:12px;opacity:.68;text-align:center}#bmnEntry .en-or{display:flex;align-items:center;gap:10px;margin:4px 0 14px;font-size:12px;opacity:.7}#bmnEntry .en-or:before,#bmnEntry .en-or:after{content:"";flex:1;height:1px;background:rgba(255,255,255,.28)}'
    + '#bmnEntry .en-back{position:absolute;left:14px;top:14px;width:40px;height:40px;border-radius:50%;border:1px solid rgba(255,255,255,.3);background:rgba(255,255,255,.12);color:#fff;font-size:20px;cursor:pointer;display:grid;place-items:center}#bmnEntry .en-card{position:relative}'
    + 'html[data-bmn-theme="light"] #bmnEntry{color:#12141c;background:#eef0f8}html[data-bmn-theme="light"] #bmnEntry .en-bg{background:radial-gradient(120% 80% at 20% -10%,#9fb0ff 0%,transparent 55%),radial-gradient(90% 70% at 100% 10%,#ffb0d6 0%,transparent 55%),radial-gradient(110% 80% at 50% 120%,#ffd9a0 0%,transparent 60%),#f4f5fb}'
    + 'html[data-bmn-theme="light"] #bmnEntry .en-card{background:linear-gradient(160deg,rgba(255,255,255,.78),rgba(255,255,255,.42) 50%,rgba(255,255,255,.62));border-color:rgba(255,255,255,.9);box-shadow:0 24px 60px rgba(60,70,120,.22),inset 0 1.5px 0 #fff}'
    + 'html[data-bmn-theme="light"] #bmnEntry .en-btn{color:#12141c;border-color:rgba(255,255,255,.9);background:linear-gradient(180deg,rgba(255,255,255,.9),rgba(255,255,255,.55))}html[data-bmn-theme="light"] #bmnEntry .en-btn.pri{color:#fff;background:linear-gradient(180deg,#ff5a78,#e0173f);border-color:rgba(255,255,255,.7)}'
    + 'html[data-bmn-theme="light"] #bmnEntry input{color:#12141c;background:rgba(255,255,255,.7);border-color:rgba(20,30,70,.16)}html[data-bmn-theme="light"] #bmnEntry input::placeholder{color:rgba(20,24,40,.45)}html[data-bmn-theme="light"] #bmnEntry .en-msg{color:#c0123a}html[data-bmn-theme="light"] #bmnEntry .en-back{color:#12141c;background:rgba(255,255,255,.7)}'
    + '@media(prefers-reduced-motion:reduce){#bmnEntry .en-card,#bmnEntry .en-bg i{animation:none!important}#bmnEntry .en-btn{transition:none}}';

  /* v2 look: a plain social-app sign-in (flat black / white, one logo, simple fields, solid buttons). No glow, no gradients, no card. */
  var CSS2 = 'html body #bmnEntry{background:#000;color:#fff;--en-fg:#fff;--en-mut:#a8a8a8;--en-line:#262626;--en-field:#121212;--en-field-line:#363636;--en-btn2:#fff}'
    + 'html[data-bmn-theme="light"] body #bmnEntry{background:#fff;color:#000;--en-fg:#000;--en-mut:#737373;--en-line:#dbdbdb;--en-field:#fafafa;--en-field-line:#dbdbdb;--en-btn2:#000}'
    + 'html body #bmnEntry .en-bg{display:none!important}'
    + 'html body #bmnEntry .en-wrap{max-width:420px;margin:0 auto;padding:max(28px,env(safe-area-inset-top)) 24px max(24px,env(safe-area-inset-bottom));justify-content:center}'
    + 'html body #bmnEntry .en-card{padding:0;border:0;border-radius:0;background:none!important;box-shadow:none!important;-webkit-backdrop-filter:none!important;backdrop-filter:none!important;animation:none!important}'
    + 'html body #bmnEntry .en-card:before,html body #bmnEntry .en-card:after{display:none!important}'
    + 'html body #bmnEntry .en-mark{width:68px;height:68px;margin:0 auto 22px;border-radius:20px;font-size:22px;background:#ed1c3d;box-shadow:none;color:#fff}'
    + 'html body #bmnEntry h1{font-size:23px;line-height:1.2;letter-spacing:-.02em;font-weight:700;margin:0 0 6px;color:var(--en-fg)}'
    + 'html body #bmnEntry .en-lead{margin:0 0 24px;font-size:14.5px;line-height:1.4;color:var(--en-mut);text-align:center;opacity:1}'
    + 'html body #bmnEntry label{margin:0 0 6px 2px;font-size:13px;font-weight:600;letter-spacing:0;text-transform:none;color:var(--en-mut);opacity:1}'
    + 'html body #bmnEntry input{min-height:50px;margin:0 0 14px;padding:0 14px;border-radius:12px;background:var(--en-field)!important;color:var(--en-fg);border:1px solid var(--en-field-line);box-shadow:none!important;-webkit-backdrop-filter:none!important;backdrop-filter:none!important;font-size:16px}'
    + 'html body #bmnEntry input::placeholder{color:var(--en-mut);opacity:.8}'
    + 'html body #bmnEntry input:focus{border-color:var(--en-mut);box-shadow:none!important;outline:none}'
    + 'html body #bmnEntry .en-btn{min-height:50px;border-radius:12px;border:1px solid var(--en-field-line);background:transparent!important;color:var(--en-fg);box-shadow:none!important;-webkit-backdrop-filter:none!important;backdrop-filter:none!important;font-size:16px;font-weight:600;margin:0 0 10px;text-shadow:none}'
    + 'html body #bmnEntry .en-btn:not(.pri){border-color:var(--en-field-line)!important;color:var(--en-fg)!important;background:transparent!important}'
    + 'html body #bmnEntry .en-btn[data-en="google"]{flex-direction:row}'
    + 'html body #bmnEntry .en-btn small{font-size:12.5px;font-weight:500;opacity:.85}'
    + 'html body #bmnEntry .en-btn.pri{background:#ed1c3d!important;border-color:#ed1c3d;color:#fff}'
    + 'html body #bmnEntry .en-btn:active{transform:none;opacity:.8}html body #bmnEntry .en-btn:disabled{opacity:.5}'
    + 'html body #bmnEntry .en-btn[data-en="google"]{position:relative;font-weight:600}'
    + 'html body #bmnEntry .en-btn[data-en="google"]:before{content:"";display:inline-block;width:18px;height:18px;margin-right:10px;vertical-align:-3px;background:url("data:image/svg+xml;utf8,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' viewBox=\'0 0 48 48\'%3E%3Cpath fill=\'%23EA4335\' d=\'M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z\'/%3E%3Cpath fill=\'%234285F4\' d=\'M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.6 5.9c4.5-4.1 7-10.2 7-17.6z\'/%3E%3Cpath fill=\'%23FBBC05\' d=\'M10.5 28.7a14.5 14.5 0 010-9.4l-7.9-6.1a24 24 0 000 21.6l7.9-6.1z\'/%3E%3Cpath fill=\'%2334A853\' d=\'M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.6-5.9c-2.1 1.4-4.9 2.3-8.3 2.3-6.3 0-11.6-4.1-13.5-9.9l-7.9 6.1C6.5 42.6 14.6 48 24 48z\'/%3E%3C/svg%3E") center/contain no-repeat}'
    + 'html body #bmnEntry .en-link{color:#0095f6;opacity:1;font-size:14px;font-weight:600;text-decoration:none;min-height:40px}'
    + 'html[data-bmn-theme="light"] body #bmnEntry .en-link{color:#0074cc}'
    + 'html body #bmnEntry .en-link[data-en="skip"]{color:var(--en-mut);font-weight:500}'
    + 'html body #bmnEntry .en-or{margin:6px 0 14px;color:var(--en-mut);font-size:13px;font-weight:600}html body #bmnEntry .en-or:before,html body #bmnEntry .en-or:after{background:var(--en-line)!important;border-color:var(--en-line)!important}'
    + 'html body #bmnEntry .en-fine{color:var(--en-mut);opacity:1;font-size:12px}'
    + 'html body #bmnEntry .en-msg{color:#ff5a6e}html body #bmnEntry .en-msg.ok{color:#2fcf74}html[data-bmn-theme="light"] body #bmnEntry .en-msg{color:#d6153a}html[data-bmn-theme="light"] body #bmnEntry .en-msg.ok{color:#168a4a}'
    + 'html body #bmnEntry .en-back{left:10px;top:max(10px,env(safe-area-inset-top));width:44px;height:44px;border:0;background:none!important;color:var(--en-fg);font-size:30px;box-shadow:none!important;-webkit-backdrop-filter:none!important;backdrop-filter:none!important}'
    + 'html body #bmnEntry .en-wrap{position:relative}'
    + 'html body #bmnEntry input.en-code{font-size:28px;letter-spacing:10px}';
  function css() { if (D.getElementById('bmnEntryCss')) return; var s = D.createElement('style'); s.id = 'bmnEntryCss'; s.textContent = CSS + CSS2; D.head.appendChild(s); }

  /* ---------- screens ---------- */
  var field = function (id, label, attrs) { return '<label for="' + id + '">' + esc(label) + '</label><input id="' + id + '" ' + attrs + '>'; };
  var emailAttrs = 'type="email" name="email" autocomplete="email" inputmode="email" autocapitalize="none" autocorrect="off" spellcheck="false" enterkeyhint="next" placeholder="you@example.com"';
  function view() {
    var s = st.screen, back = s === 'welcome' ? '' : '<button class="en-back" type="button" data-en="back" aria-label="Back">\u2039</button>';
    var h = '<div class="en-wrap"><div class="en-card">' + back + '<div class="en-mark" aria-hidden="true">BMN</div>';
    if (s === 'welcome') h += '<h1>Welcome to BMN</h1><p class="en-lead">Watch, create and connect. Pick how you want to start.</p>'
      + '<button class="en-btn pri" type="button" data-en="go-signup">Sign in<small>New here? Create your account</small></button>'
      + '<button class="en-btn" type="button" data-en="go-login">Log in<small>I already have an account</small></button>'
      + '<button class="en-link" type="button" data-en="skip">Just looking around</button>';
    else if (s === 'login') h += '<h1>Log in</h1><p class="en-lead">Welcome back. Enter the email and password you signed up with.</p>'
      + field('enEmail', 'Email', emailAttrs + ' value="' + esc(st.email) + '"') + field('enPass', 'Password', 'type="password" name="password" autocomplete="current-password" autocapitalize="none" autocorrect="off" spellcheck="false" enterkeyhint="go" placeholder="Password"')
      + '<div class="en-msg" id="enMsg" role="status" aria-live="polite"></div><button class="en-btn pri" type="button" data-en="login">Log in</button>'
      + '<div class="en-or">or</div><button class="en-btn" type="button" data-en="google">Continue with Google</button><button class="en-link" type="button" data-en="forgot">Forgot password?</button>'
      + '<button class="en-link" type="button" data-en="go-signup">New here? Create an account</button>';
    else if (s === 'signup') h += '<h1>Create your account</h1><p class="en-lead">We will email you a 6-digit code to make sure the address is yours.</p>'
      + field('enEmail', 'Email', emailAttrs + ' value="' + esc(st.email) + '"') + field('enPass', 'Password', 'type="password" name="password" autocomplete="new-password" autocapitalize="none" autocorrect="off" spellcheck="false" enterkeyhint="go" placeholder="At least 8 characters"')
      + '<div class="en-msg" id="enMsg" role="status" aria-live="polite"></div><button class="en-btn pri" type="button" data-en="send">Send me a code</button>'
      + '<div class="en-or">or</div><button class="en-btn" type="button" data-en="google">Continue with Google</button><button class="en-link" type="button" data-en="go-login">I already have an account</button>'
      + '<p class="en-fine">You must be 13 or older. Next we will ask your name and birthday.</p>';
    else if (s === 'code') h += '<h1>Check your email</h1><p class="en-lead">We sent a 6-digit code to <b>' + esc(st.sentTo || st.email) + '</b>. It works for 10 minutes. Look in spam if you do not see it.</p>'
      + field('enCode', 'Code', 'class="en-code" type="text" name="code" inputmode="numeric" pattern="[0-9]*" maxlength="6" autocomplete="one-time-code" enterkeyhint="go" placeholder="000000"')
      + '<div class="en-msg" id="enMsg" role="status" aria-live="polite"></div><button class="en-btn pri" type="button" data-en="verify">Verify and create account</button>'
      + '<button class="en-link" type="button" data-en="resend" id="enResend">Send a new code</button><button class="en-link" type="button" data-en="go-signup">Use a different email</button>';
    return h + '</div></div>';
  }
  function render() {
    root.innerHTML = view(); root.scrollTop = 0;
    try { if (W.bmnPwEye) W.bmnPwEye(root); } catch (_) {}
    var f = root.querySelector('#enCode') || root.querySelector('#enEmail'); if (f && st.screen !== 'welcome') setTimeout(function () { try { f.focus({ preventScroll: true }); } catch (_) {} }, 120);
    tickResend();
  }
  var msg = function (t, ok) { var n = root && root.querySelector('#enMsg'); if (n) { n.textContent = t || ''; n.classList.toggle('ok', !!ok); } };
  var val = function (id) { var n = root.querySelector(id); return n ? n.value : ''; };
  var setBusy = function (b) { st.busy = b; root.querySelectorAll('button').forEach(function (x) { if (!x.classList.contains('en-back')) x.disabled = b; }); if (!b) tickResend(); };
  function tickResend() { var b = root && root.querySelector('#enResend'); if (!b) return; var left = Math.ceil((st.resendAt - Date.now()) / 1000); if (left > 0) { b.disabled = true; b.textContent = 'Send a new code in ' + left + 's'; setTimeout(tickResend, 1000); } else { b.disabled = st.busy; b.textContent = 'Send a new code'; } }

  /* ---------- actions ---------- */
  async function finishSignIn(session) {
    if (session) W.bmnSession = session;
    try { sessionStorage.removeItem(SKIP); } catch (_) {}
    close();
    try { W.bmnAfterSignIn && await W.bmnAfterSignIn(st.reason); } catch (_) {}
  }
  async function logIn() {
    var email = val('#enEmail').trim().toLowerCase(), pass = val('#enPass'), c = sb();
    if (!email || !pass) return msg('Enter your email and password.');
    if (!c) return msg('BMN is still connecting. Try again in a moment.');
    setBusy(true); msg('Logging in\u2026', true);
    try { var r = await c.auth.signInWithPassword({ email: email, password: pass }); if (r.error) throw r.error; await finishSignIn(r.data.session); }
    catch (e) { msg(why(e)); } finally { if (root) setBusy(false); }
  }
  async function sendCode(isResend) {
    var email = isResend ? st.email : val('#enEmail').trim().toLowerCase(), pass = isResend ? st.pass : val('#enPass');
    if (!email || !pass) return msg('Enter your email and a password.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return msg('That email address does not look right.');
    if (pass.length < 8) return msg('Use a password with at least 8 characters.');
    st.email = email; st.pass = pass; setBusy(true); msg('Sending your code\u2026 the first one can take a few seconds.', true);
    try {
      var j = await post('/api/signup/start', { email: email });
      if (j.ok) { st.via = 'server'; st.challenge = j.challenge; st.sentTo = j.sentTo || email; st.resendAt = Date.now() + 30000; st.screen = 'code'; render(); msg('Code sent.', true); return; }
      if (serverOff(j)) return await fallbackSignUp(email, pass);
      msg(j.error || 'We could not send the code. Try again.');
    } finally { if (root) setBusy(false); }
  }
  async function fallbackSignUp(email, pass) {
    var c = sb(); if (!c) return msg('BMN is still connecting. Try again in a moment.');
    var un = email.split('@')[0];
    try {
      var r = await c.auth.signUp({ email: email, password: pass, options: { data: { username: un, display_name: un }, emailRedirectTo: (W.bmnAuthRedirectTo ? W.bmnAuthRedirectTo() : location.origin + location.pathname) } });
      if (r.error) throw r.error;
      var d = r.data;
      if (d && d.user && Array.isArray(d.user.identities) && d.user.identities.length === 0) return msg('This email already has an account. Tap Log in instead, or use Forgot password.');
      if (d && d.session) return await finishSignIn(d.session);
      st.via = 'supabase'; st.sentTo = email; st.resendAt = Date.now() + 30000; st.screen = 'code'; render(); msg('Code sent. If the email has a link instead, open it, then come back and tap Log in.', true);
    } catch (e) { msg(why(e)); }
  }
  async function verify() {
    var code = val('#enCode').replace(/\D/g, ''), c = sb();
    if (code.length !== 6) return msg('Enter the 6-digit code.');
    setBusy(true); msg('Checking\u2026', true);
    try {
      if (st.via === 'server') {
        var j = await post('/api/signup/complete', { email: st.email, challenge: st.challenge, code: code, password: st.pass });
        if (!j.ok) { if (j.code === 'exists') { st.screen = 'login'; render(); return msg(j.error); } return msg(j.error || 'We could not create your account. Try again.'); }
        msg('Account created. Signing you in\u2026', true);
        var r = await c.auth.signInWithPassword({ email: st.email, password: st.pass }); if (r.error) throw r.error;
        st.pass = ''; await finishSignIn(r.data.session); toast('Welcome to BMN', 'check');
      } else {
        var v = await c.auth.verifyOtp({ email: st.email, token: code, type: 'signup' }); if (v.error) throw v.error;
        st.pass = ''; await finishSignIn(v.data.session); toast('Welcome to BMN', 'check');
      }
    } catch (e) { msg(why(e)); } finally { if (root) setBusy(false); }
  }
  async function resend() {
    if (Date.now() < st.resendAt) return;
    if (st.via === 'server') return sendCode(true);
    var c = sb(); if (!c) return; setBusy(true);
    try { var r = await c.auth.resend({ type: 'signup', email: st.email }); if (r.error) throw r.error; st.resendAt = Date.now() + 30000; msg('A new code is on its way.', true); } catch (e) { msg(why(e)); } finally { setBusy(false); }
  }
  async function google() { var c = sb(); if (!c) return msg('BMN is still connecting. Try again in a moment.'); try { localStorage.setItem('bmn-auth-intent', 'community'); } catch (_) {} setBusy(true); try { var r = await c.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: (W.bmnAuthRedirectTo ? W.bmnAuthRedirectTo() : location.origin + location.pathname) } }); if (r.error) throw r.error; } catch (e) { msg(why(e)); setBusy(false); } }
  async function forgot() {
    var email = val('#enEmail').trim().toLowerCase(), c = sb(); if (!email) return msg('Enter your email first.'); if (!c) return;
    setBusy(true); try { var r = await c.auth.resetPasswordForEmail(email, { redirectTo: (W.bmnAuthRedirectTo ? W.bmnAuthRedirectTo() : location.origin + location.pathname) }); if (r.error) throw r.error; msg('If that email has an account, a reset link is on its way.', true); } catch (e) { msg(why(e)); } finally { setBusy(false); }
  }
  function go(screen) { if (root.querySelector('#enEmail')) st.email = val('#enEmail').trim() || st.email; st.screen = screen; render(); }
  function onClick(e) {
    var b = e.target.closest('[data-en]'); if (!b || st.busy) return; var a = b.dataset.en;
    if (a === 'go-signup') go('signup'); else if (a === 'go-login') go('login');
    else if (a === 'back') go(st.screen === 'code' ? 'signup' : 'welcome');
    else if (a === 'skip') { try { sessionStorage.setItem(SKIP, '1'); } catch (_) {} close(); }
    else if (a === 'login') logIn(); else if (a === 'send') sendCode(false); else if (a === 'verify') verify(); else if (a === 'resend') resend();
    else if (a === 'google') google(); else if (a === 'forgot') forgot();
  }
  function onKey(e) {
    if (e.key !== 'Enter' || !e.target || e.target.tagName !== 'INPUT' || st.busy) return;
    var f = { login: logIn, signup: function () { sendCode(false); }, code: verify }[st.screen]; if (f) f();
  }
  function onInput(e) {
    if (!e.target || e.target.id !== 'enCode') return; var n = e.target, d = n.value.replace(/\D/g, '').slice(0, 6);
    if (n.value !== d) n.value = d; if (d.length === 6 && !st.busy) verify();   // typing, pasting or iOS/Android one-time-code autofill
  }
  /* ---------- open / close ---------- */
  function ensure() { if (root) return root; css(); root = D.createElement('div'); root.id = 'bmnEntry'; root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true'); root.setAttribute('aria-label', 'Sign in or log in to BMN'); root.addEventListener('click', onClick); root.addEventListener('keydown', onKey); root.addEventListener('input', onInput); D.body.appendChild(root); return root; }
  function open(screen, o) {
    if (me()) return false; o = o || {}; ensure(); st.reason = o.reason || ''; if (o.email) st.email = String(o.email); st.busy = false; st.screen = screen === 'login' || screen === 'signup' || screen === 'code' ? screen : 'welcome';
    render(); root.dataset.open = '1'; try { D.body.style.overflow = 'hidden'; } catch (_) {} return true;
  }
  function close() { if (!root) return; root.dataset.open = '0'; try { D.body.style.removeProperty('overflow'); } catch (_) {} }
  var isOpen = function () { return !!(root && root.dataset.open === '1'); };

  /* ---------- show it when the installed app opens and nobody is signed in ---------- */
  function autoOpen() {
    if (!isInstalled()) return; var tries = 0;
    var iv = setInterval(function () {
      tries++; var c = sb();
      if (me()) { clearInterval(iv); return; }
      if (!c || D.documentElement.classList.contains('bmn-starting')) { if (tries > 160) clearInterval(iv); return; }
      clearInterval(iv);
      c.auth.getSession().then(function (r) {
        if (r && r.data && r.data.session) { if (!W.bmnSession) W.bmnSession = r.data.session; return; }
        var skipped = false; try { skipped = sessionStorage.getItem(SKIP) === '1'; } catch (_) {}
        var hash = String(location.hash + location.search); if (/access_token|code=|type=recovery|error_description/.test(hash)) return;   // returning from Google / a reset link
        if (!skipped && !me()) open('welcome');
      }).catch(function () {});
    }, 250);
  }
  function watch() {
    var n = 0, iv = setInterval(function () {
      var c = sb(); if (!c) { if (++n > 160) clearInterval(iv); return; } clearInterval(iv);
      try { c.auth.onAuthStateChange(function (ev, sess) {
        if (sess && sess.user && isOpen()) close();
        if (ev === 'SIGNED_OUT' && isInstalled()) { try { sessionStorage.removeItem(SKIP); } catch (_) {} setTimeout(function () { if (!me()) open('welcome'); }, 500); }
      }); } catch (_) {}
    }, 250);
  }
  autoOpen(); watch();
  W.BMNEntry = { open: open, close: close, isOpen: isOpen, _state: st };
})();
