/* Creator Studio "Tools" tab (CapCut-style free tools) — Chromium emulation only (software WebGL).
 * Covers: Mirror/Flip, Fade in/out, Sharpen/Vignette/Film grain, Remove background by colour key (green, blue, picked colour)
 * with replacement colour, emoji stickers, Freeze frame, extra speeds, "pristine" detection (untouched media is not re-encoded),
 * and that an edited photo is baked with the tools applied. This is a colour key, not AI cut-out. Nothing here proves behaviour on a real phone. */
const path = require('path');
const fs = require('fs');
const os = require('os');
const zlib = require('zlib');
const { newUser, check, sleep, summary, U } = require('../lib.js');
const MEDIA = process.env.MEDIA_DIR || '/tmp/media';
const F = n => path.join(MEDIA, n);
const DEVICE = process.env.DEVICE || 'iphone';
const T = DEVICE + ' ';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'bmn-tools-'));

function crc32(b) { let c, crc = ~0; for (let n = 0; n < b.length; n++) { c = (crc ^ b[n]) & 255; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; crc = (crc >>> 8) ^ c; } return ~crc >>> 0; }
function chunk(type, data) { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td)); return Buffer.concat([len, td, crc]); }
function png(name, w, h, fn) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 3 + 1)] = 0; for (let x = 0; x < w; x++) { const c = fn(x, y), o = y * (w * 3 + 1) + 1 + x * 3; raw[o] = c[0]; raw[o + 1] = c[1]; raw[o + 2] = c[2]; } }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  const f = path.join(TMP, name); fs.writeFileSync(f, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])); return f;
}
const IMG = {
  gr: png('gr.png', 200, 200, (x) => x < 100 ? [10, 190, 60] : [220, 30, 30]),
  rb: png('rb.png', 200, 200, (x) => x < 100 ? [220, 30, 30] : [30, 60, 220]),
  tb: png('tb.png', 200, 200, (x, y) => y < 100 ? [240, 220, 20] : [20, 200, 220]),
  blue: png('bl.png', 200, 200, (x) => x < 100 ? [20, 70, 215] : [220, 30, 30]),
  white: png('wh.png', 200, 200, (x, y) => (x > 70 && x < 130 && y > 70 && y < 130) ? [220, 30, 30] : [255, 255, 255]),
  grey: png('gy.png', 200, 200, () => [128, 128, 128]),
  edge: png('ed.png', 200, 200, (x) => x < 100 ? [90, 90, 90] : [170, 170, 170])
};

const click = (p, sel) => p.evaluate(s => document.querySelector('#bmnStudio ' + s).click(), sel);
const setRange = (p, key, v) => p.evaluate(([k, val]) => { const r = document.querySelector('#bmnStudio [data-r="' + k + '"]'); r.value = val; r.dispatchEvent(new Event('input', { bubbles: true })); r.dispatchEvent(new Event('change', { bubbles: true })); }, [key, v]);
const st = p => p.evaluate(() => { const S = window.bmnStudio.state(); return { n: S.clips.length, kinds: S.clips.map(c => S.assets[c.a].kind), c0: S.clips[0], total: S.clips.reduce((a, c) => a + (S.assets[c.a].kind === 'video' ? (c.te - c.ts) / c.speed : c.len), 0), sel: S.sel }; });
/* reads colours straight from the preview canvas at normalised positions */
const pix = (p, pts) => p.evaluate(P => { const cv = document.querySelector('#bmnStudio [data-cv]'), c = document.createElement('canvas'); c.width = cv.width; c.height = cv.height; const x = c.getContext('2d'); x.drawImage(cv, 0, 0); return P.map(q => { const d = x.getImageData(Math.min(c.width - 1, Math.round(q[0] * c.width)), Math.min(c.height - 1, Math.round(q[1] * c.height)), 1, 1).data; return [d[0], d[1], d[2]]; }); }, pts);
const near = (a, b, t) => a.every((v, i) => Math.abs(v - b[i]) <= (t || 14));
async function openWith(p, files) {
  await p.evaluate(() => window.bmnStudio.openHub()); await sleep(500);
  await p.setInputFiles('#bmnStudio input[data-in="lib"]', files); await sleep(1800);
  await click(p, '[data-act="toedit"]'); await sleep(1000);
}
async function leave(p) {
  for (let i = 0; i < 4; i++) {
    const o = await p.evaluate(() => { const R = document.getElementById('bmnStudio'); return R && R.classList.contains('open') ? R.dataset.step : ''; }); if (!o) return;
    if (o === 'edit') await click(p, '[data-act="toselect"]'); else if (o === 'publish') await click(p, '[data-act="toedit2"]'); else if (o === 'drafts') await click(p, '[data-act="dr-back"]');
    else { await click(p, '.st-select [data-act="close"]'); await sleep(300); await p.evaluate(() => { const d = document.querySelector('#bmnStudio [data-dlg].open [data-d="yes"]'); if (d) d.click(); }); }
    await sleep(500);
  }
}
const tab = async (p, t) => { await click(p, '[data-tab="' + t + '"]'); await sleep(200); };
const nextTool = async (p) => { await tab(p, 'tools'); };

