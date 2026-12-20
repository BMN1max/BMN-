(function () {
  'use strict';
  var PREFIX = 'bmn_return_greeting_v3:';
  var IDLE_MS = 6 * 60 * 60 * 1000;
  var COOLDOWN_MS = 24 * 60 * 60 * 1000;
  var NEW_ACCOUNT_MS = 24 * 60 * 60 * 1000;
  var activeId = '';
  var shownThisPage = false;
  var messages = [
    ['Hey {name} 👋', 'How’s your day going? Hope you’re doing good.'],
    ['Hey {name} ✨', 'Been a little while! Hope life has been treating you well.'],
    ['Good morning, {name} ☀️', 'A fresh day, fresh energy. Hope something good finds you today.'],
    ['Good afternoon, {name} 🌤️', 'Just checking in. Hope your day is going smoothly.'],
    ['Good evening, {name} 🌙', 'Hope today gave you at least one reason to smile.'],
    ['What’s going on, {name}? 😄', 'Good to have you around again. Your feed is waiting.'],
    ['Welcome back, {name} 💫', 'Take a little break, catch up, and enjoy your time on BMN.'],
    ['Hey you, {name} 🤍', 'Hope you’re keeping well. There’s always something new to discover.'],
    ['Nice to see you, {name} 🙌', 'Settle in, catch up with your people, and enjoy the feed.'],
    ['How far, {name}? 🇳🇬', 'Hope everything is moving well. Good to have you back on BMN.']
  ];
  function storageGet(k) { try { return Number(localStorage.getItem(k) || 0); } catch (_) { return 0; } }
  function storageSet(k, v) { try { localStorage.setItem(k, String(v)); } catch (_) {} }
  function cleanName(v) { return String(v || '').trim().replace(/^@/, '').split(/\s+/)[0].slice(0, 28); }
  function getName(user) {
    var m = user && user.user_metadata || {};
    return cleanName(m.display_name || m.full_name || m.username || m.name || (user.email || '').split('@')[0]) || 'there';
  }
  function timeGreeting(name) {
    var h = new Date().getHours();
    if (h >= 5 && h < 12) return ['Good morning, ' + name + ' ☀️', 'Hope your day is off to a lovely start.'];
    if (h >= 12 && h < 17) return ['Good afternoon, ' + name + ' 🌤️', 'Hope everything is going smoothly today.'];
    if (h >= 17 && h < 22) return ['Good evening, ' + name + ' 🌙', 'Hope you’ve had a good day so far.'];
    return ['Still up, ' + name + '? 🌙', 'Hope you’re doing okay. Take your time and enjoy BMN.'];
  }
  function choose(user, key) {
    var name = getName(user), now = Date.now(), previous = storageGet(key + ':message');
    var pool = messages.map(function (m) { return [m[0].replace('{name}', name), m[1]]; });
    pool.push(timeGreeting(name));
    var index = Math.floor(Math.random() * pool.length);
    if (String(index) === String(previous)) index = (index + 1) % pool.length;
    storageSet(key + ':message', index);
    return pool[index];
  }
  function addStyles() {
    if (document.getElementById('bmnReturnGreetingCss')) return;
    var s = document.createElement('style');
    s.id = 'bmnReturnGreetingCss';
    s.textContent = '@keyframes bmnRGIn{from{opacity:0;transform:translateY(18px) scale(.96)}to{opacity:1;transform:translateY(0) scale(1)}}@keyframes bmnRGGlow{0%,100%{opacity:.35;transform:scale(.94)}50%{opacity:.75;transform:scale(1.08)}}#bmnWelcomePopup{position:fixed;inset:0;z-index:2147483645;display:grid;place-items:center;padding:22px;background:rgba(3,5,12,.48);-webkit-backdrop-filter:blur(13px) saturate(1.15);backdrop-filter:blur(13px) saturate(1.15);animation:bmnRGFade .22s ease both}@keyframes bmnRGFade{from{opacity:0}to{opacity:1}}#bmnWelcomePopup .bmn-rg-card{position:relative;isolation:isolate;overflow:hidden;width:min(100%,390px);padding:28px 24px 22px;border-radius:30px;color:#f8f9ff;text-align:center;background:linear-gradient(145deg,rgba(31,35,55,.97),rgba(9,12,24,.98));border:1px solid rgba(255,255,255,.18);box-shadow:0 26px 85px rgba(0,0,0,.48),inset 0 1px 0 rgba(255,255,255,.14);animation:bmnRGIn .55s cubic-bezier(.16,1,.3,1) both}.bmn-rg-card:before{content:"";position:absolute;z-index:-1;width:190px;height:190px;top:-100px;right:-60px;border-radius:50%;background:radial-gradient(circle,rgba(244,190,78,.34),transparent 70%);animation:bmnRGGlow 4s ease-in-out infinite}.bmn-rg-mark{width:58px;height:58px;margin:0 auto 17px;display:grid;place-items:center;border-radius:20px;background:linear-gradient(145deg,rgba(246,194,91,.24),rgba(255,255,255,.06));border:1px solid rgba(255,220,150,.27);font-size:29px;box-shadow:0 8px 30px rgba(235,177,63,.12)}#bmnWelcomePopup h2{margin:0 0 10px;font-size:25px;line-height:1.16;letter-spacing:-.045em;font-weight:780}#bmnWelcomePopup p{margin:0 auto 22px;max-width:300px;color:rgba(244,246,255,.76);font-size:14px;line-height:1.6}#bmnWelcomePopup .bmn-rg-actions{display:flex;justify-content:center;gap:10px}#bmnWelcomePopup button{min-height:44px;padding:0 21px;border-radius:999px;font-size:13px;font-weight:750}#bmnWelcomePopup .bmn-rg-go{border:0;background:linear-gradient(135deg,#f4c35b,#e5a82c);color:#17130b;box-shadow:0 7px 24px rgba(229,168,44,.2)}#bmnWelcomePopup .bmn-rg-cancel{color:#f4f5fa;background:rgba(255,255,255,.07);border:1px solid rgba(255,255,255,.14)}#bmnWelcomePopup button:focus-visible{outline:3px solid #fff;outline-offset:4px}@media(prefers-reduced-motion:reduce){#bmnWelcomePopup,#bmnWelcomePopup .bmn-rg-card,#bmnWelcomePopup .bmn-rg-mark{animation:none!important}}';
    document.head.appendChild(s);
  }
  function close() {
    var root = document.getElementById('bmnWelcomePopup');
    if (!root) return;
    root.style.transition = 'opacity .18s ease, transform .18s ease';
    root.style.opacity = '0';
    root.style.transform = 'scale(1.02)';
    setTimeout(function () { if (root.parentNode) root.remove(); }, 190);
  }
  function show(user, key) {
    if (shownThisPage || document.getElementById('bmnWelcomePopup')) return;
    shownThisPage = true;
    var greeting = choose(user, key);
    addStyles();
    var root = document.createElement('div');
    root.id = 'bmnWelcomePopup';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-labelledby', 'bmnWelcomeTitle');
    root.innerHTML = '<section class="bmn-rg-card"><div class="bmn-rg-mark" aria-hidden="true">👋</div><h2 id="bmnWelcomeTitle"></h2><p></p><div class="bmn-rg-actions"><button type="button" class="bmn-rg-go">Continue to feed</button><button type="button" class="bmn-rg-cancel">Cancel</button></div></section>';
    root.querySelector('h2').textContent = greeting[0];
    root.querySelector('p').textContent = greeting[1];
    root.addEventListener('click', function (e) {
      if (e.target === root || e.target.closest('button')) close();
    });
    document.addEventListener('keydown', function onKey(e) {
      if (e.key === 'Escape' && document.getElementById('bmnWelcomePopup')) close();
      if (!document.getElementById('bmnWelcomePopup')) document.removeEventListener('keydown', onKey);
    });
    document.body.appendChild(root);
    var b = root.querySelector('.bmn-rg-go');
    if (b) b.focus({ preventScroll: true });
  }
  async function evaluate(user) {
    if (!user || !user.id || shownThisPage) return;
    var now = Date.now();
    var created = Date.parse(user.created_at || '');
    // First-day accounts are deliberately excluded; this is a returning-member greeting only.
    if (!created || !isFinite(created) || now - created < NEW_ACCOUNT_MS) return;
    var key = PREFIX + user.id;
    var lastSeen = storageGet(key + ':seen');
    var lastShown = storageGet(key + ':shown');
    var returningAfterIdle = !lastSeen || (now - lastSeen >= IDLE_MS);
    var cooldownPassed = !lastShown || (now - lastShown >= COOLDOWN_MS);

    // Always record a visit, but never move the last-shown timestamp unless a greeting is actually displayed.
    storageSet(key + ':seen', now);
    if (!returningAfterIdle || !cooldownPassed) return;

    storageSet(key + ':shown', now);
    show(user, key);
  }
  function currentSession() {
    var s = window.bmnSession;
    if (s && s.user) evaluate(s.user);
  }
  function hook() {
    var c = window.bmnSupabase;
    if (!c || !c.auth) return false;
    try {
      c.auth.onAuthStateChange(function (event, session) {
        if (session && session.user) {
          if (event === 'SIGNED_IN' || event === 'INITIAL_SESSION') evaluate(session.user);
        } else if (event === 'SIGNED_OUT') {
          activeId = '';
          shownThisPage = false;
          close();
        }
      });
    } catch (_) {}
    try {
      c.auth.getSession().then(function (r) {
        var session = r && r.data && r.data.session;
        if (session && session.user) evaluate(session.user);
      }).catch(function () {});
    } catch (_) {}
    return true;
  }
  var attempts = 0;
  var timer = setInterval(function () {
    attempts++;
    currentSession();
    if (hook() || attempts >= 80) clearInterval(timer);
  }, 250);
  window.addEventListener('bmn:details', currentSession);
})();