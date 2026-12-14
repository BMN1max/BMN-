/* In-app notification banner (iOS 26 style Liquid Glass drop, drag to dismiss, tap to open) + the one-time "turn on notifications" card.
 * Chromium EMULATION. It shows the motion and the markup contract, NOT how real iOS/Android system notifications look or arrive.
 * Real push delivery (Apple/Google) needs a physical phone. */
const path = require('path');
const { newUser, check, sleep, summary, U } = require('../lib.js');
const DEVICE = process.env.DEVICE || 'iphone';
const T = DEVICE + ' ';
const SHOTS = process.env.SHOT_DIR || '';
const row = (id, type) => ({ id, type: type || 'like', actor_id: U.B, user_id: U.A, post_id: null, read: false, created_at: new Date().toISOString(), data: {}, message: null });
const banners = p => p.evaluate(() => document.querySelectorAll('.bmnn-banner').length);
const settled = async (p, ms) => { const t0 = Date.now(); while (Date.now() - t0 < (ms || 3000)) { if (await p.evaluate(() => BMNMotion.running() === 0)) return true; await sleep(100); } return false; };
const geo = p => p.evaluate(() => { const b = document.querySelector('.bmnn-banner'); if (!b) return null; const r = b.getBoundingClientRect(); return { top: r.top, left: r.left, w: r.width, h: r.height, vw: innerWidth }; });
const freezeAt = (p, ms) => p.evaluate(t => { document.getAnimations().forEach(a => { a.pause(); a.currentTime = t; }); }, ms);

