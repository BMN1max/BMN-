/* Feed videos keep their own shape: tall (9:16) fills the screen, square / 4:5 / 16:9 get object-fit: contain. Setting "Show videos in their own shape" can turn it off. Chromium EMULATION. TEST ONLY. */
const { newUser, check, sleep, summary } = require('../lib.js');
const { seedMessages, U } = require('./msg_seed.js');
(async () => {
  await seedMessages({ long: 0 });
  const u = await newUser(U.A, { settle: 3000, theme: 'dark', scheme: 'dark' }); const p = u.p;
  const res = await p.evaluate(() => {
    const out = {}; const host = document.querySelector('#lgtt .lgtt-media') || document.querySelector('#lgtt');
    [['9x16', 720, 1280], ['1x1', 1000, 1000], ['4x5', 800, 1000], ['16x9', 1280, 720], ['9x19', 590, 1280]].forEach(([k, w, h]) => {
      const v = document.createElement('video'); v.className = 'lgtt-vid'; Object.defineProperty(v, 'videoWidth', { value: w }); Object.defineProperty(v, 'videoHeight', { value: h });
      host.appendChild(v); window.BMNFeedFit.apply(v); out[k] = { fit: v.classList.contains('bmn-fit'), of: getComputedStyle(v).objectFit }; v.remove();
    });
    document.documentElement.classList.add('bmn-fit-off');
    const v = document.createElement('video'); v.className = 'lgtt-vid'; Object.defineProperty(v, 'videoWidth', { value: 1000 }); Object.defineProperty(v, 'videoHeight', { value: 1000 }); host.appendChild(v); window.BMNFeedFit.apply(v); out.off = getComputedStyle(v).objectFit; v.remove();
    document.documentElement.classList.remove('bmn-fit-off'); return out;
  });
  check('9:16 fills the screen (cover)', !res['9x16'].fit && res['9x16'].of === 'cover', JSON.stringify(res['9x16']));
  check('tall phone-shaped 9:19 fills the screen', !res['9x19'].fit, JSON.stringify(res['9x19']));
  check('1:1 keeps its own shape (contain)', res['1x1'].fit && res['1x1'].of === 'contain', JSON.stringify(res['1x1']));
  check('4:5 keeps its own shape (contain)', res['4x5'].fit && res['4x5'].of === 'contain', JSON.stringify(res['4x5']));
  check('16:9 keeps its own shape (contain)', res['16x9'].fit && res['16x9'].of === 'contain', JSON.stringify(res['16x9']));
  check('turning the setting off puts square videos back to cover', res.off === 'cover', res.off);
  await u.ctx.close(); summary(); process.exit(0);
})();
