/* Generates bmn-glass-modes.css from every stylesheet that is really loaded (index.html <style> blocks + linked css files).
 * For each rule that sets backdrop-filter it emits the SAME selector (same specificity) with the material taken from the chosen
 * Liquid Glass mode (Clear / Frosted / Tinted), so one stylesheet, loaded last, decides the glass and nothing fights it.
 *  - control family (buttons, pills, dock, nav, switches, chips...)  -> follows the mode
 *  - surface family (sheets, alerts, dialogs, menus, popups, toasts) -> always the frosted Apple material
 *  - fills: only rules whose own fill is neutral (white / black / grey) are re-filled; coloured fills (red +, blue send...) are untouched.
 * Run:  node glass/gen-glass-modes.js   (writes ../bmn-glass-modes.css)  */
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const html = read('index.html');
const sources = [];
html.replace(/<style[^>]*>([\s\S]*?)<\/style>/g, (_, c) => { sources.push(c); return ''; });
['bmn-front.css', 'bmn-refract.css', 'bmn-liquid.css', 'bmn-liquid-surfaces.css', 'bmn-studio.css', 'bmn-messaging.css', 'bmn-board.css', 'bmn-companion.css', 'bmn-refine.css'].forEach(f => { try { sources.push(read(f)); } catch (_) {} });

