/* Test-only stand-in for the Render API + R2 media path (never deployed; tests/ is not part of the site).
   Three "buckets" with different CORS behaviour, plus an /api/play redirector that behaves like BMN's /api/media/play (302 to a signed R2 URL):
     /none/clipN.mp4    no CORS headers at all (what a bucket with only a PUT rule, or no rule, does for a GET)
     /star/clipN.mp4    Access-Control-Allow-Origin: *
     /origin/clipN.mp4  Access-Control-Allow-Origin only when the request's Origin equals ALLOWED (exact-origin rule)
     /api/play/<bucket>/<n>   302 -> <media origin>/<bucket>/clipN.mp4   (and sends ACAO for ALLOWED like server.js's cors())
   Every media request records the Origin header it received in seen[] so tests can prove what the browser sends after a redirect.
   Range requests are supported (Safari and Chrome both need them for video). */
const http = require('http'), fs = require('fs'), path = require('path');
function start({ clipsDir, allowed, mediaPort, apiPort }) {
  const seen = [];
  const file = n => path.join(clipsDir, 'clip' + n + '.mp4');
  function serveClip(req, res, bucket, n) {
    const f = file(n); if (!fs.existsSync(f)) { res.writeHead(404); return res.end(); }
    const origin = req.headers.origin;
    seen.push({ bucket, origin: origin === undefined ? '(none)' : origin, range: req.headers.range || '' });
    const h = { 'Content-Type': 'video/mp4', 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store' };
    if (bucket === 'star') { h['Access-Control-Allow-Origin'] = '*'; h['Access-Control-Expose-Headers'] = 'Content-Length,Content-Range,Accept-Ranges'; }
    if (bucket === 'origin' && origin === allowed) { h['Access-Control-Allow-Origin'] = allowed; h['Vary'] = 'Origin'; }
    if (req.method === 'OPTIONS') { if (bucket !== 'none') { h['Access-Control-Allow-Headers'] = 'range'; h['Access-Control-Allow-Methods'] = 'GET,HEAD'; } res.writeHead(204, h); return res.end(); }
    const size = fs.statSync(f).size, m = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
    if (m) { const s = m[1] ? +m[1] : 0, e = m[2] ? Math.min(+m[2], size - 1) : size - 1; h['Content-Range'] = `bytes ${s}-${e}/${size}`; h['Content-Length'] = e - s + 1; res.writeHead(206, h); if (req.method === 'HEAD') return res.end(); return fs.createReadStream(f, { start: s, end: e }).pipe(res); }
    h['Content-Length'] = size; res.writeHead(200, h); if (req.method === 'HEAD') return res.end(); fs.createReadStream(f).pipe(res);
  }
  const media = http.createServer((req, res) => { const m = /^\/(none|star|origin)\/clip(\d)\.mp4/.exec(req.url); if (!m) { res.writeHead(404); return res.end(); } serveClip(req, res, m[1], m[2]); });
  const api = http.createServer((req, res) => {
    const m = /^\/api\/play\/(none|star|origin)\/(\d)/.exec(req.url); if (!m) { res.writeHead(404); return res.end(); }
    const h = { Location: `http://127.0.0.1:${mediaPort}/${m[1]}/clip${m[2]}.mp4`, 'Cache-Control': 'no-store' };
    if (req.headers.origin === allowed) { h['Access-Control-Allow-Origin'] = allowed; h['Vary'] = 'Origin'; }
    res.writeHead(302, h); res.end();
  });
  return new Promise(ok => media.listen(mediaPort, '127.0.0.1', () => api.listen(apiPort, '127.0.0.1', () => ok({ seen, close: () => { media.close(); api.close(); } }))));
}
module.exports = { start };
