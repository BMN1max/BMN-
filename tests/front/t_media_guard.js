/* One video at a time + no system "Now Playing" card: Chromium EMULATION only (it cannot show a real iPhone lock screen, Control Center
 * or Dynamic Island, nor Android's media notification: that needs a real phone). TEST ONLY. DEVICE=iphone|android|desktop */
const { newUser, check, sleep, summary, U } = require('../lib.js');
const { seed } = require('./seed.js');
const DEV = process.env.DEVICE || 'iphone', T = DEV + ' ';
(async () => {
  await seed();
  const u = await newUser(U.A, { settle: 3500, theme: 'dark', scheme: 'dark', device: DEV }); const p = u.p;
  await p.mouse.click(2, 2).catch(() => { });
  const SRC = 'http://localhost:8130/media/clip2.webm';

  check(T + 'G1: the media guard is loaded', await p.evaluate(() => !!window.BMNMedia));

  // build three clips on the page (muted so the browser allows them to start)
  await p.evaluate(src => {
    const host = document.createElement('div'); host.id = 'gtest'; host.style.cssText = 'position:fixed;left:0;top:0;width:100px;z-index:99999';
    for (let i = 0; i < 3; i++) { const v = document.createElement('video'); v.className = 'gv'; v.muted = true; v.controls = true; v.loop = true; v.src = src; v.style.cssText = 'width:90px;height:60px;display:block'; host.appendChild(v); }
    (document.getElementById('lgtt') || document.body).appendChild(host);
  }, SRC);
  await sleep(500);

  // G2: start all three at once: only the last one keeps playing
  await p.evaluate(async () => { const vs = [...document.querySelectorAll('#gtest .gv')]; for (const v of vs) { try { await v.play(); } catch (_) { } } });
  await sleep(900);
  const st = await p.evaluate(() => [...document.querySelectorAll('#gtest .gv')].map(v => !v.paused));
  check(T + 'G2: three videos asked to play: exactly one plays (the last one)', st.filter(Boolean).length === 1 && st[2] === true, JSON.stringify(st));

  // G3: the FYP clip and a grid clip never play together
  await p.evaluate(() => { try { LGTT.resume(); } catch (_) { } }); await sleep(1500);
  const feedPlaying = await p.evaluate(() => { const v = document.querySelector('.lgtt-slide.is-active video'); return !!v && !v.paused; });
  await p.evaluate(async () => { const v = document.querySelectorAll('#gtest .gv')[0]; try { await v.play(); } catch (_) { } }); await sleep(900);
  const both = await p.evaluate(() => [...document.querySelectorAll('video')].filter(v => !v.paused && !v.ended).length);
  check(T + 'G3: starting another clip stops the feed clip (' + (feedPlaying ? 'feed was playing' : 'feed was not playing here') + '): never more than one', both <= 1, 'playing=' + both);

  // G4: Now Playing / Media Session cleared, remote playback off
  await p.evaluate(() => {
    try { navigator.mediaSession.metadata = new MediaMetadata({ title: 'LEAK', artist: 'LEAK' }); navigator.mediaSession.setActionHandler('play', () => { }); navigator.mediaSession.setActionHandler('nexttrack', () => { }); navigator.mediaSession.playbackState = 'playing'; } catch (_) { }
  });
  await p.evaluate(async () => { const v = document.querySelectorAll('#gtest .gv')[1]; try { await v.play(); } catch (_) { } }); await sleep(900);
  const ms = await p.evaluate(() => { const m = navigator.mediaSession; return m ? { meta: m.metadata, state: m.playbackState } : null; });
  check(T + 'G4: Media Session metadata (title / artist / artwork) is cleared when a video plays', !ms || ms.meta === null, JSON.stringify(ms));
  check(T + 'G4b: Media Session playbackState is "none" (not "playing")', !ms || ms.state === 'none', JSON.stringify(ms));
  const attrs = await p.evaluate(() => { const v = document.querySelectorAll('#gtest .gv')[1]; return { remote: v.disableRemotePlayback, air: v.getAttribute('x-webkit-airplay'), cl: v.getAttribute('controlslist'), pip: v.disablePictureInPicture, inline: v.playsInline }; });
  check(T + 'G5: videos are marked no remote playback / no AirPlay / no picture-in-picture / inline', attrs.remote === true && attrs.air === 'deny' && /noremoteplayback/.test(attrs.cl || '') && attrs.pip === true && attrs.inline === true, JSON.stringify(attrs));
  const feedAttrs = await p.evaluate(() => [...document.querySelectorAll('#lgttTrack video')].every(v => v.disableRemotePlayback === true && v.getAttribute('x-webkit-airplay') === 'deny'));
  check(T + 'G5b: every FYP video carries the same marks', feedAttrs);

  // G6: the page is hidden (phone locked / app switched): playback stops at once
  await p.evaluate(async () => { const v = document.querySelectorAll('#gtest .gv')[0]; try { await v.play(); } catch (_) { } }); await sleep(500);
  const wasPlaying = await p.evaluate(() => BMNMedia.playing().length);
  await p.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); });
  await sleep(300);
  const afterHide = await p.evaluate(() => BMNMedia.playing().length);
  await p.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => false }); document.dispatchEvent(new Event('visibilitychange')); });
  check(T + 'G6: hiding the page pauses the playing video (simulated visibilitychange)', wasPlaying === 1 && afterHide === 0, wasPlaying + ' -> ' + afterHide);

  // G7: a video that scrolls out of view stops (the feed resumes by itself after G6, so wait for that first and then start our clip last)
  await sleep(800);
  await p.evaluate(async () => { const v = document.querySelectorAll('#gtest .gv')[2]; try { await v.play(); } catch (_) { } });
  await sleep(600);
  const g7on = await p.evaluate(() => !document.querySelectorAll('#gtest .gv')[2].paused);
  await p.evaluate(() => { document.getElementById('gtest').style.left = '-4000px'; }); await sleep(900);
  const g7left = await p.evaluate(() => [...document.querySelectorAll('#gtest .gv')].filter(v => !v.paused).length);
  check(T + 'G7: a playing video that leaves the screen is paused', g7on && g7left === 0, 'playing before=' + g7on + ' after=' + g7left);
  await p.evaluate(() => { document.getElementById('gtest').style.left = '0'; }); await sleep(300);

  // G8: a camera / Studio style element (own pipeline) is left alone by the guard's pause-others rule
  await p.evaluate(() => { const v = document.createElement('video'); v.id = 'gcam'; v.muted = true; v.srcObject = document.createElement('canvas').captureStream(5); v.style.cssText = 'position:fixed;left:0;top:70px;width:50px;height:40px;z-index:99999'; document.body.appendChild(v); });
  await p.evaluate(async () => { await document.querySelectorAll('#gtest .gv')[0].play().catch(() => { }); }); await sleep(500);
  check(T + 'G8: the guard ignores camera streams (srcObject) when it counts playing videos', await p.evaluate(() => BMNMedia.playing().every(v => !v.srcObject)));

  check(T + 'G9: no page errors', u.errs.length === 0, JSON.stringify(u.errs.slice(0, 3)));
  const r = summary(); console.log(JSON.stringify(r)); process.exit(r.fail ? 1 : 0);
})().catch(e => { console.error('CRASH', e); process.exit(2); });
