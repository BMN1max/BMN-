/* First paint: with the slow parts of the page held back (the three head stylesheets and the first scripts delayed 3 s each) the BMN loading screen
   must already be on screen after ~0.7 s, not a blank white page. Chromium emulation of the idea; real iPhone timing is UNVERIFIED. */
const { chromium, devices } = require('playwright');
const { check, sleep, summary } = require('../lib.js');
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ ...devices['iPhone 14'], colorScheme: 'light' }); const p = await ctx.newPage();
  await p.route(/^https?:\/\/(?!localhost|127\.0\.0\.1)/, r => r.abort());
  await p.route(/\/(bmn-liquid\.css|bmn-liquid-surfaces\.css|bmn-refract\.css|bmn-refract\.js|bmn-perf\.js|bmn-glass\/bmn-glass\.css)(\?|$)/, async r => { await sleep(3000); r.continue().catch(() => {}); });
  await p.goto((process.env.BASE || 'http://localhost:8124') + '/index.html', { waitUntil: 'commit' });
  await sleep(900);
  const png = await p.screenshot({ type: 'png' });
  const { PNG } = (() => { try { return require('pngjs'); } catch (_) { return {}; } })();
  let lum = null;
  try { const py = require('child_process').spawnSync('python3', ['-c', 'import sys,io;from PIL import Image;im=Image.open(io.BytesIO(sys.stdin.buffer.read())).convert("RGB");w,h=im.size;pts=[(w//2,h//2),(10,10),(w-10,h-10),(w//2,h//3)];print(",".join(str(sum(im.getpixel(q))) for q in pts))'], { input: png }); lum = String(py.stdout).trim().split(',').map(Number); } catch (_) {}
  const fpt = await p.evaluate(() => { const e = performance.getEntriesByType('paint').find(x => x.name === 'first-paint'); return e ? Math.round(e.startTime) : null; }).catch(() => null);
  console.log('first-paint ms: ' + fpt);
  check('P3: the browser reports its first paint before the held-back files arrive (< 2500 ms)', fpt !== null && fpt < 2500, String(fpt));
  const dark = lum && lum.length === 4 && lum.every(v => v < 330);
  const info = await p.evaluate(() => { const s = document.getElementById('bmnSplash'); return { has: !!s, shown: !!s && getComputedStyle(s).display !== 'none', kid: s && s.parentElement && s.parentElement.tagName }; }).catch(() => null);
  check('P1: 0.9 s in, with the slow files still loading, the loading screen is in the page', !!info && info.has && info.shown, JSON.stringify(info));
  check('P2: the screen is dark (no blank white page)', !!dark, JSON.stringify(lum));
  require('fs').writeFileSync((process.env.SHOT || '/tmp/firstpaint') + '.png', png);
  await b.close(); summary(); process.exit(0);
})();