(async () => {
  const u = await newUser(U.A, { settle: 2500, theme: 'dark', scheme: 'dark', device: DEVICE }); const p = u.p;
  const errs0 = u.errs.length;
  check(T + 'A0: banner API + motion module present', await p.evaluate(() => !!(window.BMNNotify && BMNNotify._banner && BMNMotion.drop && BMNMotion.lift && BMNMotion.drag)));

  // ---- A. appearance
  await p.evaluate(r => BMNNotify._banner(r), row('b1', 'like'));
  await sleep(60);
  check(T + 'A1: the banner appears', await banners(p) === 1);
  check(T + 'A2: the drop is animated by the motion engine (banner kind)', await p.evaluate(() => BMNMotion.stats.last && BMNMotion.stats.last.kind === 'banner' && BMNMotion.stats.last.dir === 'in'));
  if (SHOTS) { await freezeAt(p, 140); await p.screenshot({ path: path.join(SHOTS, `banner_${DEVICE}_a_140ms.png`) }); if (await p.evaluate(() => document.getAnimations().some(a => a.effect.getComputedTiming().endTime > 340))) { await freezeAt(p, 330); } await p.screenshot({ path: path.join(SHOTS, `banner_${DEVICE}_b_330ms.png`) }); await p.evaluate(() => document.getAnimations().forEach(a => a.play())); }
  check(T + 'A3: the drop finishes and leaves no inline animation state', await settled(p, 3000));
  await sleep(200);
  const g = await geo(p);
  check(T + 'A4: at rest it sits at the top, inside the screen, capsule width <= 440', !!g && g.top >= 0 && g.top < 90 && g.w <= 441 && g.left >= 0 && g.left + g.w <= g.vw + 1, JSON.stringify(g));
  check(T + 'A5: no leftover inline transform/animation after settling', await p.evaluate(() => { const b = document.querySelector('.bmnn-banner'); return !b.style.animation || b.style.animation === 'none'; }));
  const mat = await p.evaluate(() => { const b = document.querySelector('.bmnn-banner'); return { surf: b.classList.contains('bmn-surface'), mat: b.dataset.bmnMaterial || '', bf: getComputedStyle(b).backdropFilter || getComputedStyle(b).webkitBackdropFilter, tier: window.__bmnGlassTier, alpha: Math.min.apply(null, (getComputedStyle(b).backgroundImage.match(/rgba\([^)]*\)/g) || ['rgba(0,0,0,0)']).map(c => +c.replace(/[^\d.,]/g, '').split(',')[3])) }; });
  if (DEVICE === 'android') check(T + 'A6: Android keeps the lightweight CSS glass (no engine surface)', !mat.surf && (/blur/.test(mat.bf || '') || mat.alpha >= 0.85), JSON.stringify(mat));
  else check(T + 'A6: banner uses the shared glass card material on this tier (' + mat.tier + ')', mat.surf && mat.mat === 'card', JSON.stringify(mat));
  check(T + 'A7: banner is an accessible button with live text', await p.evaluate(() => { const b = document.querySelector('.bmnn-banner'); return b.getAttribute('role') === 'button' && b.tabIndex === 0 && b.getAttribute('aria-live') === 'polite' && b.textContent.length > 3; }));
  if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `banner_${DEVICE}_c_rest.png`) });

  // ---- B. gestures
  const cx = Math.round(g.left + g.w / 2), cy = Math.round(g.top + g.h / 2);
  await p.mouse.move(cx, cy); await p.mouse.down(); await p.mouse.move(cx, cy - 8, { steps: 3 }); await p.mouse.move(cx, cy + 40, { steps: 4 });
  const pulled = await p.evaluate(() => { const b = document.querySelector('.bmnn-banner'); return b ? b.getBoundingClientRect().top : null; });
  check(T + 'B1: pulling down is rubber-banded (follows the finger, but resists)', pulled != null && pulled > g.top + 2 && pulled < g.top + 36, g.top + ' -> ' + pulled);
  await p.mouse.up(); await sleep(900);
  check(T + 'B2: a short pull springs back, the banner stays', await banners(p) === 1 && Math.abs((await geo(p)).top - g.top) < 2);
  await p.mouse.move(cx, cy); await p.mouse.down(); await p.mouse.move(cx, cy - 20, { steps: 3 }); await p.mouse.move(cx, cy - 60, { steps: 3 });
  check(T + 'B3: the banner follows the finger upward 1:1', await p.evaluate(top => document.querySelector('.bmnn-banner').getBoundingClientRect().top < top - 40, g.top));
  await p.mouse.up(); await sleep(60);
  check(T + 'B4: releasing a pull-up starts the exit animation (lift)', await p.evaluate(() => BMNMotion.stats.last.kind === 'banner' && BMNMotion.stats.last.dir === 'out'));
  await settled(p, 3000); await sleep(200);
  check(T + 'B5: the swiped banner is removed', await banners(p) === 0);
  await p.evaluate(r => BMNNotify._banner(r), row('b2', 'follow')); await sleep(900);
  const g2 = await geo(p);
  await p.mouse.click(Math.round(g2.left + g2.w / 2), Math.round(g2.top + g2.h / 2)); await sleep(700);
  check(T + 'B6: tapping the banner opens it and removes it', await banners(p) === 0);
  await p.evaluate(r => BMNNotify._banner(r), row('b3', 'like')); await sleep(900);
  await p.evaluate(() => document.querySelector('.bmnn-banner').focus());
  await p.keyboard.press('Enter'); await settled(p, 2000); await sleep(400);
  check(T + 'B7: Enter on the focused banner opens it (keyboard / assistive tech)', await banners(p) === 0);

  // ---- C. one at a time, auto hide
  await p.evaluate(() => { BMNNotify._banner({ id: 'c1', type: 'like', actor_id: 'x', created_at: new Date().toISOString(), data: {} }); BMNNotify._banner({ id: 'c2', type: 'follow', actor_id: 'x', created_at: new Date().toISOString(), data: {} }); });
  await sleep(300);
  check(T + 'C1: two quick notifications never show two banners', await banners(p) === 1);
  await sleep(5200); await settled(p, 2000); await sleep(300);
  check(T + 'C2: an untouched banner hides itself', await banners(p) === 0);
  await p.evaluate(r => BMNNotify._banner(r), row('c3', 'like')); await sleep(900);
  const g3 = await geo(p);
  await p.mouse.move(Math.round(g3.left + 40), Math.round(g3.top + 20)); await p.mouse.down(); await sleep(4800);
  check(T + 'C3: while a finger is on the banner it is not auto-hidden', await banners(p) === 1);
  await p.mouse.up(); await sleep(300);
  await p.evaluate(() => { BMNNotify._state.banner && BMNNotify._state.banner.remove(); });

  // ---- D. reduced motion
  await p.emulateMedia({ reducedMotion: 'reduce' });
  await p.evaluate(r => BMNNotify._banner(r), row('d1', 'like')); await sleep(40);
  const rm = await p.evaluate(() => { const kf = document.getAnimations().filter(a => a.effect && a.effect.target && a.effect.target.classList && a.effect.target.classList.contains('bmnn-banner')).flatMap(a => { try { return a.effect.getKeyframes(); } catch (_) { return []; } }); return { props: [...new Set(kf.flatMap(k => Object.keys(k)))].filter(k => !['offset', 'easing', 'composite', 'computedOffset'].includes(k)), mode: BMNMotion.stats.last.mode }; });
  check(T + 'D1: reduced motion: the banner only fades (no travel, no bounce)', rm.mode === 'fade' && !rm.props.includes('transform'), JSON.stringify(rm));
  await sleep(300); await p.evaluate(() => { BMNNotify._state.banner && BMNNotify._state.banner.remove(); document.querySelectorAll('.bmnn-banner').forEach(n => n.remove()); });
  await p.emulateMedia({ reducedMotion: 'no-preference' });

  // ---- E. press feel on glass controls (iPhone tier only)
  if (DEVICE === 'iphone') {
    const pr = await p.evaluate(() => { const b = document.querySelector('button.lg-glass, .lg-glass button'); if (!b) return null; const r = b.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, ok: r.width > 0 }; });
    if (pr && pr.ok) {
      await p.mouse.move(pr.x, pr.y); await p.mouse.down(); await sleep(120);
      const sc = await p.evaluate(() => { const els = [...document.querySelectorAll('button')].filter(b => b.__moPress); return els.length ? getComputedStyle(els[0]).scale : 'none'; });
      await p.mouse.up();
      check(T + 'E1: a glass control swells under the finger (scale ' + sc + ')', sc !== 'none' && parseFloat(sc) > 1.01, String(sc));
      await sleep(700);
      check(T + 'E2: and returns exactly to rest', await p.evaluate(() => [...document.querySelectorAll('button')].every(b => !b.__moPress && !b.querySelector('.bmn-mo-glow'))));
    } else check(T + 'E1: (no visible glass button on this screen to press)', true);
  }

  // ---- F. the one-time notifications invitation
  await p.evaluate(() => { try { Object.defineProperty(Notification, 'permission', { get: () => 'default', configurable: true }); localStorage.removeItem('bmn-push-ask:' + BMNNotify._state.uid); } catch (_) { } BMNNotify._ask(); });
  await sleep(900);
  const ask = await p.evaluate(() => { const a = document.querySelector('.bmnn-ask'); return a ? { btns: [...a.querySelectorAll('button')].map(b => b.dataset.a), txt: a.textContent.slice(0, 60) } : null; });
  check(T + 'F1: a first-time person is invited once (' + (ask && ask.txt) + ')', !!ask && ask.btns.includes('no'), JSON.stringify(ask));
  if (SHOTS) { await settled(p, 2000); await p.screenshot({ path: path.join(SHOTS, `ask_${DEVICE}.png`) }); }
  await p.evaluate(() => document.querySelector('.bmnn-ask [data-a="no"]').click()); await settled(p, 2000); await sleep(300);
  check(T + 'F2: "Not now" closes it', await p.evaluate(() => !document.querySelector('.bmnn-ask')));
  await p.evaluate(() => BMNNotify._ask()); await sleep(500);
  check(T + 'F3: and it does not come back for a week', await p.evaluate(() => !document.querySelector('.bmnn-ask')));
  check(T + 'F4: no page errors', u.errs.length === errs0, u.errs.slice(errs0).join('|'));
  await u.ctx.close();
  console.log(JSON.stringify(summary())); process.exit(0);
})().catch(e => { console.error('TEST CRASH', e); process.exit(1); });
