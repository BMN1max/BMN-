// Diagnostic probe (TEST ONLY): what paints the bottom safe-area strip (home indicator zone), per theme and view.
const { newUser, sleep, close } = require('../lib.js');
const { seed, U } = require('./seed.js');
const { IPHONE, ctxOpts, standaloneInit, insets } = require('./iphone_env.js');
const OUT = process.env.OUT || __dirname + '/shots';
(async () => {
  await seed();
  for (const theme of ['dark', 'light']) {
    const u = await newUser(U.A, { settle: 3000, theme, scheme: theme, ctx: ctxOpts(), init: standaloneInit });
    const p = u.p; await insets(p, IPHONE.top, IPHONE.bottom, true); await sleep(1500);
    for (const view of ['feed', 'discover', 'profile', 'inbox']) {
      await p.evaluate(v => { const b = document.querySelector('#lgttDock [data-dock="' + v + '"]'); b && b.click(); }, view); await sleep(900);
      const r = await p.evaluate(() => {
        const H = innerHeight, d = e => e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + (typeof e.className === 'string' && e.className ? '.' + e.className.trim().split(/\s+/).slice(0, 2).join('.') : '');
        const paint = e => { const s = getComputedStyle(e); return { bg: s.backgroundColor, img: s.backgroundImage === 'none' ? '' : s.backgroundImage.slice(0, 40) }; };
        const at = (x, y) => document.elementsFromPoint(x, y).map(e => { const q = paint(e); return /rgba\(0, 0, 0, 0\)/.test(q.bg) && !q.img ? null : d(e) + ' ' + q.bg + (q.img ? ' ' + q.img : ''); }).filter(Boolean).slice(0, 4);
        const lg = document.getElementById('lgtt').getBoundingClientRect(), dk = document.getElementById('lgttDock').getBoundingClientRect();
        return { theme: document.documentElement.dataset.bmnTheme, H, canvasHtml: getComputedStyle(document.documentElement).backgroundColor, canvasBody: getComputedStyle(document.body).backgroundColor, lgtt: [Math.round(lg.top), Math.round(lg.bottom)], dock: [Math.round(dk.top), Math.round(dk.bottom)], at5: at(5, H - 5), at195: at(195, H - 3), at5mid: at(5, H - 20), standalone: navigator.standalone, dm: matchMedia('(display-mode: standalone)').matches, extra: window.__bmnExtra };
      });
      const shot = await p.screenshot({ path: OUT + '/strip-' + theme + '-' + view + '.png', clip: { x: 0, y: IPHONE.h - IPHONE.bottom, width: IPHONE.w, height: IPHONE.bottom } });
      const { PNG } = (() => { try { return require('pngjs'); } catch (_) { return {}; } })();
      let px = '';
      if (PNG) { const im = PNG.sync.read(shot); const g = (x, y) => { const i = (y * im.width + x) * 4; return [im.data[i], im.data[i + 1], im.data[i + 2]].join(','); }; px = [g(3, 30), g(195, 32), g(386, 30), g(3, 5)].join(' | '); }
      console.log('\n=== ' + theme + ' / ' + view + '\n' + JSON.stringify(r) + '\npixels(bottom strip): ' + px);
      await p.screenshot({ path: OUT + '/bottom-' + theme + '-' + view + '.png' });
    }
    await u.ctx.close();
  }
  await close();
})().catch(async e => { console.error(e); await close(); process.exit(1); });
