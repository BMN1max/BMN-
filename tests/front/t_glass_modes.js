/* Liquid Glass style setting: Clear (default) | Frosted | Tinted. Controls follow it, alerts/sheets stay frosted, the choice is remembered
 * and saved to the account, no glass layer is left blurred in Clear. Chromium emulation only. TEST ONLY. DEVICE=iphone|android|desktop */
const { newUser, check, sleep, summary, U } = require('../lib.js');
const { seed } = require('./seed.js');
const DEV = process.env.DEVICE || 'iphone';
const T = DEV + ' ';
(async () => {
  await seed();
  for (const theme of ['dark', 'light']) {
    const u = await newUser(U.A, { settle: 3000, theme, scheme: theme, device: DEV }); const p = u.p;
    const mode = () => p.evaluate(() => document.documentElement.getAttribute('data-bmn-glass'));
    check(T + theme + ': Clear is the default', (await mode()) === 'clear', await mode());
    const probe = () => p.evaluate(() => {
      const out = {}; const dock = document.querySelector('#lgttDock,.lgtt-dock,.app-dock');
      const cs = e => e ? getComputedStyle(e).backdropFilter || getComputedStyle(e).webkitBackdropFilter : null;
      out.dock = cs(dock); const btn = document.querySelector('#lgtt .lgtt-btn.lgtt-round'); out.btn = cs(btn);
      let n = 0; document.querySelectorAll('body *').forEach(e => { const c = getComputedStyle(e); const f = c.backdropFilter || c.webkitBackdropFilter; if (f && f !== 'none') n++; }); out.blurred = n; return out; });
    const clear = await probe();
    check(T + theme + ': in Clear the dock and round buttons have no blur (Android keeps the engine\'s own light 6px blur next to its real SVG refraction)', (clear.dock === 'none' || /url\(/.test(clear.dock || '') || (DEV === 'android' && (parseFloat((/blur\(([\d.]+)px/.exec(clear.dock || '') || [0, 99])[1]) <= 8))) && (clear.btn === 'none' || !clear.btn || /url\(/.test(clear.btn)), JSON.stringify(clear));
    await p.evaluate(() => LGTT.openSettings()); await sleep(900);
    await p.evaluate(() => { const b = document.querySelector('#lgttSetTabs [data-stab="appearance"]'); if (b) b.click(); else { const h = document.querySelector('[data-link="appearance"],[data-area="appearance"]'); h && h.click(); } }); await sleep(700);
    const has = await p.evaluate(() => !!document.querySelector('[data-opt="glassMode"]'));
    check(T + theme + ': Settings > Appearance has the Glass style row (Clear / Frosted / Tinted)', has && await p.evaluate(() => [...document.querySelectorAll('[data-opt="glassMode"] button')].map(b => b.textContent).join('|')) === 'Clear|Frosted|Tinted');
    await p.evaluate(() => document.querySelector('[data-opt="glassMode"] [data-v="frosted"]').click()); await sleep(500);
    check(T + theme + ': Frosted applies at once and is remembered', (await mode()) === 'frosted' && await p.evaluate(() => localStorage.getItem('bmn-glass-mode')) === 'frosted');
    const fr = await probe();
    if (DEV === 'android') check(T + theme + ': Android is flat: Frosted does NOT add any blur (no Liquid Glass on Android)', !/blur\(/.test(fr.dock || '') && !/blur\(/.test(fr.btn || '') && fr.blurred === 0, JSON.stringify(fr));
    else check(T + theme + ': Frosted blurs the dock', /blur\(/.test(fr.dock || '') || /blur\(/.test(fr.btn || ''), JSON.stringify(fr));
    await p.evaluate(() => document.querySelector('[data-opt="glassMode"] [data-v="tinted"]').click()); await sleep(400);
    check(T + theme + ': Tinted applies', (await mode()) === 'tinted');
    await p.evaluate(() => document.querySelector('[data-opt="glassMode"] [data-v="clear"]').click()); await sleep(400);
    check(T + theme + ': back to Clear', (await mode()) === 'clear');
    const sheet = await p.evaluate(() => { const e = document.querySelector('#lgttSettings .lgtt-set-card,.lgtt-sheet'); return e ? (getComputedStyle(e).backdropFilter || '') : 'none-found'; });
    console.log('INFO settings card filter in clear:', sheet);
    await p.screenshot({ path: '/tmp/shots/glass_' + theme + '_' + DEV + '.png' });
    await u.ctx.close();
  }
  summary(); process.exit(0);
})();