function strip(c) { return c.replace(/\/\*[\s\S]*?\*\//g, ''); }
/* tolerant block parser -> [{at:'@media ...'|null, sel, body}] (nested at-rules kept as wrappers) */
function parse(css, wrap, out) {
  let i = 0; css = strip(css);
  while (i < css.length) {
    const o = css.indexOf('{', i); if (o < 0) break;
    const head = css.slice(i, o).trim();
    let d = 1, j = o + 1; while (j < css.length && d) { const ch = css[j]; if (ch === '{') d++; else if (ch === '}') d--; j++; }
    const body = css.slice(o + 1, j - 1);
    if (head[0] === '@') {
      if (/^@(media|supports|layer|container)/.test(head)) parse(body, (wrap ? wrap + '\u0000' : '') + head, out);
    } else if (head) out.push({ wrap, sel: head, body });
    i = j;
  }
  return out;
}
const rules = []; sources.forEach(s => parse(s, '', rules));
const BF = /(^|;)\s*(-webkit-)?backdrop-filter\s*:/i;
const SURFACE = /(sheet|modal|popup|dialog|alert|toast|menu|popover|panel|drawer|banner|welcome|tooltip|snackbar|confirm|overlay-card|action-sheet|bmn-rg|lgtt-card)/i;
const SKIP = /(scrim|sleeping|backdrop|veil|dimmer|\.shade|#bmnEntry|#bmnPopup|\.bmn-popup|#bmsView|\.bms-|#bmnNb|\.bmnn-banner)/;   // own full material (entry, stories, pop ups, notification banner)
function neutral(v) {
  if (/var\(|url\(|currentcolor/i.test(v)) return false;
  const cols = v.match(/rgba?\([^)]*\)|hsla?\([^)]*\)|#[0-9a-f]{3,8}\b|\b(white|black|transparent)\b/gi) || [];
  if (!cols.length) return false;
  return cols.every(c => {
    if (/^(white|black|transparent)$/i.test(c)) return true;
    let r, g, b;
    if (c[0] === '#') { let h = c.slice(1); if (h.length < 6) h = h.split('').map(x => x + x).join(''); r = parseInt(h.slice(0, 2), 16); g = parseInt(h.slice(2, 4), 16); b = parseInt(h.slice(4, 6), 16); }
    else if (/^hsl/i.test(c)) { const m = c.match(/[\d.]+/g); return +m[1] < 22; }
    else { const m = c.match(/[\d.]+/g); r = +m[0]; g = +m[1]; b = +m[2]; }
    return Math.max(r, g, b) - Math.min(r, g, b) <= 36;
  });
}
const out = [], seen = new Set();
const PAGE = /(^|[\s>+~])(\.lgtt-over|\.lgtt-settings|#lgttSettings|\.lgtt|#lgtt|#lgttStage|#bmnRealInbox|#bmnMsg(\.bm-v2)?|#bmnMsg\.bm-v2|\.bmn-conversation-page|#appInboxScreen|#appProfileScreen|\.app-screen)(\.[\w-]+|\[[^\]]*\]|:not\([^)]*\))*$/;
/* Elements the Liquid Glass engine paints itself (its own tokens decide Clear/Frosted/Tinted, see glass-modes.tokens.css):
 *   .bmn-surface / .lg-* / .bmn-g*  = engine material, never touched here (that was the "double glass").
 *   dock + Following/For You switch + tab rows = legacy chrome the engine hides when it is on; the legacy look is only the fallback when the engine is off. */
const ENGINE = /(\.bmn-surface|\.lg-|\.bmn-g[a-z]{1,3}(\b|-)|\[data-bmn-(seg|sw|sl|material|tone)|data-bmn-rf)/;
const ENGINE_LEGACY = /(#lgttDock|\.lgtt-dock|\.app-dock|\[data-bmn-seg|#lgttTabs|\.lgtt-tabs|\.bmn-dock-lens|#lgttLens|#lgttMenu|\.bmn-feed-tabs|#bmnFeedTabs)/;
function notEngine(sel) {   /* append :not(...) to the last compound (before any pseudo-element) */
  const m = sel.match(/^(.*?)(::?(?:before|after|placeholder|first-letter|first-line|-webkit-[\w-]+)|::[\w-]+)?$/);
  return (m[1] || sel) + ':not(.bmn-surface):not([data-bmn-seg])' + (m[2] || '');
}
const CHAT = /\.bmn-ri-chat$|\.lgtt-chat$/;
function splitSel(s) { const r = []; let d = 0, cur = ''; for (const ch of s) { if (ch === '(' || ch === '[') d++; if (ch === ')' || ch === ']') d--; if (ch === ',' && !d) { r.push(cur.trim()); cur = ''; } else cur += ch; } if (cur.trim()) r.push(cur.trim()); return r; }
rules.forEach(r => {
  if (!BF.test(';' + r.body)) return;
  const decls = r.body.split(';').map(x => x.trim()).filter(Boolean);
  const bg = decls.find(x => /^background(-color)?\s*:/i.test(x));
  const fillOk = bg && neutral(bg.replace(/^background(-color)?\s*:/i, '')) && !/^background\s*:[^]*\burl\(/i.test(bg);
  const bgImp = bg && /!important/.test(bg);
  const groups = { p: [], n: [], s: [], c: [], i: [], e: [] };
  splitSel(r.sel).forEach(sel => {
    if (SKIP.test(sel) || /\*\s*$/.test(sel) || ENGINE.test(sel)) return;
    if (ENGINE_LEGACY.test(sel)) { groups.e.push('html:not(.bmn-glass-on) ' + sel); return; }
    if (/(^|[\s>+~])(input|textarea|select)(\.[\w-]+|\[[^\]]*\]|:[\w-]+(\([^)]*\))?)*$|(input|textarea)\[type/.test(sel)) groups.i.push(sel);
    else if (CHAT.test(sel)) groups.n.push(sel);
    else if (PAGE.test(sel)) groups.p.push(sel);
    else groups[SURFACE.test(sel) ? 's' : 'c'].push(sel);
  });
  const emit = (sels, lines) => { if (!sels.length) return; const text = sels.join(',') + '{' + lines.join(';') + '}'; const key = r.wrap + '\u0001' + text; if (seen.has(key)) return; seen.add(key); out.push({ wrap: r.wrap, text }); };
  const nobf = ['-webkit-backdrop-filter:none!important', 'backdrop-filter:none!important'];
  emit(groups.p, nobf.concat(['background:var(--bmn-page)!important']));
  emit(groups.n, nobf);
  emit(groups.i, nobf.concat(['background:transparent!important', 'box-shadow:none!important']));
  ['s', 'c', 'e'].forEach(f => {
    const fam = f === 'e' ? 'c' : f;
    const lines = ['-webkit-backdrop-filter:var(--bmn-' + fam + 'bf)!important', 'backdrop-filter:var(--bmn-' + fam + 'bf)!important'];
    if (fillOk) lines.push('background:var(--bmn-' + fam + 'fill)' + (bgImp ? '!important' : ''));
    const sels = f === 'e' ? groups.e : groups[f].map(notEngine);
    emit(sels, lines);
    if (fillOk && fam === 'c') {   /* rim: skip elements the engine already overlays with its own bevel (.bmn-ctl-ov) so two rims never stack */
      const rim = sel => { const m = sel.match(/^(.*?)(::?(?:before|after|placeholder)|::[\w-]+)?$/); return m[1] + ':not(.bmn-surface):not([data-bmn-seg]):not(.bmn-ctl-ov)' + (m[2] || ''); };
      emit(f === 'e' ? groups.e.map(x => x + ':not(.bmn-ctl-ov)') : groups[f].map(rim), ['box-shadow:var(--bmn-crim)' + (bgImp ? '!important' : '')]);
    }
  });
});
/* group consecutive rules that share the same wrappers */
let css = '', cur = null;
const open = w => (w ? w.split('\u0000').map(h => h + '{').join('') : ''), close = w => (w ? '}'.repeat(w.split('\u0000').length) : '');
out.forEach(o => { if (o.wrap !== cur) { if (cur !== null) css += close(cur) + '\n'; css += open(o.wrap); cur = o.wrap; } css += o.text + '\n'; });
if (cur !== null) css += close(cur) + '\n';
const header = fs.readFileSync(path.join(__dirname, 'glass-modes.tokens.css'), 'utf8');
fs.writeFileSync(path.join(root, 'bmn-glass-modes.css'), header + '\n/* ---- generated: node glass/gen-glass-modes.js (' + out.length + ' rules) ---- */\n' + css);
console.log('rules with backdrop-filter:', out.length, 'bytes:', (header + css).length);
