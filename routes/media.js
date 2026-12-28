'use strict';

const express = require('express');
const {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  HeadBucketCommand
} = require('@aws-sdk/client-s3');

const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');
const { randomUUID } = require('crypto');
const { requireUser, supabaseAdmin } = require('../supabase');

const router = express.Router();

const allowedTypes = new Set([
  'video/mp4',
  'video/quicktime',
  'video/webm'
]);

// Browsers/devices report the same formats under different names.
const typeAliases = {
  'video/mov': 'video/quicktime',
  'video/x-quicktime': 'video/quicktime',
  'video/x-m4v': 'video/mp4'
};

const UUID =
  '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';

const uuidPattern = new RegExp(`^${UUID}$`, 'i');

const objectKeyPattern = new RegExp(
  `^uploads/${UUID}/${UUID}\\.(mp4|mov|webm)$`,
  'i'
);

function intFromEnv(name, fallback, min, max) {
  const value = Number(process.env[name]);
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(value)));
}

// Upload links must stay valid long enough for a large video on a slow phone connection.
const UPLOAD_URL_TTL = () => intFromEnv('UPLOAD_URL_TTL_SECONDS', 1800, 300, 3600);

// A playback link is minted on every /play request and the browser keeps using the
// redirected URL (including Range requests while seeking) for as long as the <video>
// element lives, so it must outlive a viewing session. SigV4 allows at most 7 days.
const PLAYBACK_URL_TTL = () => intFromEnv('PLAYBACK_URL_TTL_SECONDS', 21600, 300, 604800);

function getR2() {
  const required = [
    'R2_ACCOUNT_ID',
    'R2_ACCESS_KEY_ID',
    'R2_SECRET_ACCESS_KEY',
    'R2_BUCKET_NAME'
  ];

  const missing = required.filter((key) => !process.env[key]);
  if (missing.length) {
    // Names only. Values are never logged or returned.
    throw Object.assign(
      new Error(`Missing environment variables: ${missing.join(', ')}`),
      { configError: true }
    );
  }

  const endpoint =
    process.env.R2_ENDPOINT ||
    `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`;

  return new S3Client({
    region: 'auto',
    endpoint,
    forcePathStyle: true,
    // AWS SDK v3 (>= 3.729) adds CRC32 checksum parameters to presigned PUT URLs by default.
    // R2 then rejects the browser's upload, which surfaces as a generic network/CORS error.
    // Only compute/validate checksums when an operation strictly requires them.
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
    credentials: {
      accessKeyId: process.env.R2_ACCESS_KEY_ID,
      secretAccessKey: process.env.R2_SECRET_ACCESS_KEY
    }
  });
}

function bucketName() {
  if (!process.env.R2_BUCKET_NAME) {
    throw Object.assign(new Error('R2_BUCKET_NAME is not configured.'), {
      configError: true
    });
  }

  return process.env.R2_BUCKET_NAME;
}

function publicApiBase(req) {
  const configured = String(process.env.PUBLIC_API_URL || '')
    .trim()
    .replace(/\/+$/, '');

  if (configured) {
    if (!/^https:\/\//i.test(configured)) {
      throw Object.assign(
        new Error('PUBLIC_API_URL must start with https://'),
        { configError: true }
      );
    }
    return configured;
  }

  // Fallback so a missing variable does not block uploads. Render terminates TLS at its
  // proxy; `trust proxy` is enabled in server.js so req.protocol reflects the public scheme.
  const host = req.get('host');
  if (!host) {
    throw Object.assign(
      new Error('Set PUBLIC_API_URL to the HTTPS base URL of this API.'),
      { configError: true }
    );
  }
  return `https://${host}`;
}

function normalizeContentType(value) {
  const base = String(value || '').split(';')[0].trim().toLowerCase();
  return typeAliases[base] || base;
}

