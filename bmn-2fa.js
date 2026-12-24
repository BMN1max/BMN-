/* BMN two-step verification (email code) and login alerts.
 * Talks to the BMN API (/api/2fa/*). Nothing is stored in a database table: the server keeps the settings in the person's account data.
 * - Settings > Privacy > Security opens the manage sheet (switch two-step on/off, login alerts on/off).
 * - With two-step ON, a session that has no valid pass is blocked by a code screen until the emailed code is entered.
 * - The pass header (X-BMN-2FA) is only attached to API calls after the person turned two-step on, so nothing changes for everyone else.
 * The screen is a convenience layer: the SERVER refuses uploads/tips from a session without a pass (see two-factor/README.md for what is and is not covered). */
(function () {
  'use strict';
  if (window.BMN2FA) return;
  var sb = function () { return window.bmnSupabase || null; };
  var user = function () { return (window.bmnSession && window.bmnSession.user) || null; };
  var base = function () { return String(window.BMN_API_BASE_URL || '').replace(/\/+$/, ''); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var toast = function (m, i) { try { window.LGTT && window.LGTT.toast && window.LGTT.toast(m, i); } catch (_) {} };
  var ls = { get: function (k) { try { return localStorage.getItem(k); } catch (_) { return null; } }, set: function (k, v) { try { localStorage.setItem(k, v); } catch (_) {} }, del: function (k) { try { localStorage.removeItem(k); } catch (_) {} } };
  var passKey = function () { var u = user(); return u ? 'bmn-2fa-pass:' + u.id : null; };
  var hintKey = function () { var u = user(); return u ? 'bmn-2fa-on:' + u.id : null; };
  var hinted = function () { var k = hintKey(); return !!(k && ls.get(k) === '1'); };
  var state = { loaded: false, available: false, enabled: false, alerts: false, email: '', missing: [] };
  function deviceId() { var d = ls.get('bmn-device-id'); if (!d) { d = 'd' + Math.random().toString(36).slice(2) + Date.now().toString(36); ls.set('bmn-device-id', d); } return d; }

  /* ---------- API ---------- */
  async function token() { try { var r = await sb().auth.getSession(); return (r && r.data && r.data.session && r.data.session.access_token) || (window.bmnSession && window.bmnSession.access_token) || ''; } catch (_) { return ''; } }
  async function api(path, o) {
    o = o || {}; var b = base(); if (!b) return { ok: false, status: 0, data: { error: 'The security service is not configured.' } };
    var tk = await token(); if (!tk) return { ok: false, status: 401, data: { error: 'Sign in first.' } };
    var ctl = typeof AbortController === 'function' ? new AbortController() : null, tm = ctl && setTimeout(function () { ctl.abort(); }, o.timeout || 25000);
    try {
      var h = { Authorization: 'Bearer ' + tk }; if (o.body) h['Content-Type'] = 'application/json'; if (hinted()) { var pass = ls.get(passKey()); if (pass) h['X-BMN-2FA'] = pass; } if (o.headers) for (var k in o.headers) h[k] = o.headers[k];
      var r = await fetch(b + '/api/2fa' + path, { method: o.method || 'GET', headers: h, body: o.body ? JSON.stringify(o.body) : undefined, signal: ctl ? ctl.signal : undefined });
      var d = await r.json().catch(function () { return {}; }); return { ok: r.ok, status: r.status, data: d };
    } catch (e) { return { ok: false, status: 0, data: { error: 'network' } }; } finally { if (tm) clearTimeout(tm); }
  }
  var offline = function (r) { return r.status === 0; };

  /* Adds the pass header to calls to the BMN API, but only for people who turned two-step on. A 403 "two_factor_required" brings the code screen back. */
  (function wrapFetch() {
    var orig = window.fetch; if (typeof orig !== 'function' || orig.__bmn2fa) return;
    var f = function (input, init) {
      var b = base(), url = typeof input === 'string' ? input : '', mine = !!(b && url.indexOf(b + '/api/') === 0 && url.indexOf(b + '/api/2fa/') !== 0);
      if (mine && hinted()) { var p = ls.get(passKey()); if (p) { init = init ? Object.assign({}, init) : {}; var h = new Headers(init.headers || {}); if (!h.has('X-BMN-2FA')) h.set('X-BMN-2FA', p); init.headers = h; } }
      var out = orig.call(this, input, init);
      if (mine) out.then(function (r) { if (r && r.status === 403) r.clone().json().then(function (d) { if (d && d.code === 'two_factor_required') { var k = passKey(); if (k) ls.del(k); recheck(); } }).catch(function () {}); }).catch(function () {});
      return out;
    };
    f.__bmn2fa = true; window.fetch = f;
  })();

  async function refresh() {
    var r = await api('/status');
    if (r.ok) { state.loaded = true; state.available = !!r.data.available; state.missing = Array.isArray(r.data.missing) ? r.data.missing.slice(0, 4) : []; state.enabled = !!r.data.enabled; state.alerts = !!r.data.alerts; state.email = r.data.email || ''; var k = hintKey(); if (k) { if (state.enabled) ls.set(k, '1'); else ls.del(k); } try { window.dispatchEvent(new CustomEvent('bmn:2fa', { detail: state })); } catch (_) {} }
    else if (!offline(r)) { state.loaded = true; state.available = false; }   /* an older server without /api/2fa: feature is simply not available */
    return r;
  }

  /* ---------- screen ---------- */
  var CSS = 'html.bmn-community-app body>#bmn2fa[data-open="1"]:not(#x1):not(#x2):not(#x3){display:block!important;visibility:visible!important;pointer-events:auto!important}'
    + '#bmn2fa{position:fixed;inset:0;z-index:2147483300;display:none;overflow:auto;-webkit-overflow-scrolling:touch;overscroll-behavior:contain;color:#f3f5fb;background:radial-gradient(120% 70% at 50% -10%,rgba(96,120,255,.34),transparent 60%),radial-gradient(90% 60% at 100% 100%,rgba(61,220,132,.16),transparent 60%),#0b0e17}'
    + '#bmn2fa[data-open="1"]{display:block}'
    + 'html[data-bmn-theme="light"] #bmn2fa{color:#10131c;background:radial-gradient(120% 70% at 50% -10%,rgba(96,120,255,.25),transparent 60%),#eef1f8}'
    + '#bmn2fa .tf-wrap{max-width:460px;margin:0 auto;padding:calc(30px + env(safe-area-inset-top,0px)) 18px calc(28px + env(safe-area-inset-bottom,0px))}'
    + '#bmn2fa h1{margin:6px 0 8px;font-size:28px;letter-spacing:-.02em}#bmn2fa .tf-lead{margin:0 0 18px;opacity:.74;line-height:1.45}'
    + '#bmn2fa .tf-x{position:absolute;top:calc(14px + env(safe-area-inset-top,0px));right:14px;width:40px;height:40px;border-radius:50%;border:1px solid rgba(255,255,255,.2);background:rgba(255,255,255,.1);color:inherit;font-size:16px;cursor:pointer}'
    + '#bmn2fa .tf-card{padding:14px;margin:0 0 14px;border-radius:24px;border:1px solid rgba(255,255,255,.16);background:linear-gradient(160deg,rgba(255,255,255,.1),rgba(255,255,255,.04));backdrop-filter:blur(26px) saturate(160%);-webkit-backdrop-filter:blur(26px) saturate(160%)}'
    + 'html[data-bmn-theme="light"] #bmn2fa .tf-card{border-color:rgba(0,0,0,.08);background:rgba(255,255,255,.7)}'
    + '#bmn2fa .tf-row{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:6px 0}#bmn2fa .tf-row small{display:block;opacity:.66;font-size:12px;margin-top:2px}'
    + '#bmn2fa .tf-sw{position:relative;flex:none;width:52px;height:32px;border-radius:999px;border:0;background:rgba(120,120,128,.4);cursor:pointer;transition:background .25s}'
    + '#bmn2fa .tf-sw::after{content:"";position:absolute;left:3px;top:3px;width:26px;height:26px;border-radius:50%;background:#fff;box-shadow:0 2px 6px rgba(0,0,0,.35);transition:transform .45s cubic-bezier(.34,1.56,.64,1)}'
    + '#bmn2fa .tf-sw[aria-checked="true"]{background:#30d158}#bmn2fa .tf-sw[aria-checked="true"]::after{transform:translateX(20px)}#bmn2fa .tf-sw:disabled{opacity:.5}'
    + '#bmn2fa .tf-code{width:100%;min-height:62px;margin:0 0 10px;padding:0 14px;border-radius:18px;border:1px solid rgba(255,255,255,.2);background:rgba(255,255,255,.08);color:inherit;font:inherit;font-size:30px;font-weight:700;letter-spacing:.5em;text-align:center;-webkit-appearance:none;appearance:none;box-sizing:border-box}'
    + 'html[data-bmn-theme="light"] #bmn2fa .tf-code{border-color:rgba(0,0,0,.15);background:rgba(0,0,0,.04)}'
    + '#bmn2fa .tf-err{margin:0 2px 10px;font-size:13px;color:#fca5a5;min-height:0}#bmn2fa .tf-err:empty{display:none}'
    + '#bmn2fa .tf-go{width:100%;min-height:52px;border-radius:18px;border:0;background:linear-gradient(135deg,#3b82f6,#7c3aed);color:#fff;font:inherit;font-weight:700;font-size:17px;cursor:pointer;box-shadow:0 10px 30px rgba(80,90,255,.35);transition:transform .45s cubic-bezier(.34,1.56,.64,1)}'
    + '#bmn2fa .tf-go:active{transform:scale(.97)}#bmn2fa .tf-go:disabled{opacity:.55}'
    + '#bmn2fa .tf-link{display:block;margin:10px auto 0;background:none;border:0;color:inherit;opacity:.72;font:inherit;text-decoration:underline;cursor:pointer;min-height:40px}#bmn2fa .tf-link:disabled{opacity:.4;text-decoration:none}'
    + '#bmn2fa .tf-note{margin:12px 4px 0;font-size:12px;opacity:.6;text-align:center}'
    + '@media (prefers-reduced-motion:reduce){#bmn2fa .tf-sw,#bmn2fa .tf-sw::after,#bmn2fa .tf-go{transition:none}}';
  var loadFailed = false, root = null, lastFocus = null, tick = null, mode = '', challenge = '', busy = false, blocking = false, pendingAlert = null;
  function ensureRoot() {
    if (root) return root;
    var st = document.createElement('style'); st.id = 'bmn-2fa-css'; st.textContent = CSS; document.head.appendChild(st);
    root = document.createElement('div'); root.id = 'bmn2fa'; root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true'); root.setAttribute('aria-label', 'Two-step verification');
    document.body.appendChild(root); root.addEventListener('click', onClick); root.addEventListener('input', onInput);
    root.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !blocking) close(); if (e.key === 'Enter' && e.target && e.target.id === 'tfCode') submit(); });
    return root;
  }
  function show() { ensureRoot(); if (root.dataset.open !== '1') lastFocus = document.activeElement; root.dataset.open = '1'; try { document.body.style.overflow = 'hidden'; } catch (_) {} root.scrollTop = 0; }
  function close() { if (!root) return; clearInterval(tick); root.dataset.open = '0'; blocking = false; mode = ''; try { document.body.style.removeProperty('overflow'); lastFocus && lastFocus.focus && lastFocus.focus(); } catch (_) {} }
  var setErr = function (m) { var n = root && root.querySelector('#tfErr'); if (n) n.textContent = m || ''; };

  function manageView() {
    mode = 'manage'; clearInterval(tick); show();
    var off = !state.loaded ? (loadFailed ? 'No connection. Check your internet and try again.' : 'Loading\u2026') : (!state.available ? ('Not switched on yet. The app owner still has to finish a one-time email setup on the server' + (state.missing && state.missing.length ? ' (still missing: ' + state.missing.join(', ') + ')' : '') + '. Nothing is wrong with your account.') : '');
    root.innerHTML = '<div class="tf-wrap"><button class="tf-x" type="button" data-tf="close" aria-label="Close">\u2715</button><h1>Security</h1><p class="tf-lead">Protect your account with a code sent to your email each time you sign in on a new device.</p>'
      + '<div class="tf-card"><div class="tf-row"><div><strong>Two-step verification</strong><small>' + (state.email ? 'Codes go to ' + esc(state.email) : 'A code is emailed when you sign in') + '</small></div><button type="button" class="tf-sw" role="switch" id="tfTwo" aria-label="Two-step verification" aria-checked="' + (state.enabled ? 'true' : 'false') + '"' + (state.available ? '' : ' disabled') + '></button></div></div>'
      + '<div class="tf-card"><div class="tf-row"><div><strong>Login alerts</strong><small>Email me when my account is opened on a new device</small></div><button type="button" class="tf-sw" role="switch" id="tfAlerts" aria-label="Login alerts" aria-checked="' + (state.alerts ? 'true' : 'false') + '"' + (state.available ? '' : ' disabled') + '></button></div></div>'
      + '<div class="tf-err" id="tfErr" role="alert">' + esc(off) + '</div></div>';
    if (!state.loaded && !loadFailed) refresh().then(function (r) { loadFailed = !r.ok && offline(r); if (mode === 'manage') manageView(); });
  }
  function codeView(o) {
    mode = o.kind; challenge = o.challenge; clearInterval(tick); show(); busy = false;
    root.innerHTML = '<div class="tf-wrap">' + (o.cancel ? '<button class="tf-x" type="button" data-tf="back" aria-label="Back">\u2715</button>' : '')
      + '<h1>' + esc(o.title) + '</h1><p class="tf-lead">We sent a 6-digit code to <strong>' + esc(o.sentTo || 'your email') + '</strong>. It works for 10 minutes. If you do not see it, check your spam or junk folder.</p>'
      + '<input class="tf-code" id="tfCode" inputmode="numeric" pattern="[0-9]*" autocomplete="one-time-code" maxlength="6" placeholder="\u2022\u2022\u2022\u2022\u2022\u2022" aria-label="6-digit code"><div class="tf-err" id="tfErr" role="alert"></div>'
      + '<button class="tf-go" type="button" data-tf="verify">' + esc(o.cta) + '</button><button class="tf-link" type="button" data-tf="resend" id="tfResend" disabled>Send a new code</button>'
      + (o.signOut ? '<button class="tf-link" type="button" data-tf="out">Sign out</button>' : '') + '<p class="tf-note">Never share this code. BMN will never ask you for it.</p></div>';
    var left = 30, b = root.querySelector('#tfResend'); b.textContent = 'Send a new code in ' + left + 's';
    tick = setInterval(function () { left--; if (left <= 0) { clearInterval(tick); b.disabled = false; b.textContent = 'Send a new code'; } else b.textContent = 'Send a new code in ' + left + 's'; }, 1000);
    setTimeout(function () { var f = root.querySelector('#tfCode'); if (f) f.focus({ preventScroll: true }); }, 80);
  }
  function offlineView() {
    mode = 'offline'; clearInterval(tick); show();
    root.innerHTML = '<div class="tf-wrap"><h1>Can\u2019t reach BMN security</h1><p class="tf-lead">Two-step verification is on for this account, so we need to check this device first. Check your internet and try again.</p><div class="tf-err" id="tfErr" role="alert"></div><button class="tf-go" type="button" data-tf="retry">Try again</button><button class="tf-link" type="button" data-tf="out">Sign out</button></div>';
  }
  var COPY = { login: { title: 'Check your email', cta: 'Verify' }, enable: { title: 'Confirm it\u2019s you', cta: 'Turn on' }, disable: { title: 'Turn off two-step', cta: 'Turn off' } };
  async function begin(kind, opts) {
    var r = await api('/' + kind + '/start', { method: 'POST' });
    if (!r.ok) {
      if (kind === 'login' && r.status === 429 && opts && opts.keep) return codeView({ kind: kind, title: COPY.login.title, cta: COPY.login.cta, challenge: '', signOut: true });
      var m = offline(r) ? 'No connection. Check your internet and try again.' : (r.data && r.data.error) || 'Could not send the code.';
      if (mode === 'manage' || !blocking) { setErr(m); toast(m, 'bell'); } else if (mode === 'offline') setErr(m); else { codeView({ kind: kind, title: COPY.login.title, cta: COPY.login.cta, challenge: '', signOut: true }); setErr(m); }
      return false;
    }
    codeView({ kind: kind, title: COPY[kind].title, cta: COPY[kind].cta, challenge: r.data.challenge, sentTo: r.data.sentTo, cancel: kind !== 'login', signOut: kind === 'login' });
    return true;
  }
  async function submit() {
    if (busy || !root) return; var inp = root.querySelector('#tfCode'), code = inp ? inp.value.replace(/\D/g, '') : '';
    if (code.length !== 6) { setErr('Enter the 6-digit code.'); return; }
    if (!challenge) { setErr('Ask for a new code first.'); return; }
    busy = true; var btn = root.querySelector('[data-tf="verify"]'); if (btn) btn.disabled = true; setErr('');
    var kind = mode, path = '/' + kind + (kind === 'login' ? '/verify' : '/confirm');
    var r = await api(path, { method: 'POST', body: { challenge: challenge, code: code } }); busy = false; if (btn) btn.disabled = false;
    if (!r.ok) { setErr(offline(r) ? 'No connection. Check your internet and try again.' : (r.data && r.data.error) || 'That code did not work.'); if (inp) { inp.value = ''; inp.focus(); } return; }
    if (kind === 'login') { ls.set(passKey(), r.data.pass); ls.set(hintKey(), '1'); blocking = false; state.enabled = true; close(); if (pendingAlert !== null) { var wantAlert = pendingAlert; pendingAlert = null; var saved = await api('/alerts', { method: 'POST', body: { enabled: wantAlert } }); manageView(); if (saved.ok) { state.alerts = wantAlert; try { window.dispatchEvent(new CustomEvent('bmn:2fa', { detail: state })); } catch (_) {} toast(wantAlert ? 'Login alerts on' : 'Login alerts off', 'check'); manageView(); } else setErr((saved.data && saved.data.error) || 'Could not save this setting. Please try again.'); } await afterGate(); return; }
    if (kind === 'enable') { ls.set(passKey(), r.data.pass); ls.set(hintKey(), '1'); state.enabled = true; toast('Two-step verification is on', 'check'); }
    if (kind === 'disable') { ls.del(passKey()); ls.del(hintKey()); state.enabled = false; toast('Two-step verification is off', 'check'); }
    try { window.dispatchEvent(new CustomEvent('bmn:2fa', { detail: state })); } catch (_) {}
    manageView();
  }
  async function signOut() { try { if (window.bmnSignOut) await window.bmnSignOut(); else if (sb()) await sb().auth.signOut(); } catch (_) {} blocking = false; close(); }
  function onInput(ev) { var t = ev.target; if (t && t.id === 'tfCode') { var v = t.value.replace(/\D/g, '').slice(0, 6); if (v !== t.value) t.value = v; setErr(''); if (v.length === 6) submit(); } }
  async function onClick(ev) {
    var t = ev.target.closest('button'); if (!t) return;
    if (t.id === 'tfTwo') { if (t.disabled) return; t.disabled = true; var on = !state.enabled; var ok = await begin(on ? 'enable' : 'disable'); if (!ok && mode === 'manage') { t.disabled = false; } return; }
    if (t.id === 'tfAlerts') {
      if (t.disabled) return; t.disabled = true; var want = t.getAttribute('aria-checked') !== 'true', r = await api('/alerts', { method: 'POST', body: { enabled: want } }); t.disabled = false;
      if (r.ok) { state.alerts = want; t.setAttribute('aria-checked', want ? 'true' : 'false'); toast(want ? 'Login alerts on' : 'Login alerts off', 'check'); try { window.dispatchEvent(new CustomEvent('bmn:2fa', { detail: state })); } catch (_) {} }
      else if (r.status === 403 && r.data && r.data.code === 'two_factor_required' && state.enabled) { pendingAlert = want; var started = await begin('login', { keep: true }); if (!started) pendingAlert = null; }
      else setErr(offline(r) ? 'No connection. Check your internet and try again.' : (r.data && r.data.error) || 'Could not save this setting.');
      return;
    }
    var a = t.dataset.tf; if (!a) return;
    if (a === 'close') close(); else if (a === 'back') manageView(); else if (a === 'verify') submit(); else if (a === 'out') signOut();
    else if (a === 'resend') { t.disabled = true; var k = mode; var ok2 = await begin(k); if (!ok2) t.disabled = false; else setErr(''); }
    else if (a === 'retry') gate(true);
  }

  /* ---------- the sign-in gate ---------- */
  var gating = false, gatedFor = '';
  async function afterGate() {
    if (!state.alerts) return;
    var u = user(); if (!u) return;
    api('/alert', { method: 'POST', headers: { 'X-BMN-Device': deviceId() } });
  }
  async function gate(force) {
    var u = user(); if (!u || gating) return; if (!force && gatedFor === u.id) return;
    if (!base()) return; gating = true;
    try {
      var r = await refresh();
      if (!r.ok) {
        if (offline(r) && hinted()) { blocking = true; offlineView(); } else if (offline(r)) { /* no hint: do not lock people out of the app because of a network blip */ }
        return;
      }
      gatedFor = u.id;
      if (state.available && state.enabled && !r.data.passed) { blocking = true; await begin('login', { keep: true }); return; }
      if (blocking) { blocking = false; close(); }
      await afterGate();
    } finally { gating = false; }
  }
  function recheck() { gatedFor = ''; gate(true); }
  function hook(c) {
    try { c.auth.onAuthStateChange(function (ev, sess) {
      if (!sess || !sess.user) { if (ev === 'SIGNED_OUT') { gatedFor = ''; state.loaded = false; state.enabled = false; blocking = false; close(); } return; }
      if (ev === 'INITIAL_SESSION') { if (!window.bmnSession || !window.bmnSession.user || window.bmnSession.user.id !== sess.user.id) { window.bmnSession = sess; } return; }
      if (ev === 'SIGNED_IN') { if (!window.bmnSession || !window.bmnSession.user || window.bmnSession.user.id !== sess.user.id) { window.bmnSession = sess; } setTimeout(function () { gate(false); }, 300); }
    }); } catch (_) {}
    try { c.auth.getSession().then(function (r) { if (r && r.data && r.data.session && !window.bmnSession) window.bmnSession = r.data.session; }); } catch (_) {}
  }
  var n = 0, tm = setInterval(function () { if (sb()) { clearInterval(tm); hook(sb()); } else if (++n > 120) clearInterval(tm); }, 125);

  function summary() { if (!user()) return ''; if (!state.loaded) { if (hinted()) return 'On'; refresh(); return ''; } return state.available ? (state.enabled ? 'On' : 'Off') : ''; }
  function open() { loadFailed = false; if (!user()) { try { window.requestCommunityAuth && window.requestCommunityAuth('profile'); } catch (_) {} return false; } manageView(); return true; }
  window.BMN2FA = { open: open, summary: summary, refresh: refresh, check: function () { return gate(true); }, state: function () { return Object.assign({}, state); } };
})();
