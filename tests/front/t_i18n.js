/* Language system: Chromium EMULATION only. TEST ONLY. DEVICE=iphone|android|desktop
 * Checks that choosing a language really changes the app, that English restores exactly, and that the app still works in another language. */
const { newUser, check, sleep, summary, U } = require('../lib.js');
const { seed } = require('./seed.js');
const DEV = process.env.DEVICE || 'iphone', T = DEV + ' ';
(async () => {
  await seed();
  const u = await newUser(U.A, { settle: 3500, theme: 'dark', scheme: 'dark', device: DEV }); const p = u.p;
  await p.mouse.click(2, 2).catch(() => { });

  check(T + 'L1: BMNI18n is loaded with 17 languages', await p.evaluate(() => !!window.BMNI18n && BMNI18n.langs.length === 17));
  check(T + 'L1b: Yoruba / Igbo / Pidgin are no longer offered', await p.evaluate(() => !BMNI18n.langs.some(l => /yor|igb|pidgin/i.test(l.english + l.code))));
  check(T + 'L1c: every dictionary entry has all 16 translations', await p.evaluate(() => { const t = BMNI18n.table; return !!t && Object.keys(t).every(k => t[k].length === 16 && t[k].every(Boolean)); }));

  const dock = () => p.evaluate(() => [...document.querySelectorAll('#lgttDock .lgtt-dk span:not(.lgtt-plus-pill)')].map(s => s.textContent.trim()).filter(Boolean));
  const en = await dock();
  check(T + 'L2: dock starts in English', en.includes('Home') && en.includes('Inbox') && en.includes('Profile'), JSON.stringify(en));

  // L3: Spanish via the API
  await p.evaluate(() => BMNI18n.set('es')); await sleep(500);
  const es = await dock();
  check(T + 'L3: Spanish changes the dock labels', es.includes('Inicio') && es.includes('Perfil') && !es.includes('Home'), JSON.stringify(es));
  check(T + 'L3b: <html lang> follows the choice', await p.evaluate(() => document.documentElement.lang === 'es' && localStorage.getItem('bmn-lang') === 'es'));

  // L4: open Settings and look at the language row, pick Japanese in the real picker
  await p.evaluate(() => LGTT.openSettings()); await sleep(1000);
  const hasSet = await p.evaluate(() => !!document.querySelector('.bs-hub, #lgttSetBody .bs-tile'));
  check(T + 'L4: Settings opens', hasSet);
  if (hasSet) {
    await p.evaluate(() => { const t = document.querySelector('[data-area="appearance"]'); t && t.click(); }); await sleep(700);
    const row = await p.evaluate(() => { const b = document.querySelector('[data-link="language"]'); return b ? b.textContent : null; });
    check(T + 'L4b: Settings has a Language row that shows the current language', !!row && /Espa/.test(row), String(row));
    await p.evaluate(() => document.querySelector('[data-link="language"]').click()); await sleep(600);
    const sheet = await p.evaluate(() => { const s = document.getElementById('bmnLangSheet'); return s ? [...s.querySelectorAll('[data-lang]')].map(b => b.dataset.lang) : null; });
    check(T + 'L4c: the picker lists the languages', !!sheet && sheet.length === 17 && sheet.includes('ja') && sheet.includes('ar') && sheet.includes('en'), JSON.stringify(sheet));
    await p.evaluate(() => document.querySelector('#bmnLangSheet [data-lang="ja"]').click()); await sleep(900);
    const ja = await dock();
    check(T + 'L4d: picking Japanese in the sheet changes the app', ja.includes('ホーム') && ja.includes('プロフィール'), JSON.stringify(ja));
    const row2 = await p.evaluate(() => { const b = document.querySelector('[data-link="language"]'); return b ? b.querySelector('.lgtt-set-val').textContent : null; });
    check(T + 'L4e: the Settings row shows the new language name', /日本語/.test(row2 || ''), String(row2));
    const head = await p.evaluate(() => (document.querySelector('#lgttSettings .lgtt-over-h h2, .lgtt-over.on .lgtt-over-h h2') || {}).textContent || '');
    check(T + 'L4f: settings texts are translated too', /\S/.test(head) && !/^Appearance$/.test(head.trim()), head);
  }

  // L5: Arabic is right to left
  await p.evaluate(() => BMNI18n.set('ar')); await sleep(400);
  check(T + 'L5: Arabic sets the right-to-left marker', await p.evaluate(() => document.documentElement.getAttribute('data-bmn-rtl') === '1' && document.documentElement.lang === 'ar'));

  // L6: user-written text stays untouched (a caption that happens to equal a label)
  await p.evaluate(() => { BMNI18n.set('es'); const d = document.createElement('div'); d.id = 'ugc'; d.className = 'lgtt-cap'; d.textContent = 'Share'; const e = document.createElement('div'); e.id = 'lbl'; e.textContent = 'Share'; document.body.append(d, e); }); await sleep(500);
  const ugc = await p.evaluate(() => [document.getElementById('ugc').textContent, document.getElementById('lbl').textContent]);
  check(T + 'L6: captions are never translated but labels are', ugc[0] === 'Share' && ugc[1] === 'Compartir', JSON.stringify(ugc));

  // L7: switching back to English restores the exact original text
  await p.evaluate(() => BMNI18n.set('en')); await sleep(600);
  const back = await dock();
  check(T + 'L7: English restores the dock exactly', JSON.stringify(back) === JSON.stringify(en), JSON.stringify(back));
  check(T + 'L7b: English restores the label too', await p.evaluate(() => document.getElementById('lbl').textContent === 'Share' && !document.documentElement.hasAttribute('data-bmn-rtl')));

  // L8: the app still works in another language: switch to German, open Inbox and Profile
  await p.evaluate(() => BMNI18n.set('de')); await sleep(400);
  await p.evaluate(() => document.querySelector('[data-dock="inbox"]').click()); await sleep(900);
  await p.evaluate(() => document.querySelector('[data-dock="profile"]').click()); await sleep(900);
  await p.evaluate(() => document.querySelector('[data-dock="feed"]').click()); await sleep(900);
  check(T + 'L8: navigating in German works (feed is shown again)', await p.evaluate(() => !!document.querySelector('.lgtt-slide')));

  // L9: remembered after a reload
  await p.reload({ waitUntil: 'load' }).catch(() => { }); await sleep(3500);
  check(T + 'L9: the language is remembered after reload', await p.evaluate(() => BMNI18n.get() === 'de'));
  const de = await dock();
  check(T + 'L9b: and applied to the first screen', de.includes('Start') || de.includes('Profil'), JSON.stringify(de));

  const bad = (u.errs || []).filter(e => !/403|Failed to load resource|net::ERR|jsdelivr|unpkg/i.test(String(e)));
  check(T + 'L10: no page errors', bad.length === 0, bad.slice(0, 3).join(' | '));
  await u.ctx.browser().close().catch(() => { });
  summary();
})().catch(e => { console.error('TEST CRASH', e); process.exit(1); });
