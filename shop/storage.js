'use strict';
/* Cloudflare R2 access for Shop photos, same bucket and same R2_* variables as routes/media.js. The AWS SDK is loaded only when used. */
const IMAGE_TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
function createStorage({ env = process.env } = {}) {
  let client = null, sdk = null;
  const need = () => {
    const missing = ['R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_BUCKET_NAME'].filter((k) => !env[k]);
    if (missing.length) throw Object.assign(new Error('Missing environment variables: ' + missing.join(', ')), { code: 'storage_off' });
    if (!sdk) sdk = { s3: require('@aws-sdk/client-s3'), sign: require('@aws-sdk/s3-request-presigner') };
    if (!client) client = new sdk.s3.S3Client({ region: 'auto', endpoint: env.R2_ENDPOINT || `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`, forcePathStyle: true, requestChecksumCalculation: 'WHEN_REQUIRED', responseChecksumValidation: 'WHEN_REQUIRED', credentials: { accessKeyId: env.R2_ACCESS_KEY_ID, secretAccessKey: env.R2_SECRET_ACCESS_KEY } });
    return { c: client, s3: sdk.s3, sign: sdk.sign.getSignedUrl, bucket: env.R2_BUCKET_NAME };
  };
  return {
    async presignPut(key, contentType, expiresIn = 900) { const { c, s3, sign, bucket } = need(); return sign(c, new s3.PutObjectCommand({ Bucket: bucket, Key: key, ContentType: contentType }), { expiresIn }); },
    async presignGet(key, expiresIn = 21600) { const { c, s3, sign, bucket } = need(); return sign(c, new s3.GetObjectCommand({ Bucket: bucket, Key: key }), { expiresIn }); },
    async head(key) { const { c, s3, bucket } = need(); try { const h = await c.send(new s3.HeadObjectCommand({ Bucket: bucket, Key: key })); return { size: Number(h.ContentLength || 0), contentType: String(h.ContentType || '') }; } catch (e) { if (e && (e.$metadata && e.$metadata.httpStatusCode === 404 || e.name === 'NotFound')) return null; throw e; } },
    async bytes(key, maxBytes) {
      const { c, s3, bucket } = need(); const o = await c.send(new s3.GetObjectCommand({ Bucket: bucket, Key: key }));
      const chunks = []; let n = 0; for await (const ch of o.Body) { n += ch.length; if (n > maxBytes) throw new Error('too large'); chunks.push(ch); } return Buffer.concat(chunks);
    }
  };
}
module.exports = { createStorage, IMAGE_TYPES };
