/* BMN "About you" page.
 * Asked right after a new account is created (birthday, country, gender, region, interests), editable later in Settings > Account > Personal details.
 * Stored in the person's OWN Supabase account data (auth user_metadata.bmn_details). No database table or column is added or changed.
 * The details are private: nothing here is shown on a public profile. People under 13 cannot continue. */
(function () {
  'use strict';
  if (window.BMNDetails) return;
  var KEY = 'bmn_details', MIN_AGE = 13, MAX_AGE = 120, NEW_ACCOUNT_MS = 30 * 60 * 1000;
  var CODES = 'AF AL DZ AD AO AG AR AM AU AT AZ BS BH BD BB BY BE BZ BJ BT BO BA BW BR BN BG BF BI KH CM CA CV CF TD CL CN CO KM CG CD CR CI HR CU CY CZ DK DJ DM DO EC EG SV GQ ER EE SZ ET FJ FI FR GA GM GE DE GH GR GD GT GN GW GY HT HN HU IS IN ID IR IQ IE IL IT JM JP JO KZ KE KI KW KG LA LV LB LS LR LY LI LT LU MG MW MY MV ML MT MH MR MU MX FM MD MC MN ME MA MZ MM NA NR NP NL NZ NI NE NG KP MK NO OM PK PW PS PA PG PY PE PH PL PT QA RO RU RW KN LC VC WS SM ST SA SN RS SC SL SG SK SI SB SO ZA KR SS ES LK SD SR SE CH SY TW TJ TZ TH TL TG TO TT TN TR TM TV UG UA AE GB US UY UZ VU VA VE VN YE ZM ZW HK PR XK'.split(' ');
  var GENDERS = [['', 'Prefer not to say'], ['woman', 'Woman'], ['man', 'Man'], ['nonbinary', 'Non-binary'], ['other', 'Something else']];
  var INTERESTS = ['Music', 'Comedy', 'Sports', 'Gaming', 'Food', 'Travel', 'Fashion', 'Tech', 'Art', 'Dance', 'Beauty', 'Fitness', 'Education', 'Business', 'Movies', 'Faith', 'Cars', 'Pets', 'News', 'Science'];
  var INTENTS = [['watch', 'Watch'], ['create', 'Create'], ['both', 'Both']];
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

  var sb = function () { return window.bmnSupabase || null; };
  var user = function () { return (window.bmnSession && window.bmnSession.user) || null; };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var toast = function (m, i) { try { window.LGTT && window.LGTT.toast && window.LGTT.toast(m, i); } catch (_) {} };
  var regionName = function (c) { try { return new Intl.DisplayNames(['en'], { type: 'region' }).of(c) || c; } catch (_) { return c; } };
  var countries = function () { return CODES.map(function (c) { return [c, regionName(c)]; }).sort(function (a, b) { return a[1].localeCompare(b[1]); }); };

  /* ---------- data ---------- */
  function get() {
    var u = user(), d = u && u.user_metadata && u.user_metadata[KEY];
    if (d && typeof d === 'object') return d;
    try { var raw = u && localStorage.getItem('bmn-details:' + u.id); if (raw) return JSON.parse(raw); } catch (_) {}
    return null;
  }
  function ageOf(dob, now) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dob || ''); if (!m) return null;
    var y = +m[1], mo = +m[2], d = +m[3], t = now || new Date();
    var dt = new Date(Date.UTC(y, mo - 1, d)); if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
    var a = t.getFullYear() - y; if (t.getMonth() + 1 < mo || (t.getMonth() + 1 === mo && t.getDate() < d)) a--;
    return a;
  }
  function validate(v, now) {
    var e = {}, a = ageOf(v.dob, now);
    if (!v.dob) e.dob = 'Choose your birthday.';
    else if (a == null) e.dob = 'That date does not exist.';
    else if (a < 0) e.dob = 'That date is in the future.';
    else if (a < MIN_AGE) e.dob = 'under13';
    else if (a > MAX_AGE) e.dob = 'Check the year of your birthday.';
    if (!v.country || CODES.indexOf(v.country) < 0) e.country = 'Choose your country.';
    if (v.region && String(v.region).length > 60) e.region = 'Keep this under 60 characters.';
    if (v.requireName && !String(v.first || '').trim()) e.first = 'Enter your first name.';
    if (String(v.first || '').length > 40) e.first = 'Keep this under 40 characters.';
    if (String(v.other || '').length > 60) e.other = 'Keep this under 60 characters.';
    return e;
  }
  function needs() {
    var u = user(); if (!u) return false;
    var d = get(); if (d && d.done) return false;
    var made = Date.parse(u.created_at || ''); return isFinite(made) && Date.now() - made < NEW_ACCOUNT_MS;
  }
  function summary() {
    var d = get(); if (!d || !d.done) return 'Add';
    var parts = []; if (d.country) parts.push(regionName(d.country));
    var a = ageOf(d.dob); if (a != null) parts.push(a + ' years');
    return parts.join(' · ') || 'Added';
  }
  async function save(v) {
    var c = sb(), u = user(); if (!c || !u) throw new Error('Sign in first.');
    var d = { v: 1, dob: v.dob, gender: v.gender || '', country: v.country, region: (v.region || '').trim(), interests: v.interests || [], intent: v.intent || 'both', personalize: v.personalize !== false, done: new Date().toISOString() };
    var first = String(v.first || '').trim().replace(/\s+/g, ' '), other = String(v.other || '').trim().replace(/\s+/g, ' ');
    if (first) { d.first = first; d.other = other; }
    var meta = (function () { var o = {}; o[KEY] = d; if (first) { o.first_name = first; o.other_names = other; o.display_name = (first + ' ' + other).trim(); } return o; })();
    var r = await c.auth.updateUser({ data: meta });
    if (r.error) throw r.error;
    if (r.data && r.data.user && window.bmnSession) window.bmnSession.user = r.data.user;
    else if (u.user_metadata) u.user_metadata[KEY] = d;
    if (first) { try { await c.from('profiles').update({ display_name: (first + ' ' + other).trim() }).eq('id', u.id); window.dispatchEvent(new CustomEvent('bmn:profile-name', { detail: { name: (first + ' ' + other).trim() } })); } catch (_) {} }
    try { localStorage.setItem('bmn-details:' + u.id, JSON.stringify(d)); } catch (_) {}
    try { window.dispatchEvent(new CustomEvent('bmn:details', { detail: d })); } catch (_) {}
    return d;
  }

  /* ---------- page ---------- */
  var CSS = 'html.bmn-community-app body>#bmnDetails[data-open="1"]:not(#x1):not(#x2):not(#x3){display:block!important;visibility:visible!important;pointer-events:auto!important}'
    + '#bmnDetails{position:fixed;inset:0;z-index:2147483200;display:none;overflow:auto;-webkit-overflow-scrolling:touch;overscroll-behavior:contain;color:#f3f5fb;background:radial-gradient(120% 70% at 50% -10%,rgba(96,120,255,.34),transparent 60%),radial-gradient(90% 60% at 100% 100%,rgba(255,92,168,.22),transparent 60%),#06080f;font:15px/1.4 -apple-system,BlinkMacSystemFont,"SF Pro Text",Inter,system-ui,sans-serif}'
    + '#bmnDetails[data-open="1"]{display:block}'
    + 'html[data-bmn-theme="light"] #bmnDetails{color:#10131c;background:radial-gradient(120% 70% at 50% -10%,rgba(96,120,255,.25),transparent 60%),#eef1f8}'
    + '#bmnDetails .bd-wrap{max-width:520px;margin:0 auto;padding:calc(22px + env(safe-area-inset-top,0px)) 18px calc(28px + env(safe-area-inset-bottom,0px))}'
    + '#bmnDetails h1{margin:6px 0 6px;font-size:28px;letter-spacing:-.02em}#bmnDetails .bd-lead{margin:0 0 18px;opacity:.74}'
    + '#bmnDetails .bd-x{position:absolute;top:calc(14px + env(safe-area-inset-top,0px));right:14px;width:40px;height:40px;border-radius:50%;border:1px solid rgba(255,255,255,.2);background:rgba(255,255,255,.1);color:inherit;font-size:16px;cursor:pointer;backdrop-filter:blur(18px);-webkit-backdrop-filter:blur(18px)}'
    + '#bmnDetails .bd-card{padding:14px;margin:0 0 14px;border-radius:24px;border:1px solid rgba(255,255,255,.16);background:linear-gradient(160deg,rgba(255,255,255,.1),rgba(255,255,255,.04));backdrop-filter:blur(26px) saturate(160%);-webkit-backdrop-filter:blur(26px) saturate(160%);box-shadow:inset 0 1px 0 rgba(255,255,255,.18)}'
    + 'html[data-bmn-theme="light"] #bmnDetails .bd-card{border-color:rgba(0,0,0,.08);background:rgba(255,255,255,.7)}'
    + '#bmnDetails label,#bmnDetails .bd-l{display:block;margin:0 0 6px;font-size:12px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;opacity:.7}'
    + '#bmnDetails .bd-req{color:#ff8a8a}'
    + '#bmnDetails select,#bmnDetails input[type=text]{width:100%;min-height:48px;margin:0 0 12px;padding:0 14px;border-radius:16px;border:1px solid rgba(255,255,255,.2);background:rgba(255,255,255,.08);color:inherit;font:inherit;font-size:16px;-webkit-appearance:none;appearance:none}'
    + 'html[data-bmn-theme="light"] #bmnDetails select,html[data-bmn-theme="light"] #bmnDetails input[type=text]{border-color:rgba(0,0,0,.15);background:rgba(0,0,0,.04)}'
    + '#bmnDetails select option{color:#10131c}'
    + '#bmnDetails .bd-dob{display:grid;grid-template-columns:1.1fr 1.6fr 1.2fr;gap:8px}#bmnDetails .bd-dob select{margin:0}'
    + '#bmnDetails .bd-err{margin:-6px 2px 10px;font-size:13px;color:#fca5a5}#bmnDetails .bd-err:empty{display:none}'
    + '#bmnDetails .bd-chips{display:flex;flex-wrap:wrap;gap:8px}'
    + '#bmnDetails .bd-chip{min-height:38px;padding:0 14px;border-radius:999px;border:1px solid rgba(255,255,255,.2);background:rgba(255,255,255,.07);color:inherit;font:inherit;font-weight:600;cursor:pointer;transition:transform .35s cubic-bezier(.34,1.56,.64,1),background .2s,border-color .2s;-webkit-tap-highlight-color:transparent;touch-action:manipulation}'
    + '#bmnDetails .bd-chip:active{transform:scale(.94)}#bmnDetails .bd-chip[aria-pressed="true"]{background:linear-gradient(135deg,#3b82f6,#7c3aed);border-color:transparent;color:#fff}'
    + '#bmnDetails .bd-seg{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}#bmnDetails .bd-seg .bd-chip{border-radius:16px;min-height:46px}'
    + '#bmnDetails .bd-row{display:flex;align-items:center;justify-content:space-between;gap:12px}#bmnDetails .bd-row small{display:block;opacity:.66;font-size:12px}'
    + '#bmnDetails .bd-sw{position:relative;flex:none;width:52px;height:32px;border-radius:999px;border:0;background:rgba(120,120,128,.4);cursor:pointer;transition:background .25s}'
    + '#bmnDetails .bd-sw::after{content:"";position:absolute;left:3px;top:3px;width:26px;height:26px;border-radius:50%;background:#fff;box-shadow:0 2px 6px rgba(0,0,0,.35);transition:transform .45s cubic-bezier(.34,1.56,.64,1)}'
    + '#bmnDetails .bd-sw[aria-checked="true"]{background:#30d158}#bmnDetails .bd-sw[aria-checked="true"]::after{transform:translateX(20px)}'
    + '#bmnDetails .bd-go{width:100%;min-height:52px;border-radius:18px;border:0;background:linear-gradient(135deg,#3b82f6,#7c3aed);color:#fff;font:inherit;font-weight:700;font-size:17px;cursor:pointer;box-shadow:0 10px 30px rgba(80,90,255,.35);transition:transform .35s cubic-bezier(.34,1.56,.64,1),opacity .2s}'
    + '#bmnDetails .bd-go:active{transform:scale(.97)}#bmnDetails .bd-go:disabled{opacity:.55}'
    + '#bmnDetails .bd-link{display:block;margin:12px auto 0;background:none;border:0;color:inherit;opacity:.7;font:inherit;text-decoration:underline;cursor:pointer;min-height:40px}'
    + '#bmnDetails .bd-note{margin:12px 4px 0;font-size:12px;opacity:.6;text-align:center}'
    + '#bmnDetails .bd-block{text-align:center;padding:40px 8px}#bmnDetails .bd-block h1{font-size:24px}'
    + '@media (prefers-reduced-motion:reduce){#bmnDetails .bd-chip,#bmnDetails .bd-sw,#bmnDetails .bd-sw::after,#bmnDetails .bd-go{transition:none}}';

  var root = null, lastFocus = null, mode = 'signup';
  function ensureRoot() {
    if (root) return root;
    var st = document.createElement('style'); st.id = 'bmn-details-css'; st.textContent = CSS; document.head.appendChild(st);
    root = document.createElement('div'); root.id = 'bmnDetails'; root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true'); root.setAttribute('aria-label', 'About you');
    document.body.appendChild(root);
    return root;
  }
  var opts = function (list, sel, ph) { return (ph ? '<option value="">' + esc(ph) + '</option>' : '') + list.map(function (o) { return '<option value="' + esc(o[0]) + '"' + (String(o[0]) === String(sel) ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join(''); };

  function render(cur) {
    var p = (cur && cur.dob || '').split('-'), now = new Date(), y0 = now.getFullYear();
    var years = []; for (var y = y0; y >= y0 - MAX_AGE; y--) years.push([y, y]);
    var days = []; for (var d = 1; d <= 31; d++) days.push([d, d]);
    var guess = ''; try { var lg = (navigator.language || '').split('-')[1]; if (lg && CODES.indexOf(lg.toUpperCase()) >= 0) guess = lg.toUpperCase(); } catch (_) {}
    var country = (cur && cur.country) || guess;
    var picked = (cur && cur.interests) || [];
    var edit = mode === 'edit';
    root.innerHTML = '<div class="bd-wrap">' + (edit ? '<button class="bd-x" type="button" data-bd="close" aria-label="Close">\u2715</button>' : '')
      + '<h1>' + (edit ? 'Personal details' : 'Tell us about you') + '</h1>'
      + '<p class="bd-lead">' + (edit ? 'Only you can see these. Change them any time.' : 'This helps us show you the right videos and keeps BMN safe. Only you can see these details, and you can change them later in Settings.') + '</p>'
      + '<div class="bd-card"><span class="bd-l">Your name' + (edit ? '' : ' <span class="bd-req">*</span>') + '</span>'
      + '<label for="bdF">First name</label><input id="bdF" type="text" maxlength="40" autocomplete="given-name" autocapitalize="words" placeholder="First name" value="' + esc(cur && cur.first || '') + '"><div class="bd-err" id="bdErrFirst" role="alert"></div>'
      + '<label for="bdO">Other names</label><input id="bdO" type="text" maxlength="60" autocomplete="additional-name family-name" autocapitalize="words" placeholder="Middle or last names (optional)" value="' + esc(cur && cur.other || '') + '"><div class="bd-err" id="bdErrOther" role="alert"></div></div>'
      + '<div class="bd-card"><span class="bd-l">Birthday <span class="bd-req">*</span></span><div class="bd-dob" role="group" aria-label="Birthday">'
      + '<select id="bdD" aria-label="Day">' + opts(days, +p[2] || '', 'Day') + '</select><select id="bdM" aria-label="Month">' + opts(MONTHS.map(function (m, i) { return [i + 1, m]; }), +p[1] || '', 'Month') + '</select><select id="bdY" aria-label="Year">' + opts(years, +p[0] || '', 'Year') + '</select></div>'
      + '<div class="bd-err" id="bdErrDob" role="alert"></div>'
      + '<label for="bdC">Country or region <span class="bd-req">*</span></label><select id="bdC">' + opts(countries(), country, 'Choose') + '</select><div class="bd-err" id="bdErrCountry" role="alert"></div>'
      + '<label for="bdR">State, province or city</label><input id="bdR" type="text" maxlength="60" autocomplete="address-level1" placeholder="Optional" value="' + esc(cur && cur.region || '') + '"><div class="bd-err" id="bdErrRegion" role="alert"></div>'
      + '<label for="bdG">Gender</label><select id="bdG">' + opts(GENDERS, cur && cur.gender || '') + '</select></div>'
      + '<div class="bd-card"><span class="bd-l">I am here to</span><div class="bd-seg" role="group" aria-label="Why you use BMN">' + INTENTS.map(function (i) { return '<button type="button" class="bd-chip" data-intent="' + i[0] + '" aria-pressed="' + ((cur && cur.intent || 'both') === i[0]) + '">' + esc(i[1]) + '</button>'; }).join('') + '</div></div>'
      + '<div class="bd-card"><span class="bd-l">Interests (pick any)</span><div class="bd-chips" role="group" aria-label="Interests">' + INTERESTS.map(function (i) { return '<button type="button" class="bd-chip" data-int="' + i + '" aria-pressed="' + (picked.indexOf(i) >= 0) + '">' + esc(i) + '</button>'; }).join('') + '</div></div>'
      + '<div class="bd-card"><div class="bd-row"><div><strong>Personalise my feed</strong><small>Use these details to suggest videos and people.</small></div><button type="button" class="bd-sw" role="switch" id="bdP" aria-checked="' + (!cur || cur.personalize !== false) + '" aria-label="Personalise my feed"></button></div></div>'
      + '<div class="bd-err" id="bdErrAll" role="alert"></div>'
      + '<button class="bd-go" type="button" data-bd="save">' + (edit ? 'Save' : 'Continue') + '</button>'
      + (edit ? '' : '<button class="bd-link" type="button" data-bd="out">Sign out</button>')
      + '<p class="bd-note">You must be 13 or older to use BMN.</p></div>';
  }
  function read() {
    var $ = function (s) { return root.querySelector(s); }, g = function (id) { return ($(id) || {}).value || ''; };
    var Y = g('#bdY'), M = g('#bdM'), D = g('#bdD'), pad = function (n) { return ('0' + n).slice(-2); };
    var it = []; root.querySelectorAll('[data-int][aria-pressed="true"]').forEach(function (b) { it.push(b.dataset.int); });
    var ie = root.querySelector('[data-intent][aria-pressed="true"]');
    return { first: g('#bdF'), other: g('#bdO'), requireName: mode !== 'edit', dob: Y && M && D ? Y + '-' + pad(M) + '-' + pad(D) : '', country: g('#bdC'), region: g('#bdR'), gender: g('#bdG'), interests: it, intent: ie ? ie.dataset.intent : 'both', personalize: $('#bdP').getAttribute('aria-checked') === 'true' };
  }
  function underage() {
    root.innerHTML = '<div class="bd-wrap"><div class="bd-block"><h1>BMN is for people 13 and over</h1><p class="bd-lead">We cannot create an account for you right now. You are welcome to come back when you are old enough.</p><button class="bd-go" type="button" data-bd="out">OK</button></div></div>';
  }
  function showErr(e) {
    var set = function (id, t) { var n = root.querySelector(id); if (n) n.textContent = t || ''; };
    set('#bdErrFirst', e.first); set('#bdErrOther', e.other); set('#bdErrDob', e.dob && e.dob !== 'under13' ? e.dob : ''); set('#bdErrCountry', e.country); set('#bdErrRegion', e.region);
  }
  async function signOut() { try { if (window.bmnSignOut) await window.bmnSignOut(); else if (sb()) await sb().auth.signOut(); } catch (_) {} close(true); }
  function close(force) {
    if (!root) return; root.removeAttribute('data-open'); root.dataset.open = '0';
    try { document.body.style.removeProperty('overflow'); lastFocus && lastFocus.focus && lastFocus.focus(); } catch (_) {}
  }
  var busy = false;
  function onClick(ev) {
    var t = ev.target.closest('button'); if (!t) return;
    if (t.dataset.int) { t.setAttribute('aria-pressed', t.getAttribute('aria-pressed') === 'true' ? 'false' : 'true'); return; }
    if (t.dataset.intent) { root.querySelectorAll('[data-intent]').forEach(function (b) { b.setAttribute('aria-pressed', b === t ? 'true' : 'false'); }); return; }
    if (t.id === 'bdP') { t.setAttribute('aria-checked', t.getAttribute('aria-checked') === 'true' ? 'false' : 'true'); return; }
    var a = t.dataset.bd; if (!a) return;
    if (a === 'close') { close(); return; }
    if (a === 'out') { signOut(); return; }
    if (a === 'save') {
      if (busy) return; var v = read(), e = validate(v);
      if (e.dob === 'under13') { underage(); return; }
      showErr(e); if (Object.keys(e).length) { var f = root.querySelector(e.first ? '#bdF' : e.other ? '#bdO' : e.dob ? '#bdD' : '#bdC'); if (f) f.focus(); return; }
      busy = true; t.disabled = true; var all = root.querySelector('#bdErrAll'); all.textContent = '';
      save(v).then(function () { close(); toast(mode === 'edit' ? 'Details saved' : 'Welcome to BMN', 'check'); }).catch(function (err) {
        var m = String(err && err.message || err); all.textContent = /failed to fetch|network|load failed/i.test(m) || navigator.onLine === false ? 'No connection. Check your internet and try again.' : 'We could not save your details: ' + m;
      }).then(function () { busy = false; t.disabled = false; });
    }
  }
  function open(o) {
    o = o || {}; if (!user()) { try { window.requestCommunityAuth && window.requestCommunityAuth('profile'); } catch (_) {} return false; }
    mode = o.mode === 'edit' ? 'edit' : 'signup'; ensureRoot(); lastFocus = document.activeElement;
    if (!root.__bd) { root.addEventListener('click', onClick); root.addEventListener('keydown', function (e) { if (e.key === 'Escape' && mode === 'edit') close(); }); root.__bd = 1; }
    render(get()); root.dataset.open = '1'; try { document.body.style.overflow = 'hidden'; } catch (_) {} root.scrollTop = 0;
    setTimeout(function () { var f = root.querySelector('#bdF'); if (f && mode !== 'edit') f.focus({ preventScroll: true }); }, 80);
    return true;
  }

  /* ---------- ask right after a new account is created ---------- */
  var asked = false;
  function maybeAsk() { if (asked || !needs()) return; asked = true; setTimeout(function () { if (needs()) open({ mode: 'signup' }); else asked = false; }, 500); }
  function hook(c) {
    try { c.auth.onAuthStateChange(function (ev, sess) { if (sess && sess.user && (ev === 'SIGNED_IN' || ev === 'INITIAL_SESSION' || ev === 'TOKEN_REFRESHED' || ev === 'USER_UPDATED')) { if (!window.bmnSession || !window.bmnSession.user || window.bmnSession.user.id !== sess.user.id) window.bmnSession = sess; if (ev === 'SIGNED_IN' || ev === 'INITIAL_SESSION') maybeAsk(); } if (ev === 'SIGNED_OUT') asked = false; }); } catch (_) {}
    try { c.auth.getSession().then(function (r) { if (r && r.data && r.data.session) { if (!window.bmnSession) window.bmnSession = r.data.session; maybeAsk(); } }); } catch (_) {}
  }
  var n = 0, tm = setInterval(function () { if (sb()) { clearInterval(tm); hook(sb()); } else if (++n > 120) clearInterval(tm); }, 125);

  window.BMNDetails = { open: open, get: get, needs: needs, summary: summary, ageOf: ageOf, validate: validate, save: save, countries: countries, MIN_AGE: MIN_AGE };
})();
