/* Sound must stop when you leave the FYP: every page / overlay / background state is visited with sound ON and any audible
 * media element (in the DOM or detached, e.g. new Audio()) is reported. Chromium emulation only. TEST ONLY. DEVICE=iphone|android|desktop */
const { newUser, check, sleep, summary, U } = require('../lib.js');
const { seed } = require('./seed.js');
const DEV = process.env.DEVICE || 'iphone';
const T = DEV + ' ';
const INIT = `(function(){var S=window.__media=new Set(),op=HTMLMediaElement.prototype.play;HTMLMediaElement.prototype.play=function(){S.add(this);return op.apply(this,arguments)};
 var OA=window.Audio;window.Audio=function(){var a=new (Function.prototype.bind.apply(OA,[null].concat([].slice.call(arguments))))();S.add(a);return a};window.Audio.prototype=OA.prototype;
 window.__aud=function(){var out=[];var all=new Set(S);document.querySelectorAll('video,audio').forEach(function(e){all.add(e)});all.forEach(function(e){if(!e.paused&&!e.ended&&!e.muted&&e.volume>0&&e.readyState>1){out.push((e.tagName+'.'+(e.className||'')+'#'+(e.id||'')+' '+(e.currentSrc||e.src||'').slice(-24)+' conn='+e.isConnected))}});return out}})();`;
(async () => {
  await seed();
  const u = await newUser(U.A, { settle: 3500, theme: 'dark', scheme: 'dark', device: DEV, init: INIT }); const p = u.p;
  const aud = () => p.evaluate(() => window.__aud());
  const none = async (label, ms) => { await sleep(ms || 900); const a = await aud(); check(T + label + ': nothing audible', a.length === 0, JSON.stringify(a)); return a; };
  // a real tap so Chromium allows sound, then make sure the FYP clip really is audible (otherwise the test proves nothing)
  await p.mouse.click(2, 2).catch(() => {}); await p.evaluate(() => { try { LGTT.resume(); } catch (_) {} }); await sleep(1500);
  if (await p.evaluate(() => { const v = document.querySelector('.lgtt-slide.is-active video'); return !!v && v.paused; })) { await p.keyboard.press('Space'); await sleep(1200); }   // the clip starts paused in a headless browser (autoplay policy): resume it like a viewer would
  console.log('DBG', JSON.stringify(await p.evaluate(() => { const v = document.querySelector('.lgtt-slide.is-active video'); return v ? { paused: v.paused, muted: v.muted, vol: v.volume, rs: v.readyState, err: v.error && v.error.code, src: (v.currentSrc || v.src || '').slice(-30), act: navigator.userActivation.hasBeenActive, st: LGTT.audioState().sound, blocked: LGTT.audioState().blocked } : null; })));
  const base = await aud();
  check(T + 'sensitivity: the FYP clip is audible before we leave (else this test proves nothing)', base.length === 1, JSON.stringify(base));
  const dock = async n => { const b = await p.evaluate(n => { const e = document.querySelector('.lgtt-dk[data-dock="' + n + '"]'); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, n); if (b) await p.mouse.click(b.x, b.y); return !!b; };
  const back = async () => { await p.evaluate(() => { try { LGTT.setView('feed'); } catch (_) {} }); await sleep(600); };
  const sees = async (label, fn, ms) => { try { await fn(); } catch (e) { console.log('step error', label, e.message); } return none(label, ms); };

  await sees('Discover', () => p.evaluate(() => LGTT.setView('discover')));                          await back();
  await sees('Spotlight page (search icon)', () => p.evaluate(() => document.querySelector('#lgttTop [data-act="goto-discover"]').click())); await p.evaluate(() => { const b = document.querySelector('[data-spot="back"]'); b && b.click(); }); await sleep(500);
  await sees('own Profile', () => p.evaluate(() => LGTT.setView('profile')));                       await back();
  await sees("another person's Profile", () => p.evaluate(b => LGTT.openProfile(b), U.B));            await back();
  await sees('Messages inbox', () => p.evaluate(() => window.BMNRealInbox && BMNRealInbox.open()));   await p.evaluate(() => { try { BMNRealInbox.close(true); } catch (_) {} }); await back();
  await sees('Create hub', () => p.evaluate(() => LGTT.openCreate()));                               await p.keyboard.press('Escape'); await back();
  await sees('Settings', () => p.evaluate(() => LGTT.openSettings()));                               await p.keyboard.press('Escape'); await back();
  await sees('Edit profile', () => p.evaluate(() => LGTT.openEdit()));                               await p.keyboard.press('Escape'); await back();
  await sees('Creator Studio', () => p.evaluate(() => window.bmnStudio && bmnStudio.openHub()));      await p.evaluate(() => { const c = document.querySelector('#bmnStudio [data-act="close"],#bmnStudio .bmns-close'); c && c.click(); }); await sleep(600); await back();
  await sees('in-app camera', () => p.evaluate(() => window.bmnStudio && bmnStudio.openCamera()), 1400); await p.evaluate(() => { const c = document.querySelector('.bmn-cam [data-cam="close"],.bmn-cam-x'); c && c.click(); }); await sleep(700); await back();
  await sees('a post opened from a profile grid', async () => { await p.evaluate(b => LGTT.openProfile(b), U.B); await sleep(1600); await p.evaluate(() => { const g = document.querySelector('.lgtt-grid [data-post],.lgtt-grid-item,.bp-grid [data-id]'); g && g.click(); }); }, 1200); await back();
  // the Reels overlay itself closes (the site behind it shows)
  await sees('Reels closed (website behind)', () => p.evaluate(() => { const c = document.querySelector('[data-act="close"][data-lgtt],#lgttClose,.lgtt-close'); c && c.click(); if (window.LGTT && LGTT.close) LGTT.close(); }), 1200);
  // phone locked / app in background
  await p.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => false }); });
  await p.evaluate(() => { try { LGTT.resume(); } catch (_) {} }); await sleep(800);
  await p.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); });
  await none('app sent to the background (hidden tab)', 900);
  await p.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => false }); document.dispatchEvent(new Event('visibilitychange')); });
  check(T + 'no page errors', u.errs.length === 0, JSON.stringify(u.errs.slice(0, 3)));
  console.log(JSON.stringify(summary())); process.exit(0);
})().catch(e => { console.error('CRASH', e); process.exit(1); });
