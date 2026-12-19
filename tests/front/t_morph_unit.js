/* BMNMorph (bmn-perf.js): keyed DOM reconciliation used by the inbox, thread and profile so that images/avatars are NOT recreated on refresh.
 * Unit test in Chromium (no backend). TEST ONLY. */
const path = require('path');
const { chromium } = require('playwright');
const { check, summary } = require('../lib.js');
(async () => {
  const b = await chromium.launch(); const pg = await b.newPage();
  await pg.setContent('<div id="c"></div>');
  await pg.addScriptTag({ path: path.join(__dirname, '..', '..', 'bmn-perf.js') });
  const G = 'data:image/gif;base64,R0lGODlhAQABAAAAACw=';
  const r = await pg.evaluate(G => {
    const out = {}; const c = document.getElementById('c');
    const row = (k, name, src, extra) => '<div class="bm-sw" data-key="' + k + '"><button class="bm-row" data-peer="' + k + '"><span class="bm-av" data-uid="' + k + '" style="--h:3">' + (src ? '<img src="' + src + '" alt="">' : 'X') + '</span><strong>' + name + '</strong>' + (extra || '') + '</button></div>';
    const A = '<div class="bm-sec">Pinned</div>' + row('a', 'Ann', G) + row('b', 'Bob', '') + row('c', 'Cy', G);
    BMNMorph.set(c, A);
    const imgA = c.querySelector('[data-key=a] img'), imgC = c.querySelector('[data-key=c] img'), rowB = c.querySelector('[data-key=b]');
    rowB.style.transform = 'translateX(-40px)';
    BMNMorph.set(c, A);
    out.sameImgAfterIdentical = c.querySelector('[data-key=a] img') === imgA;
    const B = '<div class="bm-sec">Pinned</div>' + row('n', 'New', '') + row('c', 'Cy', G, '<b>2</b>') + row('a', 'Ann2', G) + row('b', 'Bob', '');
    BMNMorph.set(c, B);
    out.imgsKept = c.querySelector('[data-key=a] img') === imgA && c.querySelector('[data-key=c] img') === imgC;
    out.rowBKept = c.querySelector('[data-key=b]') === rowB;
    out.swipeKept = rowB.style.transform === 'translateX(-40px)';
    out.order = Array.from(c.children).map(e => e.dataset.key || e.textContent).join(',');
    out.text = c.querySelector('[data-key=a] strong').textContent;
    out.badge = !!c.querySelector('[data-key=c] b');
    imgA.setAttribute('src', 'data:image/gif;base64,R0lGODlhAgACAAAAACw=');
    BMNMorph.set(c, B.replace(/(data-key="a"[^>]*>.*?<img) src="[^"]*"/, '$1 data-gp="p"'));
    out.hydratedKept = imgA.getAttribute('src').includes('R0lGODlhAgAC');
    BMNMorph.set(c, row('c', 'Cy', G));
    out.count = c.children.length; out.cKept = c.querySelector('[data-key=c] img') === imgC;
    const d = document.createElement('div'); d.innerHTML = row('c', 'Cy', G);
    out.equalsFresh = d.innerHTML === c.innerHTML;
    return out;
  }, G);
  check('identical re-render keeps the same <img> elements', r.sameImgAfterIdentical, JSON.stringify(r));
  check('changed list keeps avatars of rows that stayed (no reload)', r.imgsKept);
  check('a row keeps its swipe transform while the list refreshes', r.rowBKept && r.swipeKept);
  check('rows reorder and a new row appears on top', r.order === 'Pinned,n,c,a,b', r.order);
  check('text and badge update', r.text === 'Ann2' && r.badge);
  check('a hydrated image src is not wiped when the new markup has none', r.hydratedKept);
  check('removing rows leaves the survivor element intact and equal to a fresh render', r.count === 1 && r.cKept && r.equalsFresh);
  await b.close();
  const s = summary(); console.log('RESULT', JSON.stringify(s)); process.exit(s.fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
