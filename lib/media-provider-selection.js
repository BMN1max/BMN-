'use strict';

function readWeight(env, name, fallback) {
  const value = Number(env[name]);
  return Number.isFinite(value) && value >= 0 ? Math.min(100, value) : fallback;
}

function providerOrder(env = process.env, random = Math.random) {
  const weights = {
    r2: readWeight(env, 'R2_UPLOAD_WEIGHT', 50),
    b2: readWeight(env, 'B2_UPLOAD_WEIGHT', 50)
  };
  const ready = {
    r2: ['R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_BUCKET_NAME'].every(key => !!env[key]),
    b2: ['B2_KEY_ID', 'B2_APPLICATION_KEY', 'B2_BUCKET_NAME', 'B2_S3_ENDPOINT', 'B2_REGION'].every(key => !!env[key])
  };
  const candidates = ['r2', 'b2'].filter(name => ready[name] && weights[name] > 0);
  if (!candidates.length) {
    throw Object.assign(new Error('No media storage provider is configured with a positive upload weight.'), { configError: true });
  }
  if (candidates.length === 1) return candidates;
  const total = candidates.reduce((sum, name) => sum + weights[name], 0);
  const roll = random() * total;
  const first = roll < weights[candidates[0]] ? candidates[0] : candidates[1];
  return [first, first === 'r2' ? 'b2' : 'r2'].filter(name => candidates.includes(name));
}

module.exports = { providerOrder };
