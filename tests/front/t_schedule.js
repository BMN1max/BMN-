/* Scheduled uploads + trial posts — Chromium emulation only. The database is the fixture (a generic fake, NOT real Postgres/RLS);
 * the real SQL was checked separately on a scratch Postgres 16. Upload and the post insert are stubbed at the page edge.
 * Nothing here proves behaviour on a physical phone. */
const path = require('path');
const { newUser, check, sleep, summary, U } = require('../lib.js');
const MEDIA = process.env.MEDIA_DIR || '/tmp/media';
const DEVICE = process.env.DEVICE || 'iphone';
const T = DEVICE + ' ';
const click = (p, sel) => p.evaluate(s => document.querySelector(s).click(), sel);
const idle = async (p, ms) => { const t0 = Date.now(); while (Date.now() - t0 < (ms || 60000)) { if (await p.evaluate(() => { const R = document.getElementById('bmnStudio'); return !R || !R.classList.contains('busy'); })) return; await sleep(300); } };
(async () => {
  const u = await newUser(U.A, { settle: 3000, theme: 'dark', scheme: 'dark', device: DEVICE });
  const p = u.p;
  await p.evaluate(() => {
    window.__ins = []; window.__notes = []; window.__realInsert = window.bmnInsertPost;
    window.bmnInsertPost = async (c, uid, title, caption, media, thumb, extra) => { window.__ins.push({ uid, extra: extra || null }); return { error: null }; };
    window.uploadCommunityFile = async (f, folder, cb) => { cb && cb(100); return 'storage:test/' + f.name; };
    window.resolveStorageUrl = async v => v;
    window.bmnCV20 && (window.bmnCV20.upload = async f => 'https://media.test/v/' + f.name);
    window.loadCommunityPosts = async () => { };
  });

  // ---- A. pure visibility rules
  const A = await p.evaluate(() => {
    const V = window.BMNVX.visible; let tenth = 0; const N = 2000;
    for (let i = 0; i < N; i++) if (V({ id: 'post-' + i, u: 'someone', _trial: true })) tenth++;
    return {
      normal: V({ id: 'a', u: 'x' }), sched: V({ id: 'a', u: 'x', _st: 'scheduled' }), schedOwn: V({ id: 'a', u: 'bmn', _st: 'scheduled' }),
      trialOwn: V({ id: 'a', u: 'bmn', _trial: true }), tenth, same: V({ id: 'q1', u: 'x', _trial: true }) === V({ id: 'q1', u: 'x', _trial: true }), nul: V(null)
    };
  });
  check(T + 'A: a normal post is visible', A.normal === true);
  check(T + 'A: a scheduled post never shows in the feed, even to its owner', A.sched === false && A.schedOwn === false);
  check(T + 'A: a trial post always shows to its owner', A.trialOwn === true);
  check(T + 'A: a trial post reaches roughly 1 in 10 other viewers', A.tenth > 120 && A.tenth < 290, String(A.tenth));
  check(T + 'A: the trial choice is stable for the same viewer', A.same === true);
  check(T + 'A: null is not visible', A.nul === false);

  // ---- B. schema probe: not migrated -> hidden, migrated -> shown
  const B1 = await p.evaluate(async () => {
    const real = window.bmnSupabase.from.bind(window.bmnSupabase);
    window.bmnSupabase.from = t => { const q = real(t); if (t === 'posts') { const o = { select: () => ({ limit: async () => ({ data: null, error: { code: '42703', message: 'column posts.publish_at does not exist' } }) }) }; return o; } return q; };
    window.__realFrom = real; return await window.BMNVX.schema();
  });
  check(T + 'B: a database without the new columns reports false', B1 === false);
  const B2 = await p.evaluate(async () => { window.bmnSupabase.from = window.__realFrom; return await window.BMNVX.schema(); });
  check(T + 'B: with the columns present it reports true', B2 === true);

  // ---- C. Studio publish screen
  async function toPublish() {
    await click(p, '#lgttDock [data-dock="create"]'); await sleep(900);
    await p.setInputFiles('#bmnCam .bmn-cam-bot input', [path.join(MEDIA, 'photo1.png')]); await sleep(2500);
    await click(p, '#bmnStudio [data-act="topub"]'); await sleep(1500);
  }
  await p.evaluate(() => { window.BMNVX.schema = () => Promise.resolve(false); });
  await toPublish();
  check(T + 'C: without the migration the card is hidden (no dead controls)', await p.evaluate(() => document.querySelector('#bmnStudio [data-vx-pub]').hidden === true));
  await click(p, '#bmnStudio [data-act="publish"]'); await sleep(800); await idle(p); await sleep(500);
  const ins1 = await p.evaluate(() => window.__ins.slice());
  check(T + 'C: a normal publish sends no extra fields', ins1.length === 1 && (ins1[0].extra === null || Object.keys(ins1[0].extra).length === 0), JSON.stringify(ins1));

  await p.evaluate(() => { window.__ins.length = 0; window.BMNVX.schema = () => Promise.resolve(true); });
  await toPublish();
  check(T + 'C: with the migration the card shows', await p.evaluate(() => { const c = document.querySelector('#bmnStudio [data-vx-pub]'); const r = c.getBoundingClientRect(); return !c.hidden && r.width > 0 && r.height > 0; }));
  // too-soon time is refused before anything uploads or posts
  await p.evaluate(() => { const i = document.querySelector('#bmnStudio [data-sched]'); const d = new Date(Date.now() + 10000); const z = n => String(n).padStart(2, '0'); i.value = d.getFullYear() + '-' + z(d.getMonth() + 1) + '-' + z(d.getDate()) + 'T' + z(d.getHours()) + ':' + z(d.getMinutes()); });
  await click(p, '#bmnStudio [data-act="publish"]'); await sleep(900);
  check(T + 'C: a time that is too soon is refused with a message, nothing posted', await p.evaluate(() => window.__ins.length === 0 && /at least a minute/i.test(document.querySelector('#bmnStudio [data-status]').textContent)));
  // valid schedule + trial
  const when = await p.evaluate(() => { const i = document.querySelector('#bmnStudio [data-sched]'); const d = new Date(Date.now() + 3 * 3600e3); const z = n => String(n).padStart(2, '0'); i.value = d.getFullYear() + '-' + z(d.getMonth() + 1) + '-' + z(d.getDate()) + 'T' + z(d.getHours()) + ':' + z(d.getMinutes()); document.querySelector('#bmnStudio [data-trial]').checked = true; return d.getTime(); });
  await click(p, '#bmnStudio [data-act="publish"]'); await sleep(800); await idle(p); await sleep(600);
  const ins2 = await p.evaluate(() => window.__ins.slice());
  check(T + 'C: exactly one post is sent', ins2.length === 1, String(ins2.length));
  const ex = ins2[0] && ins2[0].extra || {};
  check(T + 'C: it is saved as scheduled, with the chosen time (to the minute)', ex.status === 'scheduled' && Math.abs(new Date(ex.publish_at).getTime() - when) < 61000, JSON.stringify(ex));
  check(T + 'C: the trial flag is sent', ex.trial === true);
  check(T + 'C: the Studio closed after saving', await p.evaluate(() => { const R = document.getElementById('bmnStudio'); return !R || !R.classList.contains('open'); }));

  // ---- D. the real insert: schedule options use ONE exact insert and never the old fallbacks
  const D = await p.evaluate(async () => {
    const calls = []; const mk = err => ({ from: t => ({ insert: async row => { calls.push({ t, row }); return { error: err }; } }) });
    const miss = { code: '42703', message: 'column "publish_at" of relation "posts" does not exist' };
    const r1 = await window.__realInsert(mk(miss), 'u1', 'T', 'cap', 'https://m/x.mp4', null, { status: 'scheduled', publish_at: '2030-01-01T00:00:00.000Z' });
    const n1 = calls.length, row = calls[0] && calls[0].row;
    calls.length = 0;
    const r2 = await window.__realInsert(mk(null), 'u1', 'T', 'cap', 'https://m/x.mp4', null, { trial: true });
    return { n1, err1: !!(r1 && r1.error), status: row && row.status, uid: row && row.user_id, ok2: !!(r2 && !r2.error), n2: calls.length, trial: calls[0] && calls[0].row.trial };
  });
  check(T + 'D: a failed scheduled insert is tried once, with no fallback that would publish it now', D.n1 === 1 && D.err1 === true && D.status === 'scheduled', JSON.stringify(D));
  check(T + 'D: the row carries the owner id', D.uid === 'u1');
  check(T + 'D: a trial insert succeeds in one call', D.ok2 && D.n2 === 1 && D.trial === true);

  summary(); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
