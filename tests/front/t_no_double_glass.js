/* No two glass layers on top of each other. TEST ONLY (Chromium emulation of the iPhone tier; Safari itself cannot be run here).
 * For every visible element that paints glass (a backdrop blur, or a rim made of inset shadows) on the feed, settings, profile,
 * discover and inbox pages, in Clear / Frosted / Tinted and dark / light: no other glass element may sit within 14px of the same box
 * (same size, same place) - that is the "two outlines" look. The engine's own parts (.lg-* inside .bmn-gs/.bmn-gn/.bmn-surface) count as ONE. */
const { newUser, check, sleep, summary, U } = require('../lib.js');
const { seed } = require('./seed.js');
const DEV = process.env.DEVICE || 'iphone', T = DEV + ' ';
(async () => {
  await seed();
  for (const theme of ['dark', 'light']) {
    const u = await newUser(U.A, { settle: 3200, theme, scheme: theme, device: DEV }); const p = u.p;
    for (const mode of ['clear', 'frosted', 'tinted']) {
      await p.evaluate(m => { document.documentElement.setAttribute('data-bmn-glass', m); }, mode);
      for (const page of ['feed', 'settings', 'profile', 'discover', 'inbox']) {
        await p.evaluate(async pg => {
          try { if (window.LGTT && LGTT.closeOverlays) LGTT.closeOverlays(); } catch (_) {}
          document.querySelectorAll('.lgtt-over.open,.lgtt-over.on').forEach(e => e.classList.remove('open', 'on'));
          if (pg === 'feed') LGTT.setView('feed'); else if (pg === 'settings') LGTT.openSettings(); else if (pg === 'profile') LGTT.setView('profile'); else if (pg === 'discover') LGTT.setView('discover'); else if (window.BMNRealInbox) BMNRealInbox.open();
        }, page);
        await sleep(900);
        const dup = await p.evaluate(() => {
          const eng = e => e.closest('.bmn-gs,.bmn-gn,.bmn-surface,.bmn-gm,.bmn-gsh,.bmn-gw,.bmn-gsl');
          const glass = [...document.querySelectorAll('body *')].filter(e => {
            const r = e.getBoundingClientRect(); if (r.width < 28 || r.height < 20 || r.width > innerWidth * .98 && r.height > innerHeight * .5) return false;
            const c = getComputedStyle(e); if (c.display === 'none' || c.visibility === 'hidden' || +c.opacity === 0) return false;
            if (r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth) return false;
            const stack = document.elementsFromPoint(Math.min(innerWidth - 1, Math.max(0, r.x + r.width / 2)), Math.min(innerHeight - 1, Math.max(0, r.y + r.height / 2)));
            for (const t of stack) { if (t === e || e.contains(t) || t.contains(e)) break; const bg = getComputedStyle(t).backgroundColor, m = bg.match(/[\d.]+/g) || []; const al = bg.startsWith('rgba') ? +m[3] : (bg === 'transparent' ? 0 : 1); const tr = t.getBoundingClientRect(); if (al >= .95 && tr.width * tr.height >= 6 * r.width * r.height && tr.width > 300) return false; }   // under an opaque page = not seen (glass layers are see-through, so they do not hide each other)
            const bf = c.backdropFilter || c.webkitBackdropFilter || 'none';
            const rim = /inset/.test(c.boxShadow) && (c.boxShadow.match(/inset/g) || []).length >= 2;
            return (bf !== 'none' && !/^(none)$/.test(bf)) || rim;
          });
          const key = e => { const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; };
          const bad = [];
          for (let i = 0; i < glass.length; i++) for (let j = i + 1; j < glass.length; j++) {
            const a = glass[i], b = glass[j]; if (a.contains(b) && eng(a) === eng(b) && eng(a)) continue;
            if (eng(a) && eng(a) === eng(b)) continue;
            const ka = key(a), kb = key(b); if (ka.every((v, k) => Math.abs(v - kb[k]) <= 14)) bad.push((a.id || a.className.toString().split(' ')[0]) + ' + ' + (b.id || b.className.toString().split(' ')[0]));
          }
          return bad.slice(0, 6);
        });
        check(T + theme + ' ' + mode + ' ' + page + ': no stacked glass layers', dup.length === 0, JSON.stringify(dup));
      }
    }
    await u.ctx.close();
  }
  summary(); process.exit(0);
})();
