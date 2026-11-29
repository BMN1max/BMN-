// Applies the "reference material" change to the SHIPPED bundle (../bmn-glass/bmn-glass.js + .css).
//
// Source of truth for the CSS is the BMN-REF-MATERIAL block at the end of src/glass.css (a normal rebuild picks it up by itself).
// The lens parameters are not in src/: they are arguments of the vendored library's track component (Lu in the bundle), so on a
// rebuild this script is run with --library-only to re-apply them after esbuild. Same convention as patch-bundle.mjs: every anchor
// must match exactly once, otherwise the script stops and changes nothing.
//
//   node patch-reference-material.mjs                patch JS + append CSS (refuses to patch twice)
//   node patch-reference-material.mjs --library-only JS only (after `npm run build`, which already contains the CSS block)
//
// What the numbers are (measured from the owner's iOS 26 screen recording, see the CSS block header):
//   bezel 24 -> 16     thinner, crisper refracting rim on the dock lens
//   zoom 1.04 -> 1.22  the icons and labels inside the lens are magnified ~22% like the reference (segmented controls keep 1.1)
//   dispersion 1 -> 1.3 visible colour fringe at the rim
//   spread .3 -> .9    the lifted lens widens to ~1.6 tabs (a long capsule, as on the reference) instead of a near-circle
//   overhang 14 -> 8   and sticks out less above/below the bar
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const jsPath = path.join(here, '../bmn-glass/bmn-glass.js');
const cssPath = path.join(here, '../bmn-glass/bmn-glass.css');
const srcCss = fs.readFileSync(path.join(here, 'src/glass.css'), 'utf8');
const libraryOnly = process.argv.includes('--library-only');
let js = fs.readFileSync(jsPath, 'utf8');
let css = fs.readFileSync(cssPath, 'utf8');

const MARK = 'bmn-ref-material-v2';
if (js.includes(MARK)) { console.log('bundle already carries the reference-material lens parameters; nothing to do for JS.'); }
else {
  const swap = (label, from, to) => {
    const n = js.split(from).length - 1;
    if (n !== 1) throw new Error(`[${label}] anchor found ${n} times (expected exactly 1). Bundle differs from what this patch was written for.`);
    js = js.replace(from, () => to); console.log('patched:', label);
  };
  swap('lens bezel + dispersion', 'bezel:v?24:16,zoom:y,dispersion:1,', 'bezel:v?16:16,zoom:y,dispersion:1.3,');
  swap('lens zoom (tabbar)', 'y=v?1.04:1.1;', 'y=v?1.22:1.1;');
  swap('lens spread', 'spread:v?.3:.16', 'spread:v?.9:.16');
  swap('lens overhang', 'O=v?14:12;', 'O=v?8:12;');
  js = js.replace(/\n?$/, '\n') + `/*${MARK}*/\n`;
  fs.writeFileSync(jsPath, js);
}

if (!libraryOnly) {
  const a = srcCss.indexOf('/* BMN-REF-MATERIAL:BEGIN'), endTag = '/* BMN-REF-MATERIAL:END */', b = srcCss.indexOf(endTag);
  if (a < 0 || b < a) throw new Error('BMN-REF-MATERIAL block not found in src/glass.css');
  if (css.includes('BMN-REF-MATERIAL:BEGIN')) console.log('bundle CSS already contains the reference-material block; nothing to do for CSS.');
  else { fs.writeFileSync(cssPath, css.replace(/\n?$/, '\n') + srcCss.slice(a, b + endTag.length) + '\n'); console.log('appended: reference-material CSS block'); }
}
