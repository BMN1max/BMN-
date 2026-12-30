#!/usr/bin/env node
'use strict';
/* BMN staging smoke test for Backblaze B2 (and R2 side by side). It uploads ONE tiny disposable file and checks the whole path:
 *   health -> /check -> presign -> direct PUT -> playback redirect (with a Range request) -> download-link -> download-url -> file stream.
 * It is meant ONLY for the staging API (bmn-b2-staging). It refuses to run against the production API addresses.
 * It prints what happened, never prints tokens, keys or signed URLs.
 *
 * Usage (Node 18+):
 *   STAGING_URL=https://bmn-b2-staging.onrender.com TEST_ACCESS_TOKEN=<access token of a TEST account> node scripts/b2-staging-smoke.js
 * Optional:
 *   PROVIDER=b2|r2          which API to test (default b2). r2 checks the existing /api/media routes for compatibility.
 *   CLEANUP=1               after the test delete the ONE object this run created. Needs B2_KEY_ID, B2_APPLICATION_KEY, B2_BUCKET_NAME,
 *                           B2_S3_ENDPOINT, B2_REGION in YOUR shell (staging values) and @aws-sdk/client-s3 installed (npm install in the repo).
 *                           Without CLEANUP the key is printed so you can delete the file by hand in the Backblaze console.
 * The test file is 64 KiB of zero bytes labelled video/mp4. It is not a playable video: this checks storage, signing, redirects, CORS-free
 * server paths and byte ranges, not video decoding. Browser upload CORS and real playback must still be tried once on a phone. */
const URLBASE = String(process.env.STAGING_URL || '').replace(/\/+$/, '');
const TOKEN = process.env.TEST_ACCESS_TOKEN || '';
const PROVIDER = (process.env.PROVIDER || 'b2').toLowerCase();
const results = [];
const rec = (name, ok, detail) => { results.push({ name, ok }); console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail ? '  [' + detail + ']' : '')); return ok; };

