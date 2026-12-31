/* BMN New Year moment: a full-screen celebration, shown once on New Year's Eve / New Year's Day (and again from Settings-free: BMNNewYear.open()).
 * Before midnight it is a live countdown to the device's own midnight; at midnight it bursts into "Happy New Year". Fireworks are drawn on one canvas
 * (additive light, trails, gravity), the year is a gold gradient with a slow shimmer, the card is the app's liquid glass. Tap anywhere or the button to leave.
 * Honest bits: the countdown uses this device's clock and time zone; nothing is sent anywhere; it respects "reduce motion" (then it is a calm still card);
 * it pauses when the tab is hidden and stops completely when closed. iPhone/iPad get the full glass + more particles, Android a lighter version.
 * Reversible: delete the <script> tag. */
(function () {
  'use strict';
  var W = window, D = document;
  if (W.BMNNewYear) return;
  var KEY = 'bmn.newyear.seen.';
  var V = null, cv = null, cx = null, raf = 0, tmr = 0, parts = [], rockets = [], last = 0, nextLaunch = 0, state = null, openOpts = {};

  function nowD() { return openOpts.now ? new Date(openOpts.now()) : new Date(); }
  function reduced() { try { return W.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (_) { return false; } }
  function ios() { return D.documentElement.getAttribute('data-bmn-glass-tier') === 'ios'; }
  function ls(k, v) { try { if (v === undefined) return W.localStorage.getItem(k); W.localStorage.setItem(k, v); } catch (_) {} return null; }
  /* the celebration year = the year that starts at the coming (or just passed) midnight */
  function info(d) {
    var y = d.getFullYear(), m = d.getMonth(), day = d.getDate();
    if (m === 11 && day === 31) return { year: y + 1, before: true, target: new Date(y + 1, 0, 1, 0, 0, 0) };
    if (m === 0 && (day === 1 || day === 2)) return { year: y, before: false, target: new Date(y, 0, 1, 0, 0, 0) };
    return null;
  }
  function p2(n) { return (n < 10 ? '0' : '') + n; }

  var CSS = '#bmnNY{position:fixed;inset:0;z-index:2147483400;display:none;overflow:hidden;color:#fff;font-family:-apple-system,BlinkMacSystemFont,"SF Pro Display","Segoe UI",system-ui,sans-serif;-webkit-tap-highlight-color:transparent;touch-action:manipulation}'
    + '#bmnNY.on{display:block}'
    + '#bmnNY .ny-bg{position:absolute;inset:0;background:radial-gradient(120% 80% at 50% 110%,#3a1c71 0%,#1b1040 38%,#07060f 75%);opacity:0;transition:opacity .9s ease}'
    + '#bmnNY.on .ny-bg{opacity:1}'
    + '#bmnNY .ny-bg::after{content:"";position:absolute;inset:-20%;background:radial-gradient(40% 30% at 20% 20%,rgba(255,190,120,.16),transparent 70%),radial-gradient(35% 28% at 85% 30%,rgba(120,160,255,.16),transparent 70%);animation:nyDrift 14s ease-in-out infinite alternate}'
    + '@keyframes nyDrift{to{transform:translate3d(4%,3%,0) scale(1.08)}}'
    + '#bmnNY canvas{position:absolute;inset:0;width:100%;height:100%;display:block}'
    + '#bmnNY .ny-wrap{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:calc(env(safe-area-inset-top,0px) + 24px) 22px calc(env(safe-area-inset-bottom,0px) + 28px);text-align:center;gap:14px}'
    + '#bmnNY .ny-kick{font-size:13px;letter-spacing:.34em;text-transform:uppercase;color:rgba(255,255,255,.72);opacity:0;transform:translateY(10px);animation:nyUp .9s .25s cubic-bezier(.2,.8,.2,1) forwards}'
    + '#bmnNY .ny-year{font-size:min(30vw,148px);line-height:.95;font-weight:800;letter-spacing:-.04em;margin:2px 0 0;background:linear-gradient(100deg,#fff2c2 0%,#ffcf6b 22%,#ff9a62 45%,#ffe9a8 62%,#ffcf6b 80%,#fff2c2 100%);background-size:240% 100%;-webkit-background-clip:text;background-clip:text;color:transparent;-webkit-text-fill-color:transparent;filter:drop-shadow(0 6px 34px rgba(255,170,80,.38));opacity:0;transform:scale(.86) translateY(16px);animation:nyPop 1.1s .35s cubic-bezier(.2,1.2,.3,1) forwards,nyShine 5.5s 1.6s ease-in-out infinite}'
    + '@keyframes nyPop{to{opacity:1;transform:none}}@keyframes nyShine{0%,100%{background-position:100% 0}50%{background-position:0 0}}@keyframes nyUp{to{opacity:1;transform:none}}'
    + '#bmnNY .ny-card{width:min(92vw,380px);margin-top:10px;padding:18px 18px 16px;border-radius:30px;background:rgba(255,255,255,.08);-webkit-backdrop-filter:blur(22px) saturate(1.7);backdrop-filter:blur(22px) saturate(1.7);box-shadow:inset 0 0 0 .5px rgba(255,255,255,.28),inset .8px 1px 0 -.4px rgba(255,255,255,.7),inset -.8px -1px 0 -.4px rgba(255,255,255,.35),0 24px 60px rgba(0,0,0,.45);opacity:0;transform:translateY(18px) scale(.97);animation:nyPop .9s .7s cubic-bezier(.2,.9,.25,1) forwards}'
    + '#bmnNY .ny-msg{font-size:17px;line-height:1.35;font-weight:600;margin:0 0 4px}'
    + '#bmnNY .ny-sub{font-size:13.5px;line-height:1.4;color:rgba(255,255,255,.7);margin:0}'
    + '#bmnNY .ny-cd{display:flex;justify-content:center;gap:10px;margin:2px 0 12px}'
    + '#bmnNY .ny-cd div{min-width:64px;padding:10px 6px 8px;border-radius:18px;background:rgba(255,255,255,.07);box-shadow:inset 0 0 0 .5px rgba(255,255,255,.22)}'
    + '#bmnNY .ny-cd b{display:block;font-size:28px;font-variant-numeric:tabular-nums;font-weight:700;letter-spacing:-.01em}'
    + '#bmnNY .ny-cd small{font-size:10.5px;letter-spacing:.16em;text-transform:uppercase;color:rgba(255,255,255,.6)}'
    + '#bmnNY .ny-go{margin-top:14px;width:100%;border:0;border-radius:999px;padding:14px 18px;font:inherit;font-size:16px;font-weight:700;color:#2a1405;background:linear-gradient(180deg,#ffe3a1,#ffb454);box-shadow:inset 0 1px 0 rgba(255,255,255,.7),0 10px 28px rgba(255,160,60,.38);cursor:pointer;transition:transform .35s cubic-bezier(.34,1.56,.64,1)}'
    + '#bmnNY .ny-go:active{transform:scale(.95)}'
    + '#bmnNY .ny-x{position:absolute;top:calc(env(safe-area-inset-top,0px) + 14px);right:14px;width:40px;height:40px;border:0;border-radius:50%;color:#fff;font-size:20px;background:rgba(255,255,255,.12);-webkit-backdrop-filter:blur(14px);backdrop-filter:blur(14px);box-shadow:inset 0 0 0 .5px rgba(255,255,255,.3);cursor:pointer}'
    + 'html:not([data-bmn-glass-tier="ios"]) #bmnNY .ny-card,html:not([data-bmn-glass-tier="ios"]) #bmnNY .ny-x{-webkit-backdrop-filter:none;backdrop-filter:none;background:rgba(30,22,60,.78)}'
    + '@media (prefers-reduced-motion:reduce){#bmnNY .ny-bg::after,#bmnNY .ny-year{animation:none!important}#bmnNY .ny-kick,#bmnNY .ny-year,#bmnNY .ny-card{opacity:1!important;transform:none!important;animation:none!important}}';

  function build() {
    if (V) return;
    var s = D.createElement('style'); s.id = 'bmnNYCss'; s.textContent = CSS; D.head.appendChild(s);
    V = D.createElement('div'); V.id = 'bmnNY'; V.setAttribute('role', 'dialog'); V.setAttribute('aria-label', 'New Year celebration');
    V.innerHTML = '<div class="ny-bg"></div><canvas aria-hidden="true"></canvas><button type="button" class="ny-x" data-ny="close" aria-label="Close">\u00d7</button>'
      + '<div class="ny-wrap"><div class="ny-kick" id="nyKick"></div><div class="ny-year" id="nyYear"></div>'
      + '<div class="ny-card"><div id="nyCd" class="ny-cd"></div><p class="ny-msg" id="nyMsg"></p><p class="ny-sub" id="nySub"></p><button type="button" class="ny-go" data-ny="close" id="nyGo"></button></div></div>';
    (D.getElementById('lgtt') || D.body).appendChild(V);   /* inside #lgtt: in Community the site hides other body-level elements */
    cv = V.querySelector('canvas');
    V.addEventListener('click', function (e) { var t = e.target; if (t.closest && t.closest('[data-ny="close"]')) close(); else if (t === cv || (t.classList && (t.classList.contains('ny-wrap') || t.classList.contains('ny-bg')))) burstAt(e.clientX, e.clientY, 1.15); });
  }

  /* ---------- fireworks ---------- */
  var PAL = [[255, 214, 120], [255, 160, 90], [255, 120, 160], [150, 190, 255], [190, 150, 255], [120, 235, 220], [255, 255, 255]];
  function size() {
    var dpr = Math.min(W.devicePixelRatio || 1, ios() ? 2 : 1.5);
    cv.width = Math.round(V.clientWidth * dpr); cv.height = Math.round(V.clientHeight * dpr); cx = cv.getContext('2d'); cx.setTransform(dpr, 0, 0, dpr, 0, 0); cv._dpr = dpr;
  }
  function burstAt(x, y, k) {
    var base = PAL[(Math.random() * PAL.length) | 0], alt = PAL[(Math.random() * PAL.length) | 0], n = Math.round((ios() ? 84 : 46) * (k || 1)), ring = Math.random() < .35;
    for (var i = 0; i < n; i++) {
      var a = (i / n) * Math.PI * 2 + Math.random() * .08, sp = ring ? 3.1 + Math.random() * .25 : 1.2 + Math.random() * 3.6, c = (i % 3 === 0) ? alt : base;
      parts.push({ x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 1, dec: .008 + Math.random() * .010, c: c, r: 1.1 + Math.random() * 1.5 });
    }
    if (parts.length > 900) parts.splice(0, parts.length - 900);
    try { if (W.navigator.vibrate && !ios()) W.navigator.vibrate(8); } catch (_) {}
  }
  function launch() {
    var w = V.clientWidth, h = V.clientHeight, tx = w * (.12 + Math.random() * .76), ty = h * (.1 + Math.random() * .38);
    rockets.push({ x: w * (.3 + Math.random() * .4), y: h + 6, tx: tx, ty: ty, vx: 0, vy: -(8 + Math.random() * 2.5), tr: [] });
    var r = rockets[rockets.length - 1]; r.vx = (tx - r.x) / (Math.abs(ty - r.y) / Math.abs(r.vy));
  }
  function frame(t) {
    raf = W.requestAnimationFrame(frame);
    if (D.hidden) return;
    var dt = Math.min(2, (t - (last || t)) / 16.7 || 1); last = t;
    cx.globalCompositeOperation = 'destination-out'; cx.fillStyle = 'rgba(0,0,0,' + (0.2 * dt).toFixed(3) + ')'; cx.fillRect(0, 0, V.clientWidth, V.clientHeight);
    cx.globalCompositeOperation = 'lighter';
    if (t > nextLaunch && rockets.length < 3) { launch(); nextLaunch = t + (state && state.rush ? 220 : 650) + Math.random() * (state && state.rush ? 300 : 900); }
    for (var i = rockets.length - 1; i >= 0; i--) {
      var r = rockets[i]; r.x += r.vx * dt; r.y += r.vy * dt; r.vy += .06 * dt; r.tr.push(r.x, r.y); if (r.tr.length > 14) r.tr.splice(0, 2);
      cx.strokeStyle = 'rgba(255,225,170,.8)'; cx.lineWidth = 2; cx.beginPath(); cx.moveTo(r.tr[0], r.tr[1]); for (var j = 2; j < r.tr.length; j += 2) cx.lineTo(r.tr[j], r.tr[j + 1]); cx.stroke();
      if (r.y <= r.ty || r.vy >= -1) { burstAt(r.x, r.y, 1); rockets.splice(i, 1); }
    }
    for (var k = parts.length - 1; k >= 0; k--) {
      var p = parts[k]; p.vx *= .985; p.vy = p.vy * .985 + .035 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.life -= p.dec * dt;
      if (p.life <= 0) { parts.splice(k, 1); continue; }
      var a = Math.max(0, p.life), rad = p.r * (.6 + a * .6);
      cx.fillStyle = 'rgba(' + p.c[0] + ',' + p.c[1] + ',' + p.c[2] + ',' + (a * .95).toFixed(3) + ')'; cx.beginPath(); cx.arc(p.x, p.y, rad, 0, 6.2832); cx.fill();
    }
  }

  /* ---------- content ---------- */
  function paint() {
    var d = nowD(), inf = info(d), yr = inf ? inf.year : (openOpts.year || d.getFullYear() + (d.getMonth() === 11 ? 1 : 0));
    var before = inf ? (inf.before && d < inf.target) : false;
    if (state && state.before && !before) { state.rush = true; for (var i = 0; i < 6; i++) burstAt(V.clientWidth * (.15 + Math.random() * .7), V.clientHeight * (.12 + Math.random() * .35), 1.25); setTimeout(function () { if (state) state.rush = false; }, 9000); }
    state = state || { rush: false }; state.before = before;
    D.getElementById('nyYear').textContent = String(yr);
    D.getElementById('nyKick').textContent = before ? 'The countdown to' : 'Happy New Year';
    var cd = D.getElementById('nyCd'), msg = D.getElementById('nyMsg'), sub = D.getElementById('nySub'), go = D.getElementById('nyGo');
    if (before) {
      var ms = Math.max(0, inf.target - d), h = Math.floor(ms / 3600000), m = Math.floor(ms / 60000) % 60, s = Math.floor(ms / 1000) % 60;
      cd.style.display = ''; cd.innerHTML = '<div><b>' + p2(h) + '</b><small>hours</small></div><div><b>' + p2(m) + '</b><small>min</small></div><div><b>' + p2(s) + '</b><small>sec</small></div>';
      msg.textContent = 'Almost ' + yr + '.'; sub.textContent = 'Thank you for building this community with us. Stay on, the fireworks are on us at midnight.'; go.textContent = 'Continue to BMN';
    } else {
      cd.style.display = 'none'; cd.innerHTML = '';
      msg.textContent = 'Welcome to ' + yr + '.'; sub.textContent = 'New stories, new friends, new moments. Thank you for being part of BMN. Make it yours.'; go.textContent = 'Let\u2019s go';
    }
  }

  function open(opts) {
    openOpts = opts || {}; build();
    if (V.classList.contains('on')) return;
    V.classList.add('on'); state = null; paint();
    if (!reduced()) { size(); parts = []; rockets = []; last = 0; nextLaunch = 0; W.addEventListener('resize', size); raf = W.requestAnimationFrame(frame); setTimeout(function () { if (V && V.classList.contains('on')) { burstAt(V.clientWidth * .5, V.clientHeight * .3, 1.4); } }, 500); }
    tmr = setInterval(paint, 1000);
    try { var inf = info(nowD()); ls(KEY + (inf ? inf.year : 'x'), '1'); } catch (_) {}
  }
  function close() {
    if (!V || !V.classList.contains('on')) return false;
    V.classList.remove('on'); W.cancelAnimationFrame(raf); raf = 0; clearInterval(tmr); tmr = 0; W.removeEventListener('resize', size); parts = []; rockets = []; state = null;
    try { cx && cx.clearRect(0, 0, cv.width, cv.height); } catch (_) {}
    return true;
  }

  /* shown once, a little after the app is up, only during New Year's Eve / New Year's Day / the day after */
  function auto() {
    var inf = info(new Date()); if (!inf || ls(KEY + inf.year) === '1') return;
    if (!D.getElementById('lgtt') || D.hidden) { setTimeout(auto, 4000); return; }
    var st = D.getElementById('bmsView'); if (st && st.getBoundingClientRect().width > 40) { setTimeout(auto, 6000); return; }   /* never over a story that is playing */
    open();
  }
  W.__bmnNewYearStepBack = function () { return close(); };   /* browser Back / edge swipe (bmn-backguard.js) */
  W.BMNNewYear = { open: open, close: close, info: info, _auto: auto };
  setTimeout(auto, 3800);
})();
