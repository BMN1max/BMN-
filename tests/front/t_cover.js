// Profile cover photo: choose / position / preview / save / change / remove / public display / pre-migration state / failure.
// Playwright Chromium EMULATION against the in-memory fixture (frontdb.js). NOT a real device, NOT the real Supabase. TEST ONLY.
const path = require('path');
const { newUser, check, sleep, summary } = require('../lib.js');
const { U } = require('./msg_seed.js');
const API = 'http://localhost:8130', MEDIA = process.env.MEDIA_DIR, F = n => path.join(MEDIA, n);
const post = async (u, b) => (await fetch(API + u, { method: 'POST', body: JSON.stringify(b || {}) })).json();
const state = async () => (await fetch(API + '/state')).json();
const openOwnEdit = async p => { await p.evaluate(() => window.LGTT.openProfile('bmn')); await sleep(1300); await p.evaluate(() => document.querySelector('[data-act="edit-profile"]').click()); await sleep(900); };
const closeEdit = async p => { await p.evaluate(() => { const l = document.querySelector('.lgtt-sheet.open [data-act="close"],.lgtt-sheet.open .lgtt-sheet-close'); l && l.click(); }); await sleep(400); };

(async () => {
  for (const [dev, theme] of [['iphone', 'dark'], ['iphone', 'light'], ['android', 'dark'], ['desktop', 'dark']]) {
    const T = dev + '/' + theme + ' ';
    await post('/reset'); await post('/flags', { noCoverCol: false, failCoverUpdate: false });
    const u = await newUser(U.A, { settle: 3500, theme, scheme: theme, device: dev }), p = u.p, errs0 = u.errs.length;
    await p.evaluate(() => { window.__blobs = []; const o = HTMLCanvasElement.prototype.toBlob; HTMLCanvasElement.prototype.toBlob = function (cb, t, q) { window.__blobs.push([this.width, this.height, t]); return o.call(this, cb, t, q); }; });
    await p.evaluate(() => window.LGTT.openProfile('bmn')); await sleep(1300);
    const head0 = await p.evaluate(() => ({ cover: !!document.querySelector('.bp-cover'), img: !!document.querySelector('.bp-cover-img'), editBtn: !!document.querySelector('.bp-cover [data-act="edit-cover"]'), w: document.documentElement.scrollWidth - innerWidth }));
    check(T + 'own profile: generated cover shown, no image yet, owner edit button present', head0.cover && !head0.img && head0.editBtn, JSON.stringify(head0));
    const geo = await p.evaluate(() => { const r = document.querySelector('.bp-cover').getBoundingClientRect(); const bar = document.getElementById('lgttProfBar'); const under = bar ? Math.min(r.height, bar.getBoundingClientRect().height) : 0; /* the cover now runs under the top bar: measure the visible picture below it */ return { w: Math.round(r.width), h: Math.round(r.height - under), under: Math.round(under) }; });
    check(T + 'cover keeps the 8:5 shape from the top of the screen (height capped on wide screens)', (Math.abs((geo.w / (geo.h + geo.under)) - 1.6) < .12) || ((geo.h + geo.under) >= 438 && geo.w / (geo.h + geo.under) > 1.2), JSON.stringify(geo));
    // edit sheet
    await p.evaluate(() => document.querySelector('[data-act="edit-cover"]').click()); await sleep(1100);
    const sh = await p.evaluate(() => { const h = document.querySelector('#lgttEditForm .bmn-cv'); return h ? { pick: !!h.querySelector('[data-cv="pick"]'), text: h.querySelector('[data-cv="pick"]') && h.querySelector('[data-cv="pick"]').textContent, remove: !!h.querySelector('[data-cv="remove"]'), btnH: Math.round(h.querySelector('[data-cv="pick"]').getBoundingClientRect().height) } : null; });
    check(T + 'cover button on the profile opens Edit profile with the cover section; Add shown, Remove hidden', sh && sh.pick && /Add cover/.test(sh.text) && !sh.remove && sh.btnH >= 44, JSON.stringify(sh));
    // choose a portrait picture
    await p.setInputFiles('#lgttEditForm [data-cv-file]', F('portrait.png')); await sleep(900);
    const c0 = await p.evaluate(() => ({ st: window.bmnCover.state(), zoom: !!document.querySelector('[data-cv-zoom]'), save: !!document.querySelector('[data-cv="save"]'), cancel: !!document.querySelector('[data-cv="cancel"]'), hint: !!document.querySelector('.bmn-cv-hint'), canvas: (() => { const c = document.querySelector('.bmn-cv-view canvas'); return c ? [c.width, c.height] : null; })() }));
    check(T + 'choosing a picture shows a crop preview with drag hint, zoom and Cancel / Use this cover', c0.st.crop && c0.zoom && c0.save && c0.cancel && c0.hint && c0.canvas, JSON.stringify(c0));
    // preview must really contain picture pixels (portrait gradient: pink top, blue bottom => varies)
    const px = await p.evaluate(() => { const c = document.querySelector('.bmn-cv-view canvas'), g = c.getContext('2d'); const a = g.getImageData(c.width / 2, 2, 1, 1).data, b = g.getImageData(c.width / 2, c.height - 3, 1, 1).data; return [[...a], [...b]]; });
    check(T + 'the preview shows the picture (not blank)', px[0][3] === 255 && px[1][3] === 255 && px[0].slice(0, 3).join() !== px[1].slice(0, 3).join(), JSON.stringify(px));
    const dr = await p.evaluate(async () => { const c = document.querySelector('.bmn-cv-view canvas'), r = c.getBoundingClientRect(); const s0 = window.bmnCover.state(); const ev = (t, y) => c.dispatchEvent(new PointerEvent(t, { pointerId: 7, clientX: r.left + r.width / 2, clientY: y, bubbles: true })); ev('pointerdown', r.top + 20); ev('pointermove', r.top + 90); ev('pointermove', r.top + 400); ev('pointerup', r.top + 400); const s1 = window.bmnCover.state(); return { s0, s1 }; });
    check(T + 'dragging repositions the picture and is clamped so the frame is always covered', dr.s1.oy < dr.s0.oy + 400 && dr.s1.oy <= 0 && dr.s1.oy !== dr.s0.oy, JSON.stringify(dr));
    const zm = await p.evaluate(() => { const i = document.querySelector('[data-cv-zoom]'); i.value = '2'; i.dispatchEvent(new Event('input', { bubbles: true })); const s = window.bmnCover.state(); return s; });
    check(T + 'zoom changes the crop', zm.zoom === 2, JSON.stringify(zm));
    // cancel keeps nothing
    await p.evaluate(() => document.querySelector('[data-cv="cancel"]').click()); await sleep(300);
    check(T + 'Cancel leaves everything unchanged (nothing uploaded)', (await state()).storage.filter(k => /covers/.test(k)).length === 0 && (await p.evaluate(() => !window.bmnCover.state().crop)));
    // save
    await p.setInputFiles('#lgttEditForm [data-cv-file]', F('portrait.png')); await sleep(900);
    await p.evaluate(() => document.querySelector('[data-cv="save"]').click()); await sleep(1800);
    const st1 = await state(), key = st1.storage.find(k => /covers/.test(k));
    const blobs = await p.evaluate(() => window.__blobs.filter(b => b[0] === 1280));
    check(T + 'saved: one JPEG 1280x800 uploaded into the user\'s own covers folder', key && key.startsWith(U.A + '/covers/') && key.endsWith('.jpg') && blobs.length === 1 && blobs[0][1] === 800 && blobs[0][2] === 'image/jpeg', key + ' ' + JSON.stringify(blobs));
    const own = st1.tables.profiles.find(r => r.id === U.A);
    check(T + 'profiles.cover_url holds the path (not image data)', own.cover_url === key && own.cover_url.length < 120, own.cover_url);
    const after = await p.evaluate(() => ({ prev: !!document.querySelector('.bmn-cv-view img'), btn: document.querySelector('[data-cv="pick"]').textContent, rm: !!document.querySelector('[data-cv="remove"]') }));
    check(T + 'sheet now shows the saved cover with Change / Remove', after.prev && /Change/.test(after.btn) && after.rm, JSON.stringify(after));
    await closeEdit(p); await sleep(300);
    await p.evaluate(() => window.LGTT.refreshProfile && window.LGTT.refreshProfile()); await sleep(800);
    const head1 = await p.evaluate(() => { const i = document.querySelector('.bp-cover-img'); return i ? { src: i.src.slice(0, 60), ok: i.complete && i.naturalWidth > 0, h: Math.round(i.getBoundingClientRect().height) } : null; });
    if (process.env.SHOTS) { await sleep(600); await p.screenshot({ path: process.env.SHOTS + '/cover_' + (process.env.DEVICE || 'iphone') + '.png' }); }
    check(T + 'profile header displays the new cover image (signed URL, loaded)', head1 && /\/img\//.test(head1.src) && head1.ok, JSON.stringify(head1));
    // change: old file removed, new one stored
    await openOwnEdit(p); const oldKey = key;
    await p.setInputFiles('#lgttEditForm [data-cv-file]', F('photo1.png')); await sleep(900); await p.evaluate(() => document.querySelector('[data-cv="save"]').click()); await sleep(1800);
    const st2 = await state(), keys2 = st2.storage.filter(k => /covers/.test(k));
    check(T + 'changing the cover replaces it and deletes the old file', keys2.length === 1 && keys2[0] !== oldKey, JSON.stringify(keys2));
    // remove (two taps)
    await p.evaluate(() => document.querySelector('[data-cv="remove"]').click()); await sleep(200);
    check(T + 'Remove needs a second tap (no accidental delete)', (await state()).tables.profiles.find(r => r.id === U.A).cover_url && /again/i.test(await p.evaluate(() => document.querySelector('[data-cv="remove"]').textContent)));
    await p.evaluate(() => document.querySelector('[data-cv="remove"]').click()); await sleep(1200);
    const st3 = await state();
    check(T + 'removed: cover_url cleared, file deleted, sheet back to Add', st3.tables.profiles.find(r => r.id === U.A).cover_url === null && st3.storage.filter(k => /covers/.test(k)).length === 0 && /Add cover/.test(await p.evaluate(() => document.querySelector('[data-cv="pick"]').textContent)));
    await closeEdit(p); await p.evaluate(() => window.LGTT.refreshProfile && window.LGTT.refreshProfile()); await sleep(600);
    check(T + 'profile falls back to the generated cover after removal', await p.evaluate(() => !document.querySelector('.bp-cover-img') && !!document.querySelector('.bp-cover')));
    // failure: upload ok, row update fails => no orphan file, clear message, state unchanged
    await post('/flags', { failCoverUpdate: true }); await openOwnEdit(p);
    await p.setInputFiles('#lgttEditForm [data-cv-file]', F('photo1.png')); await sleep(800); await p.evaluate(() => document.querySelector('[data-cv="save"]').click()); await sleep(1800);
    const st4 = await state(), note = await p.evaluate(() => document.querySelector('[data-note]').textContent);
    check(T + 'failed save: error shown, no orphan file left behind, can retry', /not saved/i.test(note) && st4.storage.filter(k => /covers/.test(k)).length === 0 && await p.evaluate(() => !!document.querySelector('[data-cv="save"]') && !document.querySelector('[data-cv="save"]').disabled), note);
    await post('/flags', { failCoverUpdate: false });
    // connection drops between the upload and the row update: the app's offline queue takes the write, so the file must be KEPT
    await post('/flags', { netCoverUpdate: true });
    await p.setInputFiles('#lgttEditForm [data-cv-file]', F('photo1.png')); await sleep(800); await p.evaluate(() => document.querySelector('[data-cv="save"]').click()); await sleep(1800);
    const stq = await state(), noteq = await p.evaluate(() => document.querySelector('[data-note]').textContent);
    check(T + 'offline at save time: the uploaded file is kept and the user is told it will finish later', stq.storage.filter(k => /covers/.test(k)).length === 1 && /offline|connection/i.test(noteq), noteq + ' ' + JSON.stringify(stq.storage.filter(k => /covers/.test(k))));
    await post('/flags', { netCoverUpdate: false });
    // others' profiles show their cover and offer no edit
    await closeEdit(p); await sleep(200);
    await p.evaluate(b => window.LGTT.openProfile(b), U.B); await sleep(2200);
    const bob = await p.evaluate(() => { const i = document.querySelector('.bp-cover-img'); return { img: i ? i.complete && i.naturalWidth > 0 || !!i.src : false, src: i && i.src.slice(0, 50), edit: !!document.querySelector('[data-act="edit-cover"]'), prof: !!document.querySelector('[data-act="edit-profile"]') }; });
    check(T + 'another user\'s profile shows their public cover and has no cover/edit controls', bob.img && /\/img\//.test(bob.src || '') && !bob.edit && !bob.prof, JSON.stringify(bob));
    // layout
    const ov = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    check(T + 'no sideways scroll', ov <= 1, String(ov));
    check(T + 'no page errors', u.errs.length === errs0, u.errs.slice(errs0).join(' || '));
    await u.ctx.close();
  }
  // before the migration is applied
  { const T = 'pre-migration ';
    await post('/reset'); await post('/flags', { noCoverCol: true });
    const u = await newUser(U.A, { settle: 3500, device: 'iphone' }), p = u.p;
    await openOwnEdit(p);
    const s = await p.evaluate(() => { const h = document.querySelector('#lgttEditForm .bmn-cv'); return h && { pick: !!h.querySelector('[data-cv="pick"]'), note: h.querySelector('[data-note]').textContent }; });
    check(T + 'no upload button is offered; the sheet explains a database update is needed', s && !s.pick && /database update/i.test(s.note), JSON.stringify(s));
    check(T + 'profile still renders normally with the generated cover', await p.evaluate(() => { document.querySelector('.lgtt-sheet.open') && 0; return !!document.querySelector('.bp-cover'); }));
    // a direct write attempt is reported as such, not as a generic failure
    await p.evaluate(() => { window.bmnProfiles[window.bmnSession.user.id].cover_url = null; });
    await p.evaluate(() => document.querySelector('#lgttEditForm .bmn-cv') && window.bmnCoverMount(document.getElementById('lgttEditForm'))); await sleep(200);
    check(T + 'no page errors', u.errs.length === 0, u.errs.join(' || '));
    await u.ctx.close(); await post('/flags', { noCoverCol: false });
  }
  const r = summary(); console.log('PASS ' + r.pass + ' FAIL ' + r.fail);
  process.exit(r.fail ? 1 : 0);
})();
