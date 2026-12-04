'use strict';
/* Owner-only provider connectivity test. Makes exactly ONE tiny request when the owner asks, and reports only:
     ok, category, http status number (if any), latency in ms, and which provider/model the server is configured with.
   It never returns or logs the API key, the prompt, or anything the provider answered. It creates no conversation, saves no message and
   charges no member's allowance. It does not run at startup and is never retried. */
const { ProviderError } = require('./errors');

const TEST_SYSTEM = 'This is a connectivity test. Reply with the single word OK.';
const TEST_MAX_TOKENS = 8;
const MAX_WAIT_MS = 15000;

function categorize(e) {
  if (!(e instanceof ProviderError)) return { category: 'network', status: 0 };
  const status = Number.isInteger(e.status) ? e.status : 0;
  switch (e.code) {
    case 'auth': return { category: 'auth_rejected', status };                      // 401 / 403: key missing, wrong or not allowed for this model
    case 'rate_limited': return { category: 'rate_limited', status };               // 429
    case 'unavailable': return { category: 'provider_error', status };              // 5xx
    case 'timeout': return { category: 'timeout', status };
    case 'network': return { category: 'network', status };
    case 'bad_response': return { category: 'unexpected_response', status };
    case 'bad_request': return { category: status === 404 ? 'model_or_url_not_found' : 'request_rejected', status };   // 400 / 404 / 422 ...
    default: return { category: 'network', status };
  }
}

function hostOf(url) { try { return new URL(url).host; } catch (_) { return ''; } }

// getProvider: () => provider (built lazily by the caller so nothing is created at startup). now: injectable clock for tests.
async function runProviderTest({ cfg, getProvider, now = () => Date.now() }) {
  const info = { provider: cfg.provider || null, model: cfg.model || null, endpoint_host: hostOf(cfg.baseUrl) || null, max_tokens_param: cfg.maxTokensParam || 'adapter default' };
  if (!cfg.configured) return { ok: false, category: 'not_configured', status: 0, latency_ms: 0, missing: (cfg.problems || []).slice(0, 8), ...info };   // problems name variables only, never values
  let provider;
  try { provider = getProvider(); } catch (_) { return { ok: false, category: 'bad_config', status: 0, latency_ms: 0, ...info }; }
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), Math.min(cfg.timeoutMs || MAX_WAIT_MS, MAX_WAIT_MS));
  const t0 = now();
  try {
    const out = await provider.generate({ system: TEST_SYSTEM, messages: [{ role: 'user', content: 'ping' }], maxOutputTokens: TEST_MAX_TOKENS, temperature: 0, signal: ac.signal });
    const latency = Math.max(0, now() - t0);
    if (!out || typeof out.text !== 'string') return { ok: false, category: 'unexpected_response', status: 0, latency_ms: latency, ...info };
    return { ok: true, category: 'ok', status: 200, latency_ms: latency, ...info };   // the reply text is discarded on purpose
  } catch (e) {
    const c = ac.signal.aborted && !(e instanceof ProviderError && e.code !== 'timeout') ? { category: 'timeout', status: 0 } : categorize(e);
    return { ok: false, category: c.category, status: c.status, latency_ms: Math.max(0, now() - t0), ...info };
  } finally { clearTimeout(timer); }
}

module.exports = { runProviderTest, categorize, TEST_MAX_TOKENS };
