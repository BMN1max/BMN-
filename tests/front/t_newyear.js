/* New Year moment: countdown before midnight, "Happy New Year" after, fireworks really draw, closes by button / back swipe, nothing left running. Chromium EMULATION: real-phone smoothness UNVERIFIED. TEST ONLY. */
const { newUser, check, sleep, summary } = require('../lib.js'); const { seedMessages, U } = require('./msg_seed.js');
const DEV = process.env.DEVICE || 'iphone', T = DEV + ' ';
(async () => {
  await seedMessages({ long: 3 });
  const u = await newUser(U.A, { settle: 3600, theme: 'dark', scheme: 'dark', device: DEV === 'iphone' ? undefined : DEV }), p = u.p;
  const errs = []; p.on('pageerror', e => errs.push(String(e).slice(0, 160)));
  const st = () => p.evaluate(() => { const v = document.getElementById('bmnNY'); if (!v) return { made: false }; const c = v.querySelector('canvas'), b = v.getBoundingClientRect(); let px = 0; try { const x = c.getContext('2d'); const d = x.getImageData(0, 0, c.width, c.height).data; for (let i = 3; i < d.length; i += 4 * 7) if (d[i] > 20) px++; } catch (e) { px = -1; } return { made: true, on: getComputedStyle(v).display !== 'none', w: Math.round(b.width), h: Math.round(b.height), px, year: (document.getElementById('nyYear') || {}).textContent, kick: (document.getElementById('nyKick') || {}).textContent, cd: getComputedStyle(document.getElementById('nyCd')).display, go: (document.getElementById('nyGo') || {}).textContent }; });
  const i = await p.evaluate(() => [BMNNewYear.info(new Date(2026, 11, 31, 20, 0)), BMNNewYear.info(new Date(2027, 0, 1, 0, 5)), BMNNewYear.info(new Date(2027, 5, 10))].map(x => x && [x.year, x.before]));
  check(T + 'N1: only New Year\'s Eve / Day(+1) count; Dec 31 -> 2027 countdown, Jan 1 -> 2027 celebration, June -> nothing', JSON.stringify(i) === '[[2027,true],[2027,false],null]', JSON.stringify(i));
  await p.evaluate(() => { const t = new Date(2026, 11, 31, 23, 59, 56).getTime(), s0 = Date.now(); BMNNewYear.open({ film: false, now: () => t + (Date.now() - s0) }); });
  await sleep(2600); const a = await st(); await p.screenshot({ path: '/tmp/ny_' + DEV + '_before.png' });
  check(T + 'N2: full-screen, year 2027, countdown showing', a.on && a.w > 300 && a.year === '2027' && a.cd !== 'none' && /countdown/i.test(a.kick), JSON.stringify(a));
  check(T + 'N3: fireworks are really drawn on the canvas', a.px > 40, JSON.stringify(a.px));
  await sleep(5200); const b = await st(); await p.screenshot({ path: '/tmp/ny_' + DEV + '_after.png' });
  check(T + 'N4: at midnight it flips to "Happy New Year" with the countdown gone', b.cd === 'none' && /happy new year/i.test(b.kick) && /go/i.test(b.go), JSON.stringify(b));
  await p.evaluate(() => history.back()); await sleep(900);
  check(T + 'N5: a back swipe closes it without reloading', !(await st()).on);
  await p.evaluate(() => BMNNewYear.open({ film: false, now: () => new Date(2027, 0, 1, 10, 0).getTime() })); await sleep(900);
  await p.evaluate(() => document.getElementById('nyGo').click()); await sleep(500);
  const c = await st(); check(T + 'N6: the button closes it and the fireworks stop', !c.on, JSON.stringify(c));
  const k = await p.evaluate(() => new Promise(r => { const cv = document.querySelector('#bmnNY canvas'); const x = cv.getContext('2d'); x.clearRect(0, 0, cv.width, cv.height); setTimeout(() => { const d = x.getImageData(0, 0, cv.width, cv.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i]) n++; r(n); }, 900); }));
  check(T + 'N7: nothing is drawing any more after close', k === 0, String(k));
  check(T + 'N8: no page errors', errs.length === 0, errs.join('|'));
  await u.ctx.close(); summary(); process.exit(0);
})();
