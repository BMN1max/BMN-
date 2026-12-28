/* Settings inner pages are ONE grouped list per section (iOS style): solid card, straight rows with hairline dividers, no per-row pill/shadow, no "Saved to your account" pills. Chromium EMULATION, TEST ONLY. */
const { newUser, check, sleep, summary } = require('../lib.js');
const { seedMessages, U } = require('./msg_seed.js');
(async () => {
  await seedMessages({ long: 0 });
  for (const theme of ['dark', 'light']) {
    const u = await newUser(U.A, { settle: 3000, theme, scheme: theme }); const p = u.p;
    await p.evaluate(() => window.LGTT.openSettings()); await sleep(1000);
    for (const area of ['account', 'privacy', 'content']) {
      const ok = await p.evaluate(a => { const t = document.querySelector('.bs-tile[data-area="' + a + '"]'); if (t) t.click(); return !!t; }, area); await sleep(900);
      const r = await p.evaluate(() => {
        const rows = [...document.querySelectorAll('#lgttSettings .lgtt-set-row')], cards = [...document.querySelectorAll('#lgttSettings .lgtt-set-group .lgtt-set-card')];
        const bad = rows.filter(x => { const c = getComputedStyle(x); return parseFloat(c.borderTopWidth) > 0 || parseFloat(c.borderTopLeftRadius) > 0 || (c.boxShadow && c.boxShadow !== 'none') || (c.backdropFilter && c.backdropFilter !== 'none') || !/rgba\(0, 0, 0, 0\)|transparent/.test(c.backgroundColor) && c.backgroundColor !== 'rgba(0, 0, 0, 0)'; }).length;
        const cardBg = cards.length ? getComputedStyle(cards[0]) : null;
        const pills = [...document.querySelectorAll('#lgttSettings .bs-tag-acct')].filter(e => e.offsetParent !== null).length;
        const lines = rows.filter((x, i) => i > 0 && x.parentElement === rows[i - 1].parentElement).filter(x => { const b = getComputedStyle(x, '::before'); return b.content !== 'none' && parseFloat(b.height) > 0 && parseFloat(b.height) <= 1; }).length;
        return { rows: rows.length, cards: cards.length, bad, pills, lines, bg: cardBg && cardBg.backgroundColor, bf: cardBg && cardBg.backdropFilter, r: cardBg && cardBg.borderTopLeftRadius };
      });
      check(theme + '/' + area + ': page opens with grouped cards', ok && r.cards >= 1 && r.rows >= 2, JSON.stringify(r));
      check(theme + '/' + area + ': rows are straight (no border, radius, shadow, blur or own fill)', r.bad === 0, String(r.bad));
      check(theme + '/' + area + ': no "Saved to your account" pills', r.pills === 0, String(r.pills));
      check(theme + '/' + area + ': hairline dividers between rows', r.lines >= Math.max(0, r.rows - r.cards - 2), JSON.stringify(r));
      check(theme + '/' + area + ': card is a solid surface with no blur', r.bg && !/rgba\(.*, 0\)/.test(r.bg) && (!r.bf || r.bf === 'none'), JSON.stringify(r));
      await p.evaluate(() => { const b = document.querySelector('#lgttSettings [data-act="close-layer"], #lgttSettings .lgtt-over-h button'); b && b.click(); }); await sleep(500);
    }
    await u.ctx.close();
  }
  summary(); process.exit(0);
})();
