'use strict';

// Isolated Backblaze B2 endpoints. This router does not change or replace the
// existing Cloudflare R2 routes. It is intentionally mounted separately for
// staging and provider diagnostics before any production upload routing changes.

const express = require('express');
const { S3Client, HeadBucketCommand, PutObjectCommand, GetObjectCommand } = require('@aws-sdk/client-s3');
const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');
const { randomUUID } = require('crypto');
const { requireUser } = require('../supabase');

const router = express.Router();
const allowedTypes = new Set(['video/mp4', 'video/quicktime', 'video/webm']);
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const objectKeyPattern = new RegExp('^uploads/' + UUID + '/' + UUID + '\\.(mp4|mov|webm)$', 'i');

function config() {
  const names = ['B2_KEY_ID', 'B2_APPLICATION_KEY', 'B2_BUCKET_NAME', 'B2_S3_ENDPOINT', 'B2_REGION'];
  const missing = names.filter(name => !process.env[name]);
  if (missing.length) throw Object.assign(new Error('Missing environment variables: ' + missing.join(', ')), { configError: true });
  return {
    bucket: process.env.B2_BUCKET_NAME,
    client: new S3Client({
      region: process.env.B2_REGION,
      endpoint: /^https:\/\//i.test(process.env.B2_S3_ENDPOINT) ? process.env.B2_S3_ENDPOINT : 'https://' + process.env.B2_S3_ENDPOINT,
      forcePathStyle: true,
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
      credentials: { accessKeyId: process.env.B2_KEY_ID, secretAccessKey: process.env.B2_APPLICATION_KEY }
    })
  };
}

function ttl(name, fallback) {
  const n = Number(process.env[name]);
  return Number.isFinite(n) ? Math.min(604800, Math.max(300, Math.floor(n))) : fallback;
}

router.get('/check', requireUser, async (_req, res) => {
  try {
    const { client, bucket } = config();
    await client.send(new HeadBucketCommand({ Bucket: bucket }));
    return res.json({ ok: true, storage: 'backblaze-b2', bucket_accessible: true });
  } catch (error) {
    console.error('B2 diagnostic failed:', error.configError ? error.message : (error.name || 'Error'));
    return res.status(503).json({ ok: false, storage: 'backblaze-b2', bucket_accessible: false, error: error.configError ? error.message : 'Backblaze bucket check failed.' });
  }
});

router.post('/presign-video', requireUser, async (req, res) => {
  try {
    const { filename, size_bytes } = req.body || {};
    const contentType = String(req.body?.content_type || '').split(';')[0].trim().toLowerCase();
    const aliases = { 'video/mov': 'video/quicktime', 'video/x-quicktime': 'video/quicktime', 'video/x-m4v': 'video/mp4' };
    const type = aliases[contentType] || contentType;
    const maxBytes = Number(process.env.MAX_VIDEO_BYTES || 209715200);
    const size = Number(size_bytes);
    if (typeof filename !== 'string' || !filename.trim() || filename.length > 240) return res.status(400).json({ error: 'A valid filename is required.' });
    if (!allowedTypes.has(type)) return res.status(415).json({ error: 'Supported video types: MP4, MOV/QuickTime, and WebM.' });
    if (!Number.isSafeInteger(size) || size < 1 || size > maxBytes) return res.status(413).json({ error: 'Video exceeds the configured upload limit.' });
    if (!req.user?.id || !new RegExp('^' + UUID + '$', 'i').test(String(req.user.id))) return res.status(401).json({ error: 'Could not verify your account.' });

    const { client, bucket } = config();
    const ext = type === 'video/quicktime' ? 'mov' : type === 'video/webm' ? 'webm' : 'mp4';
    const key = 'uploads/' + req.user.id + '/' + randomUUID() + '.' + ext;
    const command = { Bucket: bucket, Key: key, ContentType: type };
    if (String(process.env.B2_SIGN_CONTENT_LENGTH || '').toLowerCase() === 'true') command.ContentLength = size;
    const expiresIn = ttl('UPLOAD_URL_TTL_SECONDS', 1800);
    const upload_url = await getSignedUrl(client, new PutObjectCommand(command), { expiresIn });
    const base = String(process.env.PUBLIC_API_URL || '').replace(/\/+$/, '');
    if (!base || !/^https:\/\//i.test(base)) return res.status(503).json({ error: 'PUBLIC_API_URL must be configured with the HTTPS API address.' });
    return res.json({
      upload_url, object_key: key,
      media_url: base + '/api/media-b2/play?key=' + encodeURIComponent(key),
      expires_in: expiresIn, content_type: type, max_bytes: maxBytes,
      headers: { 'Content-Type': type }, required_headers: { 'Content-Type': type },
      storage: 'backblaze-b2'
    });
  } catch (error) {
    console.error('B2 presign failed:', error.configError ? error.message : (error.name || 'Error'));
    return res.status(503).json({ error: error.configError ? error.message : 'Secure Backblaze upload setup is temporarily unavailable.' });
  }
});

router.get('/play', async (req, res) => {
  try {
    const key = typeof req.query.key === 'string' ? req.query.key : '';
    if (!objectKeyPattern.test(key)) return res.status(400).json({ error: 'Invalid media key.' });
    const { client, bucket } = config();
    const url = await getSignedUrl(client, new GetObjectCommand({ Bucket: bucket, Key: key }), { expiresIn: ttl('PLAYBACK_URL_TTL_SECONDS', 21600) });
    res.set('Cache-Control', 'private, no-store, max-age=0');
    res.set('Referrer-Policy', 'no-referrer');
    return res.redirect(302, url);
  } catch (error) {
    console.error('B2 playback signing failed:', error.configError ? error.message : (error.name || 'Error'));
    return res.status(503).json({ error: 'Backblaze video playback is temporarily unavailable.' });
  }
});

module.exports = router;
