/* Share tray (real friends, real inbox message), Repost inside Share, Sound button + sheet, Tag people in Create, and the download fallbacks.
   Chromium emulation only; saving to Photos / the iOS share sheet needs a real iPhone (UNVERIFIED). */
const { newUser, check, sleep, summary } = require('../lib.js');
const { seed, U } = require('./seed.js');
const DEV = process.env.DEVICE || 'iphone', T = DEV + ' ';
(async () => {
  await seed(); const errs = [];
  const u = await newUser(U.A, { settle: 3000, theme: 'dark', scheme: 'dark', device: DEV }), p = u.p; p.on('pageerror', e => errs.push(String(e).slice(0, 160)));
  await sleep(800);
  const rail = await p.evaluate(() => { const s = document.querySelector('#lgtt .lgtt-slide.is-active'); return s ? { sound: !!s.querySelector('[data-act="sound"]'), repost: !!s.querySelector('[data-act="repost"]'), label: (s.querySelector('[data-n="sound"]') || {}).textContent } : null; });
  check(T + 'S1: the feed buttons have a Sound button and no Repost button', !!rail && rail.sound && !rail.repost && rail.label === 'Sound', JSON.stringify(rail));

  await p.evaluate(() => document.querySelector('#lgtt .lgtt-slide.is-active [data-act="share"]').click()); await sleep(900);
  const tray = await p.evaluate(() => ({ people: [...document.querySelectorAll('#lgttSharePeople [data-share-chat]')].map(b => b.dataset.shareChat), repost: !!document.querySelector('#lgttShareActions [data-sa="repost"]'), dl: !!document.querySelector('#lgttShareActions [data-sa="download"]') }));
  check(T + 'S2: Repost and Download are in the Share tray', tray.repost && tray.dl, JSON.stringify(tray));
  check(T + 'S3: the friends row lists real people (ids from the database, no demo chats)', tray.people.length >= 1 && tray.people.includes(U.B) && tray.people.every(id => /^[0-9a-f]{8}-/.test(id)), JSON.stringify(tray.people));

  await p.evaluate(id => document.querySelector('#lgttSharePeople [data-share-chat="' + id + '"]').click(), U.B); await sleep(300);
  check(T + 'S4: picking a friend shows the Send bar', await p.evaluate(() => !document.getElementById('lgttShareSend').hidden));
  await p.evaluate(() => { document.getElementById('lgttShareMsg').value = 'look at this'; document.querySelector('[data-act="share-send"]').click(); }); await sleep(1200);
  const msgs = await p.evaluate(async ([a, b]) => { const r = await window.bmnSupabase.from('messages').select('*').eq('sender_id', a).eq('recipient_id', b); return r.data || []; }, [U.A, U.B]);
  check(T + 'S5: Send writes a real inbox message to that friend with the video link', msgs.length === 1 && /Shared a BMN video/.test(msgs[0].content) && /#reel-/.test(msgs[0].content) && /look at this/.test(msgs[0].content), JSON.stringify(msgs.map(m => m.content)));
  check(T + 'S6: the tray closes after sending', await p.evaluate(() => document.getElementById('lgttShare').getAttribute('aria-hidden') === 'true'));

  await p.evaluate(() => document.querySelector('#lgtt .lgtt-slide.is-active [data-act="sound"]').click()); await sleep(900);
  const snd = await p.evaluate(() => { const s = document.querySelector('.bmn-shr'); return s ? { t: s.textContent, use: !!s.querySelector('[data-use]') } : null; });
  const vis = await p.evaluate(() => { const s = document.querySelector('.bmn-shr'); if (!s) return null; const r = s.getBoundingClientRect(), cs = getComputedStyle(s), sc = getComputedStyle(s.parentElement); return { w: r.width, h: r.height, vis: cs.visibility, disp: sc.display, sv: sc.visibility }; });
  check(T + 'S7b: the sheet is really visible on screen (the app hides every <body> child except #lgtt)', !!vis && vis.w > 200 && vis.h > 100 && vis.vis === 'visible' && vis.disp !== 'none' && vis.sv === 'visible', JSON.stringify(vis));
  check(T + 'S7: Sound opens a sheet naming the original sound with a "Use this sound" button', !!snd && /Original sound/.test(snd.t) && snd.use, JSON.stringify(snd && snd.t.slice(0, 120)));
  await p.evaluate(() => document.querySelector('.bmn-shr [data-use]').click()); await sleep(2200);
  const cap = await p.evaluate(() => { const c = document.getElementById('bmnOverlayCaptionV17'); return c ? c.value : null; });
  check(T + 'S8: "Use this sound" opens Create with the sound credit in the caption', typeof cap === 'string' && /\u266B Original sound \u00B7 @/.test(cap), JSON.stringify(cap));

  await sleep(400);
  const tagBtn = await p.evaluate(() => !!document.getElementById('bmnTagBtnV1'));
  check(T + 'S9: Create has a Tag people button', tagBtn);
  if (tagBtn) {
    await p.evaluate(() => document.getElementById('bmnTagBtnV1').click()); await sleep(900);
    const rows = await p.evaluate(() => [...document.querySelectorAll('.bmn-shr .person')].map(b => b.dataset.id));
    check(T + 'S10: the tag picker lists real people', rows.includes(U.B), JSON.stringify(rows));
    const handle = await p.evaluate(async b => { const r = await window.bmnSupabase.from('profiles').select('username').eq('id', b).single(); return r.data && r.data.username; }, U.B);
    await p.evaluate(b => document.querySelector('.bmn-shr .person[data-id="' + b + '"]').click(), U.B); await sleep(200);
    await p.evaluate(() => document.querySelector('.bmn-shr [data-go]').click()); await sleep(700);
    const cap2 = await p.evaluate(() => document.getElementById('bmnOverlayCaptionV17').value);
    check(T + 'S11: Add tags puts @username in the caption (once)', !!handle && (cap2.match(new RegExp('@' + handle + '(\\s|$)', 'g')) || []).length === 1, JSON.stringify([handle, cap2]));
  }

  // download fallbacks (fetch is stubbed: the first read is blocked like a bucket without CORS)
  const dl = await p.evaluate(async () => {
    const KEY = 'uploads/11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222.mp4', SRC = 'https://api.example.test/api/media/play?key=' + encodeURIComponent(KEY);
    const real = window.fetch, calls = [];
    window.fetch = async (u) => { calls.push(String(u)); if (/\/play\?/.test(u)) throw new TypeError('blocked by CORS'); return new Response(new Blob(['x'], { type: 'video/mp4' }), { status: 200 }); };
    let b1 = null, e1 = null; try { b1 = await window.bmnFetchMediaBlob(SRC, 'a.mp4'); } catch (e) { e1 = String(e); }
    const firstCalls = calls.slice();
    window.fetch = async (u) => { calls.push('2:' + u); throw new TypeError('offline'); };
    let e2 = null; try { await window.bmnFetchMediaBlob(SRC, 'a.mp4'); } catch (e) { e2 = String(e); }
    window.fetch = real;
    return { ok1: !!b1 && b1.size === 1, e1, calls: firstCalls, e2, link: window.bmnMediaDownloadLink(SRC, 'a.mp4'), none: window.bmnMediaDownloadLink('https://x.test/video.mp4', 'a.mp4') };
  });
  check(T + 'D1: a blocked direct read falls back to the API /file route', dl.ok1 && dl.calls.length === 2 && /\/api\/media\/file\?key=uploads%2F/.test(dl.calls[1]), JSON.stringify(dl.calls));
  check(T + 'D2: when both reads fail it throws (so the app can use the download link)', !!dl.e2, dl.e2);
  check(T + 'D3: the download link points at /api/media/download-link (the public signed redirect; /download is the signed-in streaming route) with the key and a file name', /^https:\/\/api\.example\.test\/api\/media\/download-link\?key=uploads%2F.+&name=a\.mp4$/.test(dl.link || ''), dl.link);
  check(T + 'D4: a plain (non-API) video URL has no download link and is left alone', dl.none === null, String(dl.none));

  await u.ctx.close();
  check(T + 'no script errors', errs.length === 0, errs.join(' | ')); summary(); process.exit(0);
})();