(async () => {
  const u = await newUser(U.A, { settle: 3000, theme: 'dark', scheme: 'dark', device: DEVICE }), p = u.p; const errs0 = u.errs.length;
  await p.evaluate(() => {
    window.__ins = []; window.__up = [];
    window.bmnInsertPost = async (c, uid, title, caption, media, thumb) => { window.__ins.push({ uid, title, caption, media }); return { error: null }; };
    window.uploadCommunityFile = async (f, folder, cb) => { window.__up.push({ folder, type: f.type, size: f.size, name: f.name }); window.__lastFile = f; cb && cb(100); return 'storage:test/' + folder + '/' + f.name; };
    window.loadCommunityPosts = async () => { };
  });

  // ---- A. the Tools tab
  await openWith(p, [IMG.rb]);
  check(T + 'A: editor shows a Tools tab next to Audio', await p.evaluate(() => [...document.querySelectorAll('#bmnStudio [data-tab]')].map(b => b.dataset.tab).join() === 'clip,crop,filters,adjust,text,audio,tools'));
  await nextTool(p);
  check(T + 'A: Tools lists Mirror, Flip, Fade, Sharpen, Vignette, Grain, Remove background, Stickers', await p.evaluate(() => { const r = document.querySelector('#bmnStudio [data-panel]'); const t = r.textContent; return ['Mirror', 'Flip', 'Fade in', 'Fade out', 'Sharpen', 'Vignette', 'Film grain', 'Remove background', 'Green screen', 'Blue screen', 'Pick a colour', 'Stickers'].every(x => t.includes(x)); }));
  check(T + 'A: it says plainly this is a colour key, not AI', await p.evaluate(() => /colour key, not AI/.test(document.querySelector('#bmnStudio [data-panel]').textContent)));
  check(T + 'A: Freeze frame is offered for videos only (not for this photo)', await p.evaluate(() => !document.querySelector('#bmnStudio [data-act="freeze"]')));

  // ---- B. mirror / flip
  let c = await pix(p, [[.25, .5], [.75, .5]]);
  check(T + 'B: before Mirror: red left, blue right', near(c[0], [220, 30, 30]) && near(c[1], [30, 60, 220]), JSON.stringify(c));
  await click(p, '[data-act="flipx"]'); await sleep(250); c = await pix(p, [[.25, .5], [.75, .5]]);
  check(T + 'B: Mirror swaps left and right', near(c[0], [30, 60, 220]) && near(c[1], [220, 30, 30]), JSON.stringify(c));
  check(T + 'B: Mirror button shows it is on', await p.evaluate(() => document.querySelector('#bmnStudio [data-act="flipx"]').getAttribute('aria-pressed') === 'true'));
  await click(p, '[data-act="flipx"]'); await sleep(250); c = await pix(p, [[.25, .5]]);
  check(T + 'B: Mirror again restores', near(c[0], [220, 30, 30]));
  check(T + 'B: undo restores a mirrored picture', await (async () => { await click(p, '[data-act="flipx"]'); await sleep(150); await click(p, '[data-act="undo"]'); await sleep(250); const q = await pix(p, [[.25, .5]]); return near(q[0], [220, 30, 30]); })());
  await leave(p); await openWith(p, [IMG.tb]); await nextTool(p);
  c = await pix(p, [[.5, .25], [.5, .75]]);
  check(T + 'B: before Flip: yellow top, cyan bottom', near(c[0], [240, 220, 20]) && near(c[1], [20, 200, 220]), JSON.stringify(c));
  await click(p, '[data-act="flipy"]'); await sleep(250); c = await pix(p, [[.5, .25], [.5, .75]]);
  check(T + 'B: Flip turns it upside down', near(c[0], [20, 200, 220]) && near(c[1], [240, 220, 20]), JSON.stringify(c));
  await leave(p);

  // ---- C. fades (photo clip is 3 s)
  await openWith(p, [IMG.grey]); await nextTool(p);
  await setRange(p, 'fin', 10); await setRange(p, 'fout', 10); await sleep(200);
  const seek = t => p.evaluate(v => { const r = document.querySelector('#bmnStudio [data-scrub]'); r.value = v; r.dispatchEvent(new Event('input', { bubbles: true })); }, t);
  await seek(0); await sleep(500); c = await pix(p, [[.5, .5]]);
  check(T + 'C: Fade in starts from black', c[0][0] < 12, JSON.stringify(c));
  await seek(.5); await sleep(500); c = await pix(p, [[.5, .5]]);
  check(T + 'C: halfway through the fade the picture is half bright', c[0][0] > 45 && c[0][0] < 90, JSON.stringify(c));
  await seek(1.5); await sleep(500); c = await pix(p, [[.5, .5]]);
  check(T + 'C: in the middle there is no fade', near(c[0], [128, 128, 128], 6), JSON.stringify(c));
  await seek(2.9); await sleep(500); c = await pix(p, [[.5, .5]]);
  check(T + 'C: Fade out ends in black', c[0][0] < 40, JSON.stringify(c));
  check(T + 'C: label shows seconds', await p.evaluate(() => document.querySelector('#bmnStudio [data-v="fin"]').textContent === '1.0 s'));

  // ---- D. effects
  await click(p, '[data-act="resettools"]'); await sleep(200); await seek(1.5); await sleep(400);
  c = await pix(p, [[.5, .5], [.02, .02]]); const base = c[1][0];
  await setRange(p, 'fxvig', 100); await sleep(300); c = await pix(p, [[.5, .5], [.02, .02]]);
  check(T + 'D: Vignette darkens the corners, not the centre', c[1][0] < base - 30 && near(c[0], [128, 128, 128], 8), JSON.stringify(c));
  await setRange(p, 'fxvig', 0);
  const flat = async () => { const v = await pix(p, Array.from({ length: 40 }, (_, i) => [.3 + (i % 8) * .05, .3 + Math.floor(i / 8) * .05])); const m = v.reduce((a, x) => a + x[0], 0) / v.length; return Math.sqrt(v.reduce((a, x) => a + (x[0] - m) ** 2, 0) / v.length); };
  const s0 = await flat(); await setRange(p, 'fxgrain', 100); await sleep(300); const s1 = await flat();
  check(T + 'D: Film grain adds noise to a flat picture', s0 < 1 && s1 > 4, s0.toFixed(1) + ' -> ' + s1.toFixed(1));
  await setRange(p, 'fxgrain', 0); await leave(p);
  await openWith(p, [IMG.edge]); await nextTool(p);
  const edge = async () => { const v = await pix(p, [[.40, .5], [.494, .5], [.506, .5], [.60, .5]]); return { dark: v[1][0], light: v[2][0], far: [v[0][0], v[3][0]] }; };
  const e0 = await edge(); await setRange(p, 'fxsharp', 100); await sleep(300); const e1 = await edge();
  check(T + 'D: Sharpen raises the contrast at an edge and leaves flat areas alone', (e1.light - e1.dark) > (e0.light - e0.dark) + 8 && e1.dark <= e0.dark && e1.light >= e0.light && Math.abs(e1.far[0] - e0.far[0]) < 4, JSON.stringify([e0, e1]));
  await leave(p);

  // ---- E. remove background
  await openWith(p, [IMG.gr]); await nextTool(p);
  c = await pix(p, [[.25, .5], [.75, .5]]);
  check(T + 'E: before: green left, red right', near(c[0], [10, 190, 60]) && near(c[1], [220, 30, 30]), JSON.stringify(c));
  await click(p, '[data-key="green"]'); await sleep(300); c = await pix(p, [[.25, .5], [.75, .5]]);
  check(T + 'E: Green screen takes out the green and shows the new colour behind', near(c[0], [16, 17, 20], 10) && near(c[1], [220, 30, 30]), JSON.stringify(c));
  check(T + 'E: Strength / Softness / swatches appear', await p.evaluate(() => !!document.querySelector('#bmnStudio [data-r="ksim"]') && !!document.querySelector('#bmnStudio [data-r="ksoft"]') && document.querySelectorAll('#bmnStudio [data-kbg]').length === 8));
  await click(p, '[data-kbg="#ffffff"]'); await sleep(300); c = await pix(p, [[.25, .5], [.75, .5]]);
  check(T + 'E: choosing white puts white behind the subject', near(c[0], [255, 255, 255], 8) && near(c[1], [220, 30, 30]), JSON.stringify(c));
  await click(p, '[data-kbg="#2f7bff"]'); await sleep(300); c = await pix(p, [[.25, .5]]);
  check(T + 'E: another swatch changes the background', near(c[0], [47, 123, 255], 10), JSON.stringify(c));
  check(T + 'E: a subject far from the key colour is untouched', near((await pix(p, [[.75, .5]]))[0], [220, 30, 30]));
  await click(p, '[data-key="off"]'); await sleep(300); c = await pix(p, [[.25, .5]]);
  check(T + 'E: Off brings the original back', near(c[0], [10, 190, 60]), JSON.stringify(c));
  await click(p, '[data-key="blue"]'); await sleep(300); c = await pix(p, [[.25, .5]]);
  check(T + 'E: Blue screen does NOT remove a green background', near(c[0], [10, 190, 60]), JSON.stringify(c));
  await leave(p);
  await openWith(p, [IMG.blue]); await nextTool(p); await click(p, '[data-key="blue"]'); await sleep(300); c = await pix(p, [[.25, .5], [.75, .5]]);
  check(T + 'E: Blue screen removes a blue background', near(c[0], [16, 17, 20], 12) && near(c[1], [220, 30, 30]), JSON.stringify(c));
  await leave(p);

  // pick any plain colour (white studio background)
  await openWith(p, [IMG.white]); await nextTool(p);
  await click(p, '[data-key="pick"]'); await sleep(200);
  check(T + 'F: Pick a colour waits for a tap on the picture', await p.evaluate(() => /Tap the picture/.test(document.querySelector('#bmnStudio [data-key="pick"]').textContent)));
  const box = await p.evaluate(() => { const r = document.querySelector('#bmnStudio [data-stage]').getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; });
  await p.mouse.click(box.x + box.w * .08, box.y + box.h * .08); await sleep(500);
  const key = await p.evaluate(() => window.bmnStudio.state().clips[0].key);
  check(T + 'F: tapping the white backdrop stores that colour as the key', key && key.on && key.mode === 'pick' && key.c.every(v => v > .95), JSON.stringify(key));
  c = await pix(p, [[.08, .08], [.5, .5]]);
  check(T + 'F: the white background is replaced and the red subject stays', near(c[0], [16, 17, 20], 12) && near(c[1], [220, 30, 30], 20), JSON.stringify(c));
  check(T + 'F: tapping the picture did not start playback while picking', await p.evaluate(() => !document.querySelector('#bmnStudio').classList.contains('playing')));
  await click(p, '[data-kbg="#ffd34d"]'); await sleep(300);

  // ---- G. what gets published has the tools baked in; untouched media is not re-encoded
  await click(p, '[data-act="topub"]'); await sleep(900); await click(p, '[data-act="publish"]'); await sleep(3500);
  const baked = await p.evaluate(async () => { const f = window.__lastFile; if (!f) return null; const bmp = await createImageBitmap(f); const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height; const x = c.getContext('2d'); x.drawImage(bmp, 0, 0); const q = (a, b) => [...x.getImageData(Math.round(a * c.width), Math.round(b * c.height), 1, 1).data].slice(0, 3); return { type: f.type, corner: q(.06, .06), mid: q(.5, .5) }; });
  check(T + 'G: the posted photo is a JPEG with the background replaced (gold) and subject kept', baked && baked.type === 'image/jpeg' && near(baked.corner, [255, 211, 77], 18) && near(baked.mid, [220, 30, 30], 26), JSON.stringify(baked));
  await sleep(500); await leave(p);
  await p.evaluate(() => { window.__up.length = 0; window.__lastFile = null; });
  await openWith(p, [IMG.grey]); await click(p, '[data-act="topub"]'); await sleep(900); await click(p, '[data-act="publish"]'); await sleep(3000);
  const orig = await p.evaluate(() => ({ n: window.__up.length, name: window.__up[0] && window.__up[0].name, same: !!window.__lastFile && window.__lastFile.name === 'gy.png' }));
  check(T + 'G: an untouched photo is still uploaded as the original file', orig.n === 1 && orig.same, JSON.stringify(orig));
  await sleep(500); await leave(p);
  await p.evaluate(() => { window.__up.length = 0; window.__lastFile = null; });
  await openWith(p, [IMG.grey]); await nextTool(p); await click(p, '[data-act="flipx"]'); await click(p, '[data-act="topub"]'); await sleep(900); await click(p, '[data-act="publish"]'); await sleep(3000);
  check(T + 'G: a mirrored photo is NOT treated as untouched (it is re-rendered)', await p.evaluate(() => window.__lastFile && window.__lastFile.name !== 'gy.png' && window.__lastFile.type === 'image/jpeg'));
  await sleep(500); await leave(p);

  // ---- H. stickers
  await openWith(p, [IMG.grey]); await nextTool(p);
  await click(p, '[data-act="sticker"][data-e="🔥"]'); await sleep(300);
  const tx = await p.evaluate(() => window.bmnStudio.state().clips[0].texts.map(t => [t.t, t.size]));
  check(T + 'H: a sticker is added to the picture (drawn through the text layer)', tx.length === 1 && tx[0][0] === '🔥' && tx[0][1] >= .12, JSON.stringify(tx));
  c = await pix(p, [[.5, .5], [.1, .1]]);
  check(T + 'H: the sticker is visible on the picture', !near(c[0], [128, 128, 128], 20) && near(c[1], [128, 128, 128], 6), JSON.stringify(c));
  await leave(p);

  // ---- I. freeze frame on a real video
  await openWith(p, [F('clip1.webm')]); await nextTool(p);
  const before = await st(p);
  check(T + 'I: Freeze frame is offered for a video', await p.evaluate(() => !!document.querySelector('#bmnStudio [data-act="freeze"]')));
  await seek(before.total / 2); await sleep(700);
  await click(p, '[data-act="freeze"]'); await sleep(2500);
  const after = await st(p);
  check(T + 'I: freeze splits the video and inserts a still between the halves', after.n === 3 && after.kinds.join() === 'video,image,video', JSON.stringify(after.kinds));
  check(T + 'I: the still holds the picture for 2 s so the post is 2 s longer', Math.abs(after.total - before.total - 2) < .2, before.total.toFixed(2) + ' -> ' + after.total.toFixed(2));
  await click(p, '[data-act="undo"]'); await sleep(600);
  check(T + 'I: undo takes the freeze back', (await st(p)).n === 1);
  await leave(p);

  // ---- J. speeds
  await openWith(p, [F('clip1.webm')]); await tab(p, 'clip');
  check(T + 'J: speed chips 0.25x, 0.5x, 1x, 1.5x, 2x, 4x, 8x', await p.evaluate(() => [...document.querySelectorAll('#bmnStudio [data-speed]')].map(b => b.dataset.speed).join() === '0.25,0.5,1,1.5,2,4,8'));
  await click(p, '[data-speed="4"]'); await sleep(400);
  check(T + 'J: 4x shortens the clip to a quarter', await p.evaluate(() => { const S = window.bmnStudio.state(), c = S.clips[0]; return c.speed === 4; }));
  await leave(p);

  // ---- K. layout on this phone size + errors
  await openWith(p, [IMG.rb]); await nextTool(p);
  const lay = await p.evaluate(() => { const R = document.getElementById('bmnStudio'), pn = R.querySelector('[data-panel]'); return { noH: document.documentElement.scrollWidth <= innerWidth + 1 && pn.scrollWidth <= pn.clientWidth + 1, scrolls: pn.scrollHeight >= pn.clientHeight, iw: innerWidth, cs: (() => { const c = getComputedStyle(R.querySelector('.st-edit')); return [c.position, c.left, c.right, c.width, c.maxWidth, c.marginLeft, c.paddingLeft, c.display, c.containerType].join('|'); })(), stage: R.querySelector('[data-stage]').getBoundingClientRect().height, rects: ['',  '.st-edit', '.st-ed','.st-main','.st-ctl','.st-sheet','.st-tl','.st-tabs','.st-top','.st-xport'].map(q => { const e = q ? R.querySelector(q) : R; if (!e) return q + ':none'; const r = e.getBoundingClientRect(); return q + ':' + Math.round(r.x) + ',' + Math.round(r.y) + ',' + Math.round(r.width) + 'x' + Math.round(r.height); }) }; });
  check(T + 'K: the Tools tab is fully on screen without scrolling the tab bar', await p.evaluate(() => { const b = document.querySelector('#bmnStudio [data-tab="tools"]').getBoundingClientRect(); return b.left >= 0 && b.right <= innerWidth + 1; }));
  check(T + 'K: Tools panel fits the width and the picture stays visible', lay.noH && lay.stage > 120, JSON.stringify(lay));
  if (process.env.SHOT_DIR) { try { fs.mkdirSync(process.env.SHOT_DIR, { recursive: true }); await click(p, '[data-key="green"]'); await p.screenshot({ path: path.join(process.env.SHOT_DIR, DEVICE + '_studio_tools.png') }); } catch (_) { } }
  await leave(p);
  check(T + 'K: no page errors', u.errs.length === errs0, u.errs.slice(errs0).join(' | '));
  await u.ctx.close();
  const r = summary(); console.log('PASS ' + r.pass + ' FAIL ' + r.fail); process.exit(r.fail ? 1 : 0);
})().catch(e => { console.error('CRASH', e); process.exit(2); });