const LOCAL = process.env.SMOKE_SELFTEST === '1' && /^http:\/\/127\.0\.0\.1:\d+$/.test(URLBASE);   // only for testing this script itself against a local stand-in
if (!LOCAL && !/^https:\/\//.test(URLBASE) || /(^|\/\/)(bmn-r2-api-2026|bmn-community-api)\.onrender\.com|bmn\.us\.mw|vercel\.app/i.test(URLBASE)) { console.error('STAGING_URL must be the https address of the staging API (never a production address).'); process.exit(2); }
if (!TOKEN) { console.error('TEST_ACCESS_TOKEN is not set (use a TEST account, not yours).'); process.exit(2); }
if (!['b2', 'r2'].includes(PROVIDER)) { console.error('PROVIDER must be b2 or r2.'); process.exit(2); }
const base = URLBASE + (PROVIDER === 'b2' ? '/api/media-b2' : '/api/media');
const auth = { Authorization: 'Bearer ' + TOKEN };
const host = u => { try { return new URL(u).host; } catch (_) { return '?'; } };

(async () => {
  let key = '';
  try {
    let r = await fetch(URLBASE + '/health'); rec('API is up (/health)', r.ok, 'status ' + r.status);
    if (!r.ok) throw new Error('API not reachable: check the Render deploy logs (a crash on start usually means missing SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY).');
    r = await fetch(base + (PROVIDER === 'b2' ? '/check' : '/r2-check'), { headers: auth }); let j = await r.json().catch(() => ({}));
    rec('Storage check (bucket reachable with the configured keys)', r.ok && j.ok !== false, 'status ' + r.status + (j.error ? ' ' + String(j.error).slice(0, 120) : ''));
    if (!r.ok) throw new Error('Bucket check failed. Nothing else can work until this passes.');

    const body = Buffer.alloc(65536);
    r = await fetch(base + '/presign-video', { method: 'POST', headers: Object.assign({ 'content-type': 'application/json' }, auth), body: JSON.stringify({ filename: 'bmn-staging-smoke.mp4', content_type: 'video/mp4', size_bytes: body.length }) });
    j = await r.json().catch(() => ({})); key = j.object_key || '';
    rec('Upload ticket issued', r.ok && !!j.upload_url && /^uploads\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.mp4$/i.test(key), 'status ' + r.status + (j.storage ? ' storage=' + j.storage : '') + ' signed host=' + host(j.upload_url));
    if (!r.ok) throw new Error('No ticket: ' + (j.error || r.status));
    if (!LOCAL) rec('Ticket points at the expected provider', PROVIDER === 'b2' ? /backblazeb2\.com/i.test(host(j.upload_url)) : /r2\.cloudflarestorage\.com/i.test(host(j.upload_url)), 'host ' + host(j.upload_url));
    const put = await fetch(j.upload_url, { method: 'PUT', headers: j.required_headers || { 'Content-Type': 'video/mp4' }, body });
    rec('Direct upload (PUT) accepted by the storage provider', put.ok, 'status ' + put.status);
    if (!put.ok) throw new Error('PUT failed (status ' + put.status + '). A 403 usually means wrong keys or a signed-header mismatch.');

    const pr = await fetch(j.media_url, { redirect: 'manual' });
    rec('Playback URL answers with a redirect to a signed link', pr.status === 302 && !!pr.headers.get('location'), 'status ' + pr.status + ' -> host ' + host(pr.headers.get('location') || ''));
    const rg = await fetch(pr.headers.get('location'), { headers: { Range: 'bytes=0-1023' } });
    const rb = Buffer.from(await rg.arrayBuffer());
    rec('Byte range works (needed for seeking in videos)', rg.status === 206 && rb.length === 1024, 'status ' + rg.status + ' bytes ' + rb.length);
    rec('Provider sends the range headers', /bytes/i.test(rg.headers.get('accept-ranges') || '') || !!rg.headers.get('content-range'), 'accept-ranges=' + rg.headers.get('accept-ranges'));
    const full = await fetch(pr.headers.get('location')); const fb = Buffer.from(await full.arrayBuffer());
    rec('Whole file downloads with the same size we uploaded', full.ok && fb.length === body.length, 'bytes ' + fb.length);

    const dl = await fetch(base + '/download-link?key=' + encodeURIComponent(key) + '&name=smoke.mp4', { redirect: 'manual' });
    rec('Public download-link redirects with an attachment name', dl.status === 302, 'status ' + dl.status);
    if (dl.status === 302) { const d2 = await fetch(dl.headers.get('location')); rec('...and the signed link downloads', d2.ok, 'status ' + d2.status + ' disposition=' + String(d2.headers.get('content-disposition') || '').slice(0, 40)); await d2.arrayBuffer(); }
    const du = await fetch(base + '/download-url?key=' + encodeURIComponent(key) + '&name=smoke.mp4', { headers: auth }); const duj = await du.json().catch(() => ({}));
    rec('Owner download-url returns a signed link', du.ok && !!duj.url, 'status ' + du.status);
    const ff = await fetch(base + (PROVIDER === 'b2' ? '/file' : '/download') + '?key=' + encodeURIComponent(key) + '&name=smoke.mp4', { headers: auth }); const fb2 = Buffer.from(await ff.arrayBuffer());
    rec('Server file stream returns the full file', ff.ok && fb2.length === body.length, 'status ' + ff.status + ' bytes ' + fb2.length);
    const bad = await fetch(base + '/play?key=' + encodeURIComponent('uploads/not-a-key.mp4'), { redirect: 'manual' });
    rec('A made-up key is refused', bad.status === 400, 'status ' + bad.status);
  } catch (e) { rec('Run stopped early', false, String(e && e.message || e).slice(0, 200)); }

  if (key && process.env.CLEANUP === '1' && PROVIDER === 'b2') {
    try {
      const { S3Client, DeleteObjectCommand, HeadObjectCommand } = require('@aws-sdk/client-s3');
      for (const n of ['B2_KEY_ID', 'B2_APPLICATION_KEY', 'B2_BUCKET_NAME', 'B2_S3_ENDPOINT', 'B2_REGION']) if (!process.env[n]) throw new Error(n + ' is not set in your shell');
      const ep = /^https:\/\//.test(process.env.B2_S3_ENDPOINT) ? process.env.B2_S3_ENDPOINT : 'https://' + process.env.B2_S3_ENDPOINT;
      const c = new S3Client({ region: process.env.B2_REGION, endpoint: ep, forcePathStyle: true, credentials: { accessKeyId: process.env.B2_KEY_ID, secretAccessKey: process.env.B2_APPLICATION_KEY } });
      await c.send(new DeleteObjectCommand({ Bucket: process.env.B2_BUCKET_NAME, Key: key }));
      rec('Cleanup: the one test object this run created was deleted', true, 'delete marker created; the lifecycle rule removes the old version');
    } catch (e) { rec('Cleanup failed', false, String(e && e.message || e).slice(0, 160) + ' | delete this key by hand: ' + key); }
  } else if (key) console.log('Test object left in the bucket (delete it by hand or rerun with CLEANUP=1): ' + key);
  const bad = results.filter(x => !x.ok).length; console.log('\n' + (results.length - bad) + ' passed, ' + bad + ' failed.'); process.exit(bad ? 1 : 0);
})();
