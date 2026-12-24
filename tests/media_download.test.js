/* Tests for GET /api/media/download-link (public signed redirect) and GET /api/media/file (routes/media.js) with the AWS SDK, express and Supabase replaced by small stand-ins.
   Run: node tests/media_download.test.js     (no network, no real storage) */
'use strict';
const Module = require('module'), path = require('path'), { PassThrough } = require('stream');
let pass = 0, fail = 0;
const check = (n, ok, d) => { ok ? pass++ : fail++; console.log((ok ? 'PASS ' : 'FAIL ') + n + (ok ? '' : '  ' + (d || ''))); };

const routes = {}; const sent = []; const signed = [];
class Cmd { constructor(i) { this.input = i; } }
const fakeS3 = { send: async (c) => { sent.push(c.input); const b = new PassThrough(); setImmediate(() => b.end('VIDEO')); return { ContentType: 'video/mp4', ContentLength: 5, Body: b }; } };
const stubs = {
  express: { Router: () => ({ get: (p, ...h) => { routes['GET ' + p] = h[h.length - 1]; }, post: () => {} }) },
  '@aws-sdk/client-s3': { S3Client: function () { return fakeS3; }, PutObjectCommand: Cmd, GetObjectCommand: Cmd, HeadBucketCommand: Cmd },
  '@aws-sdk/s3-request-presigner': { getSignedUrl: async (_c, cmd, o) => { signed.push({ input: cmd.input, o }); return 'https://r2.example/signed?x=1'; } },
  '../supabase': { requireUser: (_q, _r, n) => n && n() }
};
const orig = Module._load;
Module._load = function (req, ...r) { return Object.prototype.hasOwnProperty.call(stubs, req) ? stubs[req] : orig.call(this, req, ...r); };
process.env.R2_ACCOUNT_ID = 'acc'; process.env.R2_ACCESS_KEY_ID = 'k'; process.env.R2_SECRET_ACCESS_KEY = 's'; process.env.R2_BUCKET_NAME = 'b'; process.env.R2_BUCKET = 'b';
require(path.join(__dirname, '..', 'routes', 'media.js'));
Module._load = orig;

const KEY = 'uploads/11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222.mp4';
function mkRes() { const h = {}; const r = new PassThrough(); r.statusCode = 200; r.headersSent = false; r.set = (k, v) => { h[k] = v; return r; }; r.status = c => { r.statusCode = c; return r; }; r.json = o => { r.body = o; r.end(); return r; }; r.redirect = (c, u) => { r.statusCode = c; r.loc = u; r.end(); return r; }; r.h = h; return r; }
const mkReq = (q, ip) => ({ query: q, ip: ip || '1.1.1.1', on() {} });

(async () => {
  check('both routes are registered', typeof routes['GET /download-link'] === 'function' && typeof routes['GET /file'] === 'function');
  let res = mkRes(); await routes['GET /download-link'](mkReq({ key: '../../etc/passwd' }), res);
  check('/download-link rejects a key that is not an uploads/<uuid>/<uuid>.mp4 object', res.statusCode === 400);
  res = mkRes(); await routes['GET /download-link'](mkReq({ key: KEY, name: 'My video!!<>.mp4' }), res);
  const s = signed[signed.length - 1];
  check('/download-link redirects (302) to a signed URL', res.statusCode === 302 && res.loc === 'https://r2.example/signed?x=1', res.statusCode + ' ' + res.loc);
  check('the signed URL asks the browser to save the file (attachment) with a clean name', s && /^attachment; filename="Myvideo\.mp4"$/.test(s.input.ResponseContentDisposition || ''), s && s.input.ResponseContentDisposition);
  check('the signed URL lives only 15 minutes and is not cached', s && s.o.expiresIn === 900 && /no-store/.test(res.h['Cache-Control']));
  res = mkRes(); const chunks = []; res.on('data', c => chunks.push(c));
  await routes['GET /file'](mkReq({ key: KEY, name: 'clip' }), res); await new Promise(r => setTimeout(r, 30));
  check('/file streams the object body', Buffer.concat(chunks).toString() === 'VIDEO', Buffer.concat(chunks).toString());
  check('/file sends the content type, length and an attachment name', res.h['Content-Type'] === 'video/mp4' && res.h['Content-Length'] === '5' && /attachment; filename="clip\.mp4"/.test(res.h['Content-Disposition']), JSON.stringify(res.h));
  res = mkRes(); await routes['GET /file'](mkReq({ key: 'uploads/x/y.mp4' }), res);
  check('/file rejects a bad key', res.statusCode === 400);
  let last = 0; for (let i = 0; i < 25; i++) { res = mkRes(); await routes['GET /download-link'](mkReq({ key: KEY }, '9.9.9.9'), res); last = res.statusCode; }
  check('more than 20 downloads a minute from one address get 429', last === 429, String(last));
  res = mkRes(); await routes['GET /download-link'](mkReq({ key: KEY }, '8.8.8.8'), res);
  check('another address is not affected', res.statusCode === 302);
  console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})().catch(e => { console.log('FAIL crashed ' + e.stack); process.exit(1); });
