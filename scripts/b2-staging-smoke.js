#!/usr/bin/env node
'use strict';

// BMN Delivery 17 staging smoke check. This script never targets production.
const base = String(process.env.STAGING_URL || '').replace(/\/+$/, '');
const token = process.env.TEST_ACCESS_TOKEN || '';
const provider = String(process.env.PROVIDER || 'b2').toLowerCase();

if (!/^https:\/\//i.test(base) || /bmn-r2-api-2026|bmn\.us\.mw|vercel\.app/i.test(base)) {
  console.error('Set STAGING_URL to the HTTPS staging API address (production is refused).');
  process.exit(2);
}
if (!token) {
  console.error('TEST_ACCESS_TOKEN is required. Use a staging test-account token only.');
  process.exit(2);
}
if (!['b2', 'r2'].includes(provider)) {
  console.error('PROVIDER must be b2 or r2.');
  process.exit(2);
}

(async () => {
  const auth = { Authorization: 'Bearer ' + token };
  const route = provider === 'b2' ? '/api/media-b2/check' : '/api/media/r2-check';
  const checks = [];
  async function check(name, url, headers = {}) {
    try {
      const response = await fetch(url, { headers });
      checks.push([name, response.ok]);
      console.log((response.ok ? 'PASS ' : 'FAIL ') + name + ' (HTTP ' + response.status + ')');
      return response;
    } catch (error) {
      checks.push([name, false]);
      console.log('FAIL ' + name + ' (' + String(error.message || error) + ')');
      return null;
    }
  }
  const health = await check('Staging API health', base + '/health');
  if (health && health.ok) {
    const storage = await check(provider.toUpperCase() + ' bucket access', base + route, auth);
    if (storage) {
      const result = await storage.json().catch(() => ({}));
      if (result.error) console.log('Storage detail: ' + String(result.error).slice(0, 160));
    }
  }
  const failed = checks.filter(item => !item[1]).length;
  console.log('\n' + (checks.length - failed) + ' passed, ' + failed + ' failed.');
  process.exit(failed ? 1 : 0);
})().catch(error => {
  console.error('Smoke check stopped:', String(error.message || error));
  process.exit(1);
});
