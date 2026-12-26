/* Liquid Glass is iPhone / iPad only. DEVICE=android must be FLAT: no engine, no backdrop blur anywhere, no refraction, no rim overlays,
 * solid surfaces. DEVICE=iphone|desktop must NOT be flat. Chromium emulation only, TEST ONLY. */
const { newUser, check, sleep, summary, U } = require('../lib.js');
const { seed } = require('./seed.js');
const DEV = process.env.DEVICE || 'iphone', T = DEV + ' ';
(async () => {
  await seed();
  for (const theme of ['dark', 'light']) {
    const u = await newUser(U.A, { settle: 3500, theme, scheme: theme, device: DEV }); const p = u.p;
    const st = () => p.evaluate(() => ({ cls: document.documentElement.className, tier: document.documentElement.getAttribute('data-bmn-glass-tier'), flat: !!window.__bmnFlat,
      engine: !!window.BMNGlass || document.documentElement.classList.contains('bmn-glass-on'), apply: !!window.BMNLGSApply, rimEl: document.querySelectorAll('.bmn-lgs-rim,[data-bmn-lgs],[data-bmn-rf],[data-lg-refract]').length,
      refract: window.BMNRefract ? BMNRefract.status() : null, css: [...document.styleSheets].map(s => s.href || '').filter(h => /bmn-glass(-flat|-lite)?\.css/.test(h)).map(h => h.split('/').pop()) }));
    const blurred = () => p.evaluate(() => { const o = []; document.querySelectorAll('body *').forEach(e => { const c = getComputedStyle(e), f = c.backdropFilter || c.webkitBackdropFilter; if (f && f !== 'none') { const r = e.getBoundingClientRect(); if (r.width && r.height) o.push((e.id ? '#' + e.id : '') + '.' + String(e.className && e.className.baseVal !== undefined ? e.className.baseVal : e.className).split(' ').slice(0, 3).join('.') + ' ' + f.slice(0, 40)); } }); return o; });
    const s0 = await st();
    if (DEV === 'android') {
      check(T + theme + ': tier is flat (class bmn-glass-flat, no engine, flat css loaded)', s0.flat && /bmn-glass-flat/.test(s0.cls) && s0.tier === 'flat' && !s0.engine && s0.css.join() === 'bmn-glass-flat.css', JSON.stringify(s0).slice(0, 300));
      check(T + theme + ': no rim overlay, no refraction, no Liquid Glass attributes', !s0.apply && s0.rimEl === 0 && (!s0.refract || (!s0.refract.capable && !s0.refract.running)), JSON.stringify(s0.refract));
      for (const v of ['feed', 'discover', 'profile', 'inbox']) {
        await p.evaluate(v => { const b = document.querySelector('#lgttDock [data-dock="' + v + '"]'); b && b.click(); }, v); await sleep(1100);
        const b = await blurred(); check(T + theme + ': ' + v + ': no element has a backdrop blur', b.length === 0, b.slice(0, 6).join(' | '));
        await p.screenshot({ path: '/tmp/shots/flat_' + theme + '_' + v + '.png' });
      }
      await p.evaluate(() => LGTT.openSettings()); await sleep(900);
      const b2 = await blurred(); check(T + theme + ': settings: no backdrop blur', b2.length === 0, b2.slice(0, 6).join(' | '));
      await p.screenshot({ path: '/tmp/shots/flat_' + theme + '_settings.png' });
      const sol = await p.evaluate(() => { const d = document.querySelector('#lgttDock'); if (!d) return 'nodock'; const c = getComputedStyle(d).backgroundColor.match(/[\d.]+/g) || []; return c.length < 4 || +c[3] >= 0.99 ? 'solid' : 'translucent ' + c.join(','); });
      check(T + theme + ': dock is a solid surface', sol === 'solid', sol);
    } else {
      check(T + theme + ': NOT flat (Liquid Glass stays on iPhone / desktop)', !s0.flat && !/bmn-glass-flat/.test(s0.cls) && s0.tier !== 'flat' && s0.css.join() === 'bmn-glass.css', JSON.stringify(s0).slice(0, 300));
    }
    await p.screenshot({ path: '/tmp/shots/flat_' + theme + '_' + DEV + '.png' });
    await u.ctx.close();
  }
  summary(); process.exit(0);
})();