function describeR2Error(error) {
  const status = error && error.$metadata && error.$metadata.httpStatusCode;
  const name = (error && (error.Code || error.name)) || 'Error';

  if (error && error.configError) return error.message;
  if (status === 403 || /AccessDenied|InvalidAccessKeyId|SignatureDoesNotMatch/i.test(name)) {
    return `R2 refused the credentials (${name}, HTTP ${status || '403'}). The R2 API token needs Object Read & Write on this bucket, and R2_ACCESS_KEY_ID / R2_SECRET_ACCESS_KEY must belong to the same token.`;
  }
  if (status === 404 || /NoSuchBucket/i.test(name)) {
    return `R2 bucket not found (${name}). Check R2_BUCKET_NAME and R2_ACCOUNT_ID.`;
  }
  if (/ENOTFOUND|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN/i.test(String(error && error.code))) {
    return `Could not reach the R2 endpoint (${error.code}). Check R2_ENDPOINT / R2_ACCOUNT_ID.`;
  }
  return `R2 check failed (${name}${status ? `, HTTP ${status}` : ''}).`;
}

// R2 connection diagnostic. Checks bucket access without uploading or deleting anything.
router.get('/r2-check', requireUser, async (req, res) => {
  try {
    const s3 = getR2();

    await s3.send(
      new HeadBucketCommand({
        Bucket: bucketName()
      })
    );

    return res.status(200).json({
      ok: true,
      storage: 'cloudflare-r2',
      bucket_accessible: true,
      max_video_bytes: intFromEnv('MAX_VIDEO_BYTES', 209715200, 1, Number.MAX_SAFE_INTEGER),
      upload_url_ttl_seconds: UPLOAD_URL_TTL(),
      playback_url_ttl_seconds: PLAYBACK_URL_TTL()
    });
  } catch (error) {
    console.error('R2 bucket diagnostic failed:', {
      name: error.name,
      code: error.Code || error.code,
      status: error.$metadata?.httpStatusCode,
      message: error.configError ? error.message : undefined
    });

    return res.status(503).json({
      ok: false,
      storage: 'cloudflare-r2',
      bucket_accessible: false,
      error: describeR2Error(error)
    });
  }
});

// Generate an authenticated upload URL. New uploads are distributed across R2 and B2
// using configurable weights. If the selected provider cannot sign, try the other provider.
// The response shape remains compatible with the existing BMN upload screen.
function getB2() {
  const required = ['B2_KEY_ID', 'B2_APPLICATION_KEY', 'B2_BUCKET_NAME', 'B2_S3_ENDPOINT', 'B2_REGION'];
  const missing = required.filter((key) => !process.env[key]);
  if (missing.length) throw Object.assign(new Error(`Missing environment variables: ${missing.join(', ')}`), { configError: true });
  return {
    bucket: process.env.B2_BUCKET_NAME,
    client: new S3Client({
      region: process.env.B2_REGION,
      endpoint: process.env.B2_S3_ENDPOINT,
      forcePathStyle: true,
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
      credentials: { accessKeyId: process.env.B2_KEY_ID, secretAccessKey: process.env.B2_APPLICATION_KEY }
    })
  };
}

function providerWeights() {
  const read = (name, fallback) => {
    const value = Number(process.env[name]);
    return Number.isFinite(value) && value >= 0 ? Math.min(100, value) : fallback;
  };
  return { r2: read('R2_UPLOAD_WEIGHT', 50), b2: read('B2_UPLOAD_WEIGHT', 50) };
}

function providerOrder() {
  const weights = providerWeights();
  const r2Ready = ['R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_BUCKET_NAME'].every((key) => !!process.env[key]);
  const b2Ready = ['B2_KEY_ID', 'B2_APPLICATION_KEY', 'B2_BUCKET_NAME', 'B2_S3_ENDPOINT', 'B2_REGION'].every((key) => !!process.env[key]);
  const candidates = [];
  if (r2Ready && weights.r2 > 0) candidates.push({ name: 'r2', weight: weights.r2 });
  if (b2Ready && weights.b2 > 0) candidates.push({ name: 'b2', weight: weights.b2 });
  if (!candidates.length) throw Object.assign(new Error('No media storage provider is configured with a positive upload weight.'), { configError: true });
  if (candidates.length === 1) return candidates.map((x) => x.name);
  const total = candidates.reduce((sum, x) => sum + x.weight, 0);
  const roll = Math.random() * total;
  const first = roll < candidates[0].weight ? candidates[0].name : candidates[1].name;
  return [first, first === 'r2' ? 'b2' : 'r2'];
}

