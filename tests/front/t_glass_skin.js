/* The ONE glass skin (bmn-glass-skin.css): iPhone/desktop only; every control outside the feed has a clear body + hairline light rim + soft
 * shadow, white glass on light pages, dark glass on dark pages, never a black outline; toggles are glass; Board is full screen (header floats
 * over the timeline); Android loads nothing of it. Chromium EMULATION, not a real iPhone. TEST ONLY. DEVICE=iphone|android|desktop */
const { newUser, check, sleep, summary } = require('../lib.js');
const { seedMessages, U } = require('./msg_seed.js');
const DEV = process.env.DEVICE || 'iphone', T = DEV + ' ';
const alpha = c => { const a = (c.match(/[\d.]+/g) || [0, 0, 0, 1]); return a.length > 3 ? Number(a[3]) : 1; };
(async () => {
  for (const theme of ['dark', 'light']) {
    await seedMessages({ long: 0 });
    const u = await newUser(U.A, { settle: 3500, theme, scheme: theme, device: DEV === 'desktop' ? 'desktop' : DEV }); const p = u.p; const TT = T + theme + ' ';
    const skin = await p.evaluate(() => ({ link: !!document.getElementById('bmn-glass-skin'), on: document.documentElement.classList.contains('bmn-glass-on') }));
    if (DEV === 'android') { check(TT + 'Android loads no skin', !skin.link && !skin.on, JSON.stringify(skin)); await u.ctx.close(); continue; }
    check(TT + 'skin stylesheet is loaded and glass is on', skin.link && skin.on, JSON.stringify(skin));
    /* inbox */
    await p.evaluate(() => document.querySelector('#lgttDock [data-dock="inbox"]').click()); await sleep(1600);
    const inb = await p.evaluate(() => [...document.querySelectorAll('#bmnMsg .bmnn-act, #bmnMsg .bc-entry, #bmnMsg .bm-chips, #bmnMsg .bm-circle')].filter(e => e.getBoundingClientRect().width > 20).map(e => { const c = getComputedStyle(e); return { k: e.className.slice(0, 30), bg: c.backgroundColor, sh: c.boxShadow, lg: e.classList.contains('lg-glass') }; }));
    check(TT + 'inbox buttons are glass (not an opaque slab): body alpha < .9 and a rim shadow', inb.length > 0 && inb.every(x => x.lg || (alpha(x.bg) < .9 && x.sh && x.sh !== 'none')), JSON.stringify(inb.filter(x => !(x.lg || (alpha(x.bg) < .9 && x.sh && x.sh !== 'none'))).map(x => [x.k, x.bg, x.sh.slice(0, 60)])));
    check(TT + 'no black / dark outline colour in the inbox button shadows', inb.every(x => !/rgba?\(0, 0, 0, 0?\.[5-9]/.test(x.sh || '')), JSON.stringify(inb.map(x => x.sh).slice(0, 2)));
    /* Board */
    await p.evaluate(() => window.BMNBoard.open()); await sleep(2500);
    const bd = await p.evaluate(() => { const r = e => e && e.getBoundingClientRect(); const top = document.querySelector('#bmnBoard .bd-top'), sc = document.querySelector('#bmnBoard .bd-scroll'), ib = document.querySelector('#bmnBoard .bd-ib'), nav = document.querySelector('#bmnBoard .bd-nav'); const cs = e => e && getComputedStyle(e); return { topPos: cs(top).position, scTop: r(sc).top, scPad: parseFloat(cs(sc).paddingTop), topBottom: r(top).bottom, ibBg: cs(ib).backgroundColor, ibSh: cs(ib).boxShadow, navBF: cs(nav).backdropFilter, vh: innerHeight, scH: r(sc).height }; });
    check(TT + 'Board is full screen: the timeline starts at the very top and the header floats over it', bd.topPos === 'absolute' && bd.scTop <= 1 && bd.scPad >= bd.topBottom - 1, JSON.stringify(bd));
    check(TT + 'Board back/refresh buttons are glass', alpha(bd.ibBg) < .9 && /inset/.test(bd.ibSh), bd.ibBg + ' | ' + bd.ibSh.slice(0, 90));
    check(TT + 'Board dock is real glass (blur)', /blur/.test(bd.navBF || ''), bd.navBF);
    await p.screenshot({ path: '/tmp/shots/skin_board_' + theme + '.png' });
    await p.evaluate(() => window.BMNBoard.close()); await sleep(900);
    /* Settings: toggles are glass, not red */
    await p.evaluate(() => window.LGTT.openSettings()); await sleep(1200);
    await p.evaluate(() => document.querySelector('.bs-tile[data-area="privacy"]').click()); await sleep(1000);
    const sw = await p.evaluate(() => { const e = [...document.querySelectorAll('#lgttSettings .lg-switch')].find(x => x.getBoundingClientRect().width > 20); if (!e) return null; const f = e.querySelector('.lg-switch__fill'); return { fill: f ? getComputedStyle(f).backgroundColor : '' }; });
    check(TT + 'Settings toggle fill is the glass tint (not red)', !!sw && !/rgb\(2[0-9]{2}, [0-9]{1,2}, [0-9]{1,2}/.test(sw.fill) && /72, 209, 150|48, 209, 150/.test(sw.fill), JSON.stringify(sw));
    await p.screenshot({ path: '/tmp/shots/skin_privacy_' + theme + '.png' });
    /* rim: no dark pixels in generated rims */
    const rim = await p.evaluate(() => { try { const o = window.BMNLGS && BMNLGS.DEF; return o ? { darkFactor: o.darkFactor } : null; } catch (_) { return null; } });
    check(TT + 'glass rim has no dark edge (darkFactor 0)', !rim || rim.darkFactor === 0, JSON.stringify(rim));
    await u.ctx.close();
  }
  summary();
})();
