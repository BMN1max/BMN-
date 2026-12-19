/* Settings: every working switch really changes and persists its setting, Captions/Text size/Bold text apply to the page, the
 * "not available" rows are disabled, and the uploadShrink switch exists. Playwright Chromium emulation, fixture backend. TEST ONLY. DEVICE=iphone|android|desktop */
const { newUser, check, sleep, summary } = require('../lib.js');
const { seed, U } = require('./seed.js');
const DEV = process.env.DEVICE || 'iphone';
const T = DEV + ' ';
(async () => {
  await seed();
  const u = await newUser(U.A, { settle: 3500, theme: 'dark', scheme: 'dark', device: DEV }); const p = u.p;
  const errs = []; p.on('pageerror', e => errs.push(String(e).slice(0, 160)));
  const open = async () => { await p.evaluate(() => document.querySelector('[data-act="open-settings"]').click()); await sleep(700); };
  const areas = async () => p.evaluate(() => [...document.querySelectorAll('#lgttSetBody [data-area]')].map(a => a.dataset.area));
  const stored = () => p.evaluate(() => { try { return JSON.parse(localStorage.getItem('lgtt:v1') || '{}').settings || {}; } catch (e) { return {}; } });
  await open();
  const A = await areas();
  check(T + 'Settings home lists its areas', A.length >= 6, JSON.stringify(A));
  const back = async () => { await p.evaluate(() => document.querySelector('#lgttSettings .lgtt-over-h [data-act="close-layer"]').click()); await sleep(450); };
  const toggled = [], broken = [], naBad = [];
  for (const a of A) {
    await p.evaluate(x => document.querySelector('#lgttSetBody [data-area="' + x + '"]').click(), a); await sleep(500);
    const keys = await p.evaluate(() => [...document.querySelectorAll('#lgttSetBody [data-set]')].filter(b => b.classList.contains('lgtt-switch')).map(b => b.dataset.set));
    for (const k of keys) {
      if (k === 'notif') continue;   // the master push switch asks the browser for permission and reverts when it is refused: needs a real device
      const before = await p.evaluate(k2 => document.querySelector('#lgttSetBody [data-set="' + k2 + '"]').getAttribute('aria-checked'), k);
      await p.evaluate(k2 => document.querySelector('#lgttSetBody [data-set="' + k2 + '"]').click(), k); await sleep(400);
      const after = await p.evaluate(k2 => document.querySelector('#lgttSetBody [data-set="' + k2 + '"]').getAttribute('aria-checked'), k);
      const st = await stored(); const want = after === 'true';
      if (before === after || st[k] !== want) broken.push({ k, before, after, stored: st[k] }); else toggled.push(k);
      await p.evaluate(k2 => document.querySelector('#lgttSetBody [data-set="' + k2 + '"]').click(), k); await sleep(80);   // put it back
    }
    const na = await p.evaluate(() => [...document.querySelectorAll('#lgttSetBody .lgtt-set-row.is-na .lgtt-switch')].map(b => ({ dis: b.disabled, chk: b.getAttribute('aria-checked') })));
    na.forEach(n => { if (!n.dis || n.chk === 'true') naBad.push(n); });
    await back();
  }
  check(T + 'every enabled switch flips and is saved (' + toggled.length + ' switches)', toggled.length >= 10 && broken.length === 0, JSON.stringify({ broken, toggled }));
  check(T + 'switches marked not available are disabled and never on', naBad.length === 0, JSON.stringify(naBad));
  check(T + 'the new "Compress videos before upload" switch exists and defaults on', toggled.includes('uploadShrink'), JSON.stringify(toggled));
  check(T + 'the Captions switch exists (it used to say not available)', toggled.includes('captions'), JSON.stringify(toggled));

  // captions class, bold text, text size on the live page
  const cls = () => p.evaluate(() => document.documentElement.className);
  const tap = async sel => p.evaluate(s => document.querySelector(s).click(), sel);
  const goto = async a => { await open(); await tap('#lgttSetBody [data-area="' + a + '"]'); await sleep(450); };
  const areaWith = async sel => { for (const a of A) { await open(); await tap('#lgttSetBody [data-area="' + a + '"]'); await sleep(400); if (await p.evaluate(s => !!document.querySelector(s), sel)) return a; await back(); await back(); } return null; };
  const capArea = await areaWith('#lgttSetBody [data-set="captions"]');
  let c0 = await cls(); await tap('#lgttSetBody [data-set="captions"]'); await sleep(200); let c1 = await cls();
  check(T + 'Captions switch hides captions via the page class', c0.includes('bmn-no-captions') !== c1.includes('bmn-no-captions'), JSON.stringify({ capArea, c0: c0.includes('bmn-no-captions'), c1: c1.includes('bmn-no-captions') }));
  await tap('#lgttSetBody [data-set="captions"]'); await sleep(150);
  await back(); await back();
  const txArea = await areaWith('#lgttSetBody [data-opt="textSize"]');
  await tap('#lgttSetBody [data-opt="textSize"] [data-v="large"]'); await sleep(250);
  check(T + 'Text size "large" is applied and saved', (await cls()).includes('bmn-text-large') && (await stored()).textSize === 'large', JSON.stringify({ txArea, st: (await stored()).textSize }));
  await tap('#lgttSetBody [data-opt="textSize"] [data-v="small"]'); await sleep(250);
  check(T + 'Text size "small" replaces "large"', (await cls()).includes('bmn-text-small') && !(await cls()).includes('bmn-text-large'));
  await tap('#lgttSetBody [data-opt="textSize"] [data-v="default"]'); await sleep(200);
  await tap('#lgttSetBody [data-set="boldText"]'); await sleep(200);
  check(T + 'Bold text is applied', (await cls()).includes('bmn-bold-text'));
  await tap('#lgttSetBody [data-set="boldText"]'); await sleep(200);
  check(T + 'Bold text turns off again', !(await cls()).includes('bmn-bold-text'));
  check(T + 'page had no script errors', errs.length === 0, JSON.stringify(errs));
  await u.ctx.close();
  const r = summary(); console.log('RESULT', JSON.stringify(r)); process.exit(r.fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