async function createProviderTicket(provider, req, userId, key, contentType, size, maxBytes) {
  const isR2 = provider === 'r2';
  const store = isR2 ? { client: getR2(), bucket: bucketName() } : getB2();
  // Verify real bucket access before issuing a ticket; signing alone does not prove credentials work.
  await store.client.send(new HeadBucketCommand({ Bucket: store.bucket }));
  const commandInput = { Bucket: store.bucket, Key: key, ContentType: contentType };
  const signLength = process.env[isR2 ? 'R2_SIGN_CONTENT_LENGTH' : 'B2_SIGN_CONTENT_LENGTH'];
  if (String(signLength || '').toLowerCase() === 'true') commandInput.ContentLength = size;
  const expiresIn = UPLOAD_URL_TTL();
  const upload_url = await getSignedUrl(store.client, new PutObjectCommand(commandInput), { expiresIn });
  const route = isR2 ? '/api/media/play' : '/api/media-b2/play';
  const media_url = `${publicApiBase(req)}${route}?key=${encodeURIComponent(key)}`;
  return {
    upload_url, object_key: key, media_url, expires_in: expiresIn,
    content_type: contentType, max_bytes: maxBytes,
    headers: { 'Content-Type': contentType },
    required_headers: { 'Content-Type': contentType },
    storage: isR2 ? 'cloudflare-r2' : 'backblaze-b2'
  };
}

router.post('/presign-video', requireUser, async (req, res) => {
  try {
    const { filename, size_bytes } = req.body || {};
    const content_type = normalizeContentType(req.body && req.body.content_type);
    const maxBytes = intFromEnv('MAX_VIDEO_BYTES', 209715200, 1, Number.MAX_SAFE_INTEGER);
    if (typeof filename !== 'string' || !filename.trim() || filename.length > 240) {
      return res.status(400).json({ error: 'A valid filename is required.' });
    }
    if (!allowedTypes.has(content_type)) {
      return res.status(415).json({ error: 'Supported video types: MP4, MOV/QuickTime, and WebM.' });
    }
    const size = Number(size_bytes);
    if (!Number.isSafeInteger(size) || size < 1 || size > maxBytes) {
      return res.status(413).json({ error: `Video must be between 1 byte and ${Math.round(maxBytes / 1048576)} MiB.` });
    }
    if (!req.user || !uuidPattern.test(String(req.user.id))) {
      return res.status(401).json({ error: 'Could not verify your account.' });
    }
    const ext = content_type === 'video/quicktime' ? 'mov' : content_type === 'video/webm' ? 'webm' : 'mp4';
    const key = `uploads/${req.user.id}/${randomUUID()}.${ext}`;
    const order = providerOrder();
    let lastError;
    for (const provider of order) {
      try {
        const ticket = await createProviderTicket(provider, req, req.user.id, key, content_type, size, maxBytes);
        return res.status(200).json(ticket);
      } catch (error) {
        lastError = error;
        console.warn(`Media provider ${provider} could not prepare an upload; trying the next configured provider.`, error.configError ? error.message : (error.name || 'Error'));
      }
    }
    throw lastError || new Error('No media provider could prepare an upload.');
  } catch (error) {
    console.error('Distributed media upload setup failed:', error.configError ? error.message : (error.name || 'Error'));
    return res.status(503).json({
      error: error.configError ? error.message : 'Secure video upload is temporarily unavailable on both storage providers.'
    });
  }
});

