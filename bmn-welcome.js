(function () {
  'use strict';
  var KEY = 'bmn_welcome_seen_v1';
  function start() {
    try {
      if (sessionStorage.getItem(KEY) === '1') return;
      sessionStorage.setItem(KEY, '1');
    } catch (_) {}
    if (document.getElementById('bmnWelcomePopup')) return;

    var css = document.createElement('style');
    css.id = 'bmnWelcomePopupCss';
    css.textContent = '@keyframes bmnWelcomeWhoosh{0%{opacity:0;transform:translate3d(0,34px,0) scale(.94);filter:blur(12px)}55%{opacity:1;filter:blur(0)}100%{opacity:1;transform:translate3d(0,0,0) scale(1);filter:blur(0)}}@keyframes bmnWelcomeSweep{0%{transform:translateX(-130%) skewX(-22deg);opacity:0}25%{opacity:.6}100%{transform:translateX(240%) skewX(-22deg);opacity:0}}#bmnWelcomePopup{position:fixed;inset:0;z-index:2147483645;display:grid;place-items:center;padding:24px;background:rgba(3,5,12,.48);-webkit-backdrop-filter:blur(12px);backdrop-filter:blur(12px);opacity:0;animation:bmnWelcomeFade .25s ease-out forwards}@keyframes bmnWelcomeFade{to{opacity:1}}#bmnWelcomePopup .bmn-welcome-card{position:relative;overflow:hidden;width:min(100%,410px);padding:30px 25px 24px;border-radius:28px;color:#f8f9ff;background:linear-gradient(145deg,rgba(28,34,54,.98),rgba(10,13,24,.98));border:1px solid rgba(255,255,255,.2);box-shadow:0 28px 90px rgba(0,0,0,.48),inset 0 1px 0 rgba(255,255,255,.13);text-align:center;animation:bmnWelcomeWhoosh .7s cubic-bezier(.16,1,.3,1) both}#bmnWelcomePopup .bmn-welcome-card:before{content:\"\";position:absolute;top:-30%;left:0;width:42%;height:160%;background:linear-gradient(90deg,transparent,rgba(255,255,255,.13),transparent);animation:bmnWelcomeSweep 1.05s .12s ease-out both;pointer-events:none}#bmnWelcomePopup .bmn-welcome-mark{display:grid;place-items:center;width:58px;height:58px;margin:0 auto 17px;border-radius:19px;background:linear-gradient(145deg,rgba(255,255,255,.18),rgba(255,255,255,.05));border:1px solid rgba(255,255,255,.2);font-size:28px}#bmnWelcomePopup h2{margin:0 0 10px;font-size:27px;line-height:1.12;letter-spacing:-.04em}#bmnWelcomePopup p{margin:0 auto 23px;max-width:310px;color:rgba(245,247,255,.78);font-size:15px;line-height:1.55}#bmnWelcomePopup button{min-height:46px;padding:0 25px;border:0;border-radius:999px;background:linear-gradient(135deg,#f4c35b,#e5a82c);color:#17130b;font-size:14px;font-weight:800;box-shadow:0 7px 24px rgba(229,168,44,.2)}#bmnWelcomePopup button:focus-visible{outline:3px solid #fff;outline-offset:4px}@media(prefers-reduced-motion:reduce){#bmnWelcomePopup,#bmnWelcomePopup .bmn-welcome-card,#bmnWelcomePopup .bmn-welcome-card:before{animation:none!important;filter:none!important}}';
    document.head.appendChild(css);
    var root = document.createElement('div');
    root.id = 'bmnWelcomePopup';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-labelledby', 'bmnWelcomeTitle');
    root.innerHTML = '<section class="bmn-welcome-card"><div class="bmn-welcome-mark" aria-hidden="true">✦</div><h2 id="bmnWelcomeTitle">Welcome to BMN</h2><p>Hope you’re having a good day. Whatever today brings, we’re glad you’re here. Take a moment, find your people, and enjoy your time on BMN.</p><button type="button" id="bmnWelcomeContinue">Let’s go</button></section>';
    function close() {
      if (!root.isConnected) return;
      root.style.transition = 'opacity .2s ease, transform .2s ease';
      root.style.opacity = '0';
      root.style.transform = 'scale(1.02)';
      setTimeout(function () { root.remove(); }, 220);
    }
    root.addEventListener('click', function (e) { if (e.target === root || e.target.closest('#bmnWelcomeContinue')) close(); });
    document.addEventListener('keydown', function onKey(e) {
      if (e.key === 'Escape' && root.isConnected) { close(); document.removeEventListener('keydown', onKey); }
    });
    document.body.appendChild(root);
    var button = document.getElementById('bmnWelcomeContinue');
    if (button) button.focus({ preventScroll: true });
  }
  function schedule() {
    var tries = 0;
    var timer = setInterval(function () {
      tries++;
      var starting = document.documentElement.classList.contains('bmn-starting');
      if (!starting || tries >= 12) {
        clearInterval(timer);
        setTimeout(start, 450);
      }
    }, 500);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', schedule, { once: true });
  else schedule();
})();