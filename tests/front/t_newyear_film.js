/* New Year FILM: poster -> tap -> timeline runs (captions, voice lines, impact, fireworks, end card); sound is really produced; skip/mute/close stop everything.
 * speechSynthesis is replaced by a recorder (headless Chromium has no voices) so we check WHAT is spoken and WHEN; whether the real phone voice sounds good is UNVERIFIED. TEST ONLY. */
const { newUser, check, sleep, summary } = require('../lib.js'); const { seedMessages, U } = require('./msg_seed.js');
const DEV = process.env.DEVICE || 'iphone', T = DEV + ' ';
(async () => {
  await seedMessages({ long: 3 });
  const init = `(function(){window.__say=[];var t0=0;var ss={speak:function(u){window.__say.push({t:Math.round(performance.now()),text:u.text,vol:u.volume})},cancel:function(){window.__cancel=(window.__cancel||0)+1},getVoices:function(){return[{name:"Daniel (Enhanced)",lang:"en-GB",localService:true,voiceURI:"x"}]},addEventListener:function(){}};Object.defineProperty(window,'speechSynthesis',{value:ss,configurable:true});})();`;
  const u = await newUser(U.A, { settle: 3600, theme: 'dark', scheme: 'dark', init, device: DEV === 'iphone' ? undefined : DEV }), p = u.p;
  const errs = []; p.on('pageerror', e => errs.push(String(e).slice(0, 160)));
  const ph = () => p.evaluate(() => (document.getElementById('bmnNY') || { dataset: {} }).getAttribute && document.getElementById('bmnNY').getAttribute('data-phase'));
  const vis = id => p.evaluate(id => { const e = document.getElementById(id); if (!e) return null; const c = getComputedStyle(e); return { op: +c.opacity, disp: c.display, txt: e.textContent }; }, id);
  await p.evaluate(() => BMNNewYear.open({ now: () => new Date(2027, 0, 1, 0, 30).getTime() })); await sleep(900);
  check(T + 'F1: opens on a poster with a play button and the year', await ph() === 'poster' && (await vis('nyPt')).txt === '2027');
  await p.screenshot({ path: '/tmp/nyf_' + DEV + '_poster.png' });
  await p.evaluate(() => document.querySelector('#bmnNY [data-ny="play"]').click());
  const T0 = Date.now();
  await sleep(1800); const a = await p.evaluate(() => ({ ph: document.getElementById('bmnNY').getAttribute('data-phase'), st: BMNNewYear._state(), bars: document.getElementById('bmnNY').classList.contains('bars') })); await p.screenshot({ path: '/tmp/nyf_' + DEV + '_t2.png' });
  check(T + 'F2: the film runs, letterbox bars are in, the audio engine is running', a.ph === 'film' && a.bars && a.st && a.st.ctx === 'running', JSON.stringify(a));
  const cap1 = await vis('nyCap'); check(T + 'F3: first caption "Another year." is on screen', /another year/i.test(cap1.txt) && cap1.op > .1, JSON.stringify(cap1));
  await sleep(3700); const m1 = await p.evaluate(() => BMNNewYear._meter()); // ~5.5s: riser
  await sleep(1100); const m2 = await p.evaluate(() => BMNNewYear._meter()); await p.screenshot({ path: '/tmp/nyf_' + DEV + '_impact.png' }); // ~6.6s: right after the hit
  check(T + 'F4: sound is really being produced (riser and impact both audible on the output meter)', m1 > .004 && m2 > .02, m1.toFixed(4) + ' / ' + m2.toFixed(4));
  const hit = await p.evaluate(() => ({ hit: document.getElementById('bmnNY').classList.contains('hit'), big: document.getElementById('nyBig').textContent }));
  check(T + 'F5: the 2027 fly-through fired on the impact', hit.hit && hit.big === '2027', JSON.stringify(hit));
  await sleep(2600); await p.screenshot({ path: '/tmp/nyf_' + DEV + '_fire.png' });
  const fw = await p.evaluate(() => { const c = document.querySelector('#bmnNY canvas'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 28) if (d[i] > 20) n++; return n; });
  check(T + 'F6: fireworks are drawing during the film', fw > 120, String(fw));
  await sleep(2400); const hny = await vis('nyHny'); check(T + 'F7: "Happy New Year" title tracked in', hny.op > .3, JSON.stringify(hny));
  await sleep(2200); const end = await ph(); await p.screenshot({ path: '/tmp/nyf_' + DEV + '_end.png' });
  const say = (await p.evaluate(() => window.__say)).filter(s => s.text.trim());
  check(T + 'F8: the voice-over lines were spoken in order: Another year / Written by you / Welcome to twenty twenty-seven / Happy New Year, B. M. N.', say.length === 4 && /another year/i.test(say[0].text) && /written by you/i.test(say[1].text) && /welcome to twenty twenty-seven/i.test(say[2].text) && /happy new year/i.test(say[3].text), JSON.stringify(say.map(s => s.text)));
  const gaps = say.slice(1).map((s, i) => (s.t - say[i].t) / 1000);
  check(T + 'F9: voice lines are timed on the script (gaps ~1.7s, ~4.2s, ~4.0s)', Math.abs(gaps[0] - 1.7) < .5 && Math.abs(gaps[1] - 4.2) < .6 && Math.abs(gaps[2] - 4.0) < .6, JSON.stringify(gaps));
  check(T + 'F10: the film ends by itself on the glass card', end === 'end' && (await vis('nyMsg')).txt.indexOf('2027') > -1 && (Date.now() - T0) / 1000 > 15, end);
  // skip + replay + mute
  await p.evaluate(() => document.querySelector('#bmnNY [data-ny="replay"]').click()); await sleep(500);
  check(T + 'F11: "Watch again" returns to the poster', await ph() === 'poster');
  await p.evaluate(() => { window.__say.length = 0; document.querySelector('#bmnNY [data-ny="silent"]').click(); }); await sleep(1500);
  const sil = await p.evaluate(() => BMNNewYear._state());
  check(T + 'F12: "Play without sound" has no audio engine and speaks nothing (captions only)', sil && sil.ctx == null && sil.muted && (await p.evaluate(() => window.__say.length)) === 0, JSON.stringify(sil));
  await p.evaluate(() => document.querySelector('#bmnNY [data-ny="skip"]').click()); await sleep(600);
  check(T + 'F13: Skip jumps to the card and stops the film', await ph() === 'end' && (await p.evaluate(() => BMNNewYear._state())) === null);
  await p.evaluate(() => document.querySelector('#bmnNY [data-ny="replay"]').click()); await sleep(300);
  await p.evaluate(() => document.querySelector('#bmnNY [data-ny="play"]').click()); await sleep(1200);
  await p.evaluate(() => { window.__cancel = 0; history.back(); }); await sleep(900);
  const cl = await p.evaluate(() => ({ on: getComputedStyle(document.getElementById('bmnNY')).display !== 'none', st: BMNNewYear._state(), cancel: window.__cancel }));
  check(T + 'F14: a back swipe in the middle of the film closes it and cancels the voice and sound', !cl.on && cl.st === null && cl.cancel >= 1, JSON.stringify(cl));
  check(T + 'F15: no page errors', errs.length === 0, errs.join('|'));
  await u.ctx.close(); summary(); process.exit(0);
})();