// Download a published BMN video for any signed-in member. The object key is unguessable,
// validated against our private R2 key layout, and never exposes R2 credentials to the browser.
router.get('/download', requireUser, async (req, res) => {
  try {
    const key = typeof req.query.key === 'string' ? req.query.key : '';
    if (!objectKeyPattern.test(key)) return res.status(400).json({ error: 'Invalid media key.' });

    // Only allow downloads for media still referenced by a non-removed community post.
    const { data: rows, error: lookupError } = await supabaseAdmin
      .from('posts')
      .select('id,status,video_url,media_url')
      .or(`video_url.ilike.%${key}%,media_url.ilike.%${key}%`)
      .limit(5);
    if (lookupError) throw lookupError;
    const published = (rows || []).some((row) => row.status !== 'removed' &&
      [row.video_url, row.media_url].some((value) => typeof value === 'string' && value.includes(key)));
    if (!published) return res.status(404).json({ error: 'This video is no longer available for download.' });

    const requested = typeof req.query.name === 'string' ? req.query.name : '';
    const fallback = key.split('/').pop();
    const filename = (requested || fallback).replace(/[\/\\\r\n"]/g, '_').replace(/[^\w.() -]/g, '_').trim().slice(0, 120) || fallback;
    const object = await getR2().send(new GetObjectCommand({ Bucket: bucketName(), Key: key }));
    res.set('Cache-Control', 'private, no-store, max-age=0');
    res.set('Content-Type', object.ContentType || 'application/octet-stream');
    res.set('Content-Disposition', `attachment; filename="${filename}"`);
    if (object.ContentLength != null) res.set('Content-Length', String(object.ContentLength));
    res.set('X-Content-Type-Options', 'nosniff');
    if (!object.Body || typeof object.Body.pipe !== 'function') return res.status(502).json({ error: 'Video stream unavailable.' });
    object.Body.on('error', (error) => { console.error('R2 video download stream failed:', error.message); if (!res.headersSent) res.status(502); res.end(); });
    object.Body.pipe(res);
  } catch (error) {
    console.error('R2 video download failed:', error.message);
    if (!res.headersSent) return res.status(503).json({ error: 'Video download is temporarily unavailable.' });
    return res.end();
  }
});

// Download the untouched original. Originals are restricted to the account that uploaded them.
router.get('/download-url', requireUser, async (req, res) => {
  try {
    const key = typeof req.query.key === 'string' ? req.query.key : '';
    if (!objectKeyPattern.test(key)) {
      return res.status(400).json({ error: 'Invalid media key.' });
    }
    const ownerId = key.split('/')[1];
    if (!req.user || String(req.user.id).toLowerCase() !== ownerId.toLowerCase()) {
      return res.status(403).json({ error: 'Only the original uploader can download this file.' });
    }

    // Keep the suggested filename safe for HTTP Content-Disposition and iOS Safari.
    const requested = typeof req.query.name === 'string' ? req.query.name : '';
    const fallback = key.split('/').pop();
    const filename = (requested || fallback)
      .replace(/[\\/\\r\\n\\"]/g, '_')
      .replace(/[^\\w.() -]/g, '_')
      .trim()
      .slice(0, 120) || fallback;

    const s3 = getR2();
    const url = await getSignedUrl(
      s3,
      new GetObjectCommand({
        Bucket: bucketName(),
        Key: key,
        ResponseContentDisposition: `attachment; filename="${filename}"`,
        ResponseContentType: 'application/octet-stream'
      }),
      { expiresIn: 300 }
    );
    res.set('Cache-Control', 'private, no-store, max-age=0');
    res.set('Referrer-Policy', 'no-referrer');
    return res.status(200).json({ url, filename, expires_in: 300 });
  } catch (error) {
    console.error('R2 download URL setup failed:', error.message);
    return res.status(503).json({
      error: error.configError ? error.message : 'Original download is temporarily unavailable.'
    });
  }
});

// Playback. A <video> element cannot send an Authorization header, so this endpoint is
// unauthenticated, exactly as before. Objects stay private: the bucket is never public, the
// key contains two random UUIDs, and the redirect target is a time-limited signed URL
// (HTTP Range requests, and therefore seeking, go straight to R2 against that URL).
router.get('/play', async (req, res) => {
  try {
    const key =
      typeof req.query.key === 'string'
        ? req.query.key
        : '';

    if (!objectKeyPattern.test(key)) {
      return res.status(400).json({
        error: 'Invalid media key.'
      });
    }

    const s3 = getR2();

    const playbackUrl = await getSignedUrl(
      s3,
      new GetObjectCommand({
        Bucket: bucketName(),
        Key: key
      }),
      {
        expiresIn: PLAYBACK_URL_TTL()
      }
    );

    // The redirect itself must not be cached: every load gets a fresh signed URL.
    res.set('Cache-Control', 'private, no-store, max-age=0');
    res.set('Referrer-Policy', 'no-referrer');

    return res.redirect(302, playbackUrl);
  } catch (error) {
    console.error('R2 playback URL setup failed:', error.message);

    return res.status(503).json({
      error: 'Video playback is temporarily unavailable.'
    });
  }
});

// Download. The browser app saves a video to the phone by (1) reading the file as a Blob, which
// needs CORS headers, or (2) navigating to a link that makes the browser save the file. The R2 bucket's
// own CORS rules decide whether (1) can read the signed URL directly, and that cannot be fixed from
// code, so both routes below keep working without touching the bucket:
//   GET /download?key=&name=   302 to a signed URL that carries "Content-Disposition: attachment"
//                              (plain navigation, no CORS needed; this is the fallback).
//   GET /file?key=             streams the object through this API with the app's own CORS headers,
//                              so the app can read it as a Blob (needed for Save to Photos / watermark).
// Same exposure as /play: the key holds two random UUIDs, the bucket stays private, nothing is listed.
function safeDownloadName(raw, key) {
  const base = String(raw || '').replace(/[^a-z0-9._-]/gi, '').slice(0, 60);
  const ext = (/\.(mp4|mov|webm)$/i.exec(key) || [, 'mp4'])[1].toLowerCase();
  const stem = base.replace(/\.(mp4|mov|webm)$/i, '') || 'bmn-video';
  return `${stem}.${ext}`;
}

const downloadHits = new Map();
function downloadAllowed(req) {
  const now = Date.now();
  const ip = String(req.ip || 'x');
  const entry = (downloadHits.get(ip) || []).filter(t => now - t < 60000);
  if (entry.length >= 20) { downloadHits.set(ip, entry); return false; }
  entry.push(now);
  downloadHits.set(ip, entry);
  if (downloadHits.size > 5000) {
    for (const [k, v] of downloadHits) if (!v.some(t => now - t < 60000)) downloadHits.delete(k);
  }
  return true;
}

router.get('/download-link', async (req, res) => {
  try {
    const key = typeof req.query.key === 'string' ? req.query.key : '';
    if (!objectKeyPattern.test(key)) return res.status(400).json({ error: 'Invalid media key.' });
    if (!downloadAllowed(req)) return res.status(429).json({ error: 'Too many downloads. Try again in a minute.' });
    const name = safeDownloadName(req.query.name, key);
    const url = await getSignedUrl(
      getR2(),
      new GetObjectCommand({
        Bucket: bucketName(),
        Key: key,
        ResponseContentDisposition: `attachment; filename="${name}"`
      }),
      { expiresIn: 900 }
    );
    res.set('Cache-Control', 'private, no-store, max-age=0');
    res.set('Referrer-Policy', 'no-referrer');
    return res.redirect(302, url);
  } catch (error) {
    console.error('R2 download URL setup failed:', error.message);
    return res.status(503).json({ error: 'Download is temporarily unavailable.' });
  }
});

router.get('/file', async (req, res) => {
  try {
    const key = typeof req.query.key === 'string' ? req.query.key : '';
    if (!objectKeyPattern.test(key)) return res.status(400).json({ error: 'Invalid media key.' });
    if (!downloadAllowed(req)) return res.status(429).json({ error: 'Too many downloads. Try again in a minute.' });
    const out = await getR2().send(new GetObjectCommand({ Bucket: bucketName(), Key: key }));
    const name = safeDownloadName(req.query.name, key);
    res.status(200);
    res.set('Content-Type', out.ContentType || 'video/mp4');
    if (out.ContentLength != null) res.set('Content-Length', String(out.ContentLength));
    res.set('Content-Disposition', `attachment; filename="${name}"`);
    res.set('Cache-Control', 'private, no-store, max-age=0');
    res.set('Referrer-Policy', 'no-referrer');
    const body = out.Body;
    if (!body || typeof body.pipe !== 'function') return res.status(503).json({ error: 'Download is temporarily unavailable.' });
    body.on('error', () => { try { res.destroy(); } catch (_) {} });
    req.on('close', () => { try { body.destroy && body.destroy(); } catch (_) {} });
    return body.pipe(res);
  } catch (error) {
    console.error('R2 file stream failed:', error.message);
    if (!res.headersSent) return res.status(503).json({ error: 'Download is temporarily unavailable.' });
    try { res.destroy(); } catch (_) {}
  }
});

module.exports = router;
