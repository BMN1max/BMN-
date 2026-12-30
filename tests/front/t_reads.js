/* BMN Reads: browse by tag, read chapter by chapter, offline copy, write + publish. Chromium EMULATION + fixture backend (no RLS: RLS is tested in SQL). TEST ONLY. */
const { newUser, check, sleep, summary } = require('../lib.js');
const { seedMessages, U } = require('./msg_seed.js');
const DEV = process.env.DEVICE || 'iphone', T = DEV + ' ';
const id = n => 'e0000000-0000-4000-8000-' + String(n).padStart(12, '0');
const iso = m => new Date(Date.now() - m * 60000).toISOString();
const bk = (n, au, title, tags, status, about) => ({ id: id(n), author_id: au, title, about: about || ('About ' + title), cover_url: null, tags, status: status || 'published', created_at: iso(100 - n), updated_at: iso(100 - n), published_at: status === 'draft' ? null : iso(100 - n) });
const ch = (b, no, title, body, status) => ({ id: id(b * 100 + no), book_id: id(b), no, title, body, status: status || 'published', created_at: iso(50), updated_at: iso(50) });
(async () => {
  await seedMessages({ long: 0, extra: {
    reads_books: [bk(1, U.B, 'Moonlight Over Lagos', ['romance', 'drama'], 'published', 'Two strangers meet at a night market.'), bk(2, U.C, 'Atoms and Everything', ['science', 'non-fiction']), bk(3, U.B, 'Hidden draft', ['romance'], 'draft')],
    reads_chapters: [ch(1, 1, 'The market', 'The night air smelled of suya.\n\nShe turned around.'), ch(1, 2, 'The call', 'Her phone rang twice.'), ch(1, 3, 'Unpublished three', 'secret', 'draft'), ch(2, 1, 'What is matter', 'Everything is made of atoms.')]
  } });
  const u = await newUser(U.A, { settle: 3800, theme: 'dark', scheme: 'dark', device: DEV === 'iphone' ? undefined : DEV }), p = u.p;
  const errs = []; p.on('pageerror', e => errs.push(String(e).slice(0, 160)));
  const q = (sel, fn) => p.evaluate(([s, f]) => { const e = document.querySelector(s); return e ? (new Function('e', 'return ' + f))(e) : null; }, [sel, fn || 'true']);
  const click = async sel => { const ok = await p.evaluate(s => { const e = document.querySelector(s); if (!e) return false; e.click(); return true; }, sel); await sleep(650); return ok; };
  const body = () => p.evaluate(() => (document.getElementById('rdBody') || {}).innerText || '');
  for (let i = 0; i < 20 && !(await p.evaluate(() => window.BMNReads && BMNReads.known())); i++) await sleep(500);
  check(T + 'RD1: Reads switches itself on once its tables exist', await p.evaluate(() => !!(window.BMNReads && BMNReads.known())));
  // Spotlight (Discover) entry
  await p.evaluate(() => document.querySelector('#lgttTop [data-act="goto-discover"]').click()); await sleep(1800);
  const sp = await p.evaluate(() => { const e = document.querySelector('#bspReads [data-reads-open]'); if (!e) return null; e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(); const t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return { ok: !!(t && t.closest('[data-reads-open]')), x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  check(T + 'RD1b: Spotlight shows a Reads link that is really tappable', !!sp && sp.ok, JSON.stringify(sp));
  if (sp) { await p.evaluate(() => document.querySelector('#bspReads [data-reads-open]').click()); await sleep(1300); check(T + 'RD1c: the Spotlight link opens Reads', await p.evaluate(() => { const v = document.getElementById('rdView'); return !!(v && v.classList.contains('on')); })); await p.evaluate(() => document.querySelector('#rdView [data-rd="close"]').click()); await sleep(400); }
  await p.evaluate(() => { const b = document.querySelector('[data-spot="back"]'); if (b) b.click(); }); await sleep(900);
  // settings entry
  await p.evaluate(() => document.querySelector('[data-act="open-settings"]').click()); await sleep(700);
  await p.evaluate(() => document.querySelector('#lgttSetBody [data-area="content"]').click()); await sleep(600);
  const row = await p.evaluate(() => { const e = document.querySelector('#lgttSetBody [data-link="rd-open"]'); return !!e; });
  check(T + 'RD2: Settings > Content has the Reads row', row);
  await p.evaluate(() => document.querySelector('#lgttSetBody [data-link="rd-open"]').click()); await sleep(1500);
  check(T + 'RD3: the row opens Reads on top of everything (really visible)', await p.evaluate(() => { const v = document.getElementById('rdView'); if (!v || !v.classList.contains('on')) return false; const r = v.getBoundingClientRect(), t = document.elementFromPoint(r.left + r.width / 2, r.top + 120); return !!(t && t.closest('#rdView')); }));
  let b = await body();
  check(T + 'RD4: Browse lists the two published books and hides the draft', /Moonlight Over Lagos/.test(b) && /Atoms and Everything/.test(b) && !/Hidden draft/.test(b), b.slice(0, 200));
  await click('[data-rd="tag"][data-t="science"]'); b = await body();
  check(T + 'RD5: the science tag shows only the science book', /Atoms/.test(b) && !/Moonlight/.test(b));
  await click('[data-rd="tag"][data-t="all"]');
  await p.evaluate(() => { const i = document.getElementById('rdQ'); i.value = 'moon'; i.dispatchEvent(new Event('input', { bubbles: true })); }); await sleep(900); b = await body();
  check(T + 'RD6: search finds a book by name', /Moonlight/.test(b) && !/Atoms/.test(b));
  await p.evaluate(() => { const i = document.getElementById('rdQ'); i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true })); }); await sleep(900);
  await click('[data-rd="book"][data-id="' + id(1) + '"]'); b = await body();
  check(T + 'RD7: book page shows about, tags, two PUBLISHED chapters (not the draft one)', /night market/.test(b) && /#romance/.test(b) && /1\. The market/.test(b) && /2\. The call/.test(b) && !/Unpublished three/.test(b), b.slice(0, 300));
  await click('[data-rd="read"][data-no="1"]'); b = await body();
  check(T + 'RD8: Start reading opens chapter 1 with its text', /Chapter 1: The market/.test(b) && /smelled of suya/.test(b) && /She turned around/.test(b), b.slice(0, 200));
  check(T + 'RD9: paragraphs are split on blank lines', (await q('#rdText', 'e.querySelectorAll("p").length')) === 2);
  const fs0 = await q('#rdText', 'parseFloat(e.style.fontSize)'); await click('[data-rd="fs"][data-d="1"]');
  check(T + 'RD10: A+ makes the text bigger', (await q('#rdText', 'parseFloat(e.style.fontSize)')) > fs0);
  await click('.rd-pn .rd-btn.p'); b = await body();
  check(T + 'RD11: Next chapter shows chapter 2', /Chapter 2: The call/.test(b) && /phone rang/.test(b));
  check(T + 'RD12: the last chapter has no next (button disabled)', await q('.rd-pn .rd-btn.p', 'e.disabled'));
  await click('.rd-pn .rd-btn:not(.p)'); b = await body();
  check(T + 'RD13: Previous goes back to chapter 1', /Chapter 1: The market/.test(b));
  const prog = await p.evaluate(() => { try { return Object.values(JSON.parse(localStorage.getItem(Object.keys(localStorage).filter(k => k.indexOf('bmn.reads.v1.progress') === 0)[0]))).map(x => x.no); } catch (e) { return null; } });
  check(T + 'RD14: your place is remembered on the phone', JSON.stringify(prog) === '[1]', JSON.stringify(prog));
  await sleep(900);
  const lib = await p.evaluate(async () => (await bmnSupabase.from('reads_library').select('book_id,last_no')).data);
  check(T + 'RD15: and saved to your library in the database', lib && lib.length === 1 && lib[0].last_no === 1, JSON.stringify(lib));
  await click('[data-rd="back"]'); b = await body();
  check(T + 'RD16: back returns to the book page which now says Continue reading', /Continue reading/.test(b), b.slice(0, 120));
  // like
  await click('[data-rd="like"]'); const lk = await p.evaluate(async () => (await bmnSupabase.from('reads_likes').select('book_id,user_id')).data);
  check(T + 'RD17: Like writes a real like row for me', lk && lk.length === 1 && lk[0].user_id === 'aaaaaaaa-0000-4000-8000-000000000001', JSON.stringify(lk));
  // offline save
  await click('[data-rd="save"]'); await sleep(900);
  const rec = await p.evaluate(() => new Promise(res => { const r = indexedDB.open('bmn-reads', 1); r.onsuccess = () => { const g = r.result.transaction('books').objectStore('books').getAll(); g.onsuccess = () => res(g.result.map(x => ({ t: x.title, n: x.chapters.length, nos: x.chapters.map(c => c.no) }))); }; r.onerror = () => res(null); }));
  check(T + 'RD18: Save for offline stores the book and only its 2 published chapters on the phone', rec && rec.length === 1 && rec[0].n === 2 && rec[0].nos.join() === '1,2', JSON.stringify(rec));
  check(T + 'RD19: the button now offers to remove the offline copy', /Saved offline/.test(await body()));
  // go offline
  await u.ctx.setOffline(true); await p.evaluate(() => window.dispatchEvent(new Event('offline'))); await sleep(400);
  await p.evaluate(() => { document.querySelector('[data-rd="close"]').click(); }); await sleep(300);
  await p.evaluate(() => BMNReads.open()); await sleep(1200); b = await body();
  check(T + 'RD20: offline, Reads opens on the Library with the saved book marked Offline', /Moonlight/.test(b) && /Offline/.test(b), b.slice(0, 200));
  await click('[data-rd="book"][data-id="' + id(1) + '"]'); b = await body();
  check(T + 'RD21: offline the book page still lists its chapters', /1\. The market/.test(b) && /2\. The call/.test(b), b.slice(0, 200));
  await click('[data-rd="read"][data-no="2"]'); b = await body();
  check(T + 'RD22: offline you can read chapter 2 from the phone copy', /Chapter 2: The call/.test(b) && /phone rang/.test(b), b.slice(0, 160));
  await u.ctx.setOffline(false); await sleep(300);
  check(T + 'RD23: no page errors in all of that', errs.length === 0, errs.join(' | '));
  // writing
  await p.evaluate(() => { document.querySelector('[data-rd="close"]').click(); }); await sleep(300);
  await p.evaluate(() => BMNReads.open({ tab: 'write' })); await sleep(1200);
  await click('[data-rd="new"]');
  await p.fill('#rdT', 'My First Book'); await p.fill('#rdA', 'A story I wrote.'); await p.fill('#rdTi', 'adventure custom-tag'); await p.press('#rdTi', 'Enter'); await sleep(200);
  await click('[data-tg="romance"]'); await click('#rdSave'); await sleep(900);
  const mine = await p.evaluate(async () => (await bmnSupabase.from('reads_books').select('id,author_id,title,tags,status').eq('title', 'My First Book')).data);
  check(T + 'RD24: New book is saved as a DRAFT under my name with the chosen and custom tags', mine && mine.length === 1 && mine[0].status === 'draft' && mine[0].author_id === 'aaaaaaaa-0000-4000-8000-000000000001' && ['adventure', 'custom-tag', 'romance'].every(t => mine[0].tags.includes(t)), JSON.stringify(mine));
  check(T + 'RD25: Publish is disabled until a chapter is published', await q('[data-rd="pubbook"]', 'e.disabled'));
  await click('[data-rd="addch"]'); await p.fill('#rdCt', 'Chapter one'); await p.fill('#rdCb', 'It began on a Monday.\n\nNothing happened.'); await click('[data-st="published"]'); await click('#rdCs'); await sleep(800);
  const chs = await p.evaluate(async id => (await bmnSupabase.from('reads_chapters').select('no,title,status,body').eq('book_id', id)).data, mine[0].id);
  check(T + 'RD26: the chapter is saved as chapter 1, published', chs && chs.length === 1 && chs[0].no === 1 && chs[0].status === 'published' && /Monday/.test(chs[0].body), JSON.stringify(chs));
  await click('[data-rd="addch"]'); await p.fill('#rdCt', 'Second'); await p.fill('#rdCb', 'More.'); await click('#rdCs'); await sleep(800);
  const chs2 = await p.evaluate(async id => (await bmnSupabase.from('reads_chapters').select('no,status').eq('book_id', id).order('no')).data, mine[0].id);
  check(T + 'RD27: the next chapter gets number 2 and stays a draft unless published', chs2.length === 2 && chs2[1].no === 2 && chs2[1].status === 'draft', JSON.stringify(chs2));
  check(T + 'RD28: Publish book is now enabled', (await q('[data-rd="pubbook"]', 'e.disabled')) === false);
  await click('[data-rd="pubbook"]');
  const pub = await p.evaluate(async id => (await bmnSupabase.from('reads_books').select('status,published_at').eq('id', id)).data, mine[0].id);
  check(T + 'RD29: Publish book sets it to published with a date', pub[0].status === 'published' && !!pub[0].published_at, JSON.stringify(pub));
  await click('[data-rd="back"]'); await click('[data-rd="tab"][data-t="browse"]'); b = await body();
  check(T + 'RD30: my book now shows in Browse', /My First Book/.test(b));
  await click('[data-rd="tab"][data-t="write"]'); await click('[data-rd="manage"]'); await click('[data-rd="editch"]'); 
  p.once('dialog', d => d.accept()); await click('#rdCd'); await sleep(500);
  const left = await p.evaluate(async id => (await bmnSupabase.from('reads_chapters').select('no').eq('book_id', id)).data.length, mine[0].id);
  check(T + 'RD31: a chapter can be deleted', left === 1, String(left));
  check(T + 'RD32: still no page errors', errs.length === 0, errs.join(' | '));
  await u.ctx.close(); summary(); process.exit(0);
})();
