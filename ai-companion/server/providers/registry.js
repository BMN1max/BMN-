'use strict';
/* Provider interface.
   A provider is any object with:
     name: string
     generate({ system, messages:[{role:'user'|'assistant', content}], maxOutputTokens, temperature?, signal }) ->
        Promise<{ text, inputTokens, outputTokens, finishReason, estimated? }>
   and throws ProviderError (see errors.js) on failure. To add a provider, write one file that exports create(options) and register it below.
   Nothing else in the Companion knows which provider is in use. Changing provider = changing AI_PROVIDER / AI_MODEL / AI_API_KEY on Render. */
const { ProviderError } = require('../errors');

const REGISTRY = {
  openai: (o) => require('./openai-compatible').create({ ...o, name: 'openai', baseUrl: o.baseUrl || 'https://api.openai.com/v1', maxTokensParam: o.maxTokensParam || 'max_completion_tokens' }),
  'openai-compatible': (o) => require('./openai-compatible').create({ ...o, name: 'openai-compatible', maxTokensParam: o.maxTokensParam || 'max_tokens' }),
  anthropic: (o) => require('./anthropic').create({ ...o, name: 'anthropic' }),
  gemini: (o) => require('./gemini').create({ ...o, name: 'gemini' }),
  groq: (o) => require('./openai-compatible').create({ ...o, name: 'groq', baseUrl: o.baseUrl || 'https://api.groq.com/openai/v1', maxTokensParam: o.maxTokensParam || 'max_tokens' }),
  cloudflare: (o) => require('./openai-compatible').create({ ...o, name: 'cloudflare', maxTokensParam: o.maxTokensParam || 'max_tokens' }),
  openrouter: (o) => require('./openai-compatible').create({ ...o, name: 'openrouter', baseUrl: o.baseUrl || 'https://openrouter.ai/api/v1', maxTokensParam: o.maxTokensParam || 'max_tokens' }),
  ollama: (o) => require('./openai-compatible').create({ ...o, name: 'ollama', maxTokensParam: o.maxTokensParam || 'max_tokens', requireApiKey: false }),
};

function assertProvider(p) {
  if (!p || typeof p.generate !== 'function' || typeof p.name !== 'string') throw new Error('A provider needs a name and a generate() function.');
  return p;
}

// Builds the provider named in the config. The mock provider is never reachable from environment variables (tests inject it).
function createProvider(cfg, { fetchImpl } = {}) {
  const make = REGISTRY[cfg.provider];
  if (!make) throw new Error('Unsupported AI provider.');
  const provider = assertProvider(make({ apiKey: cfg.apiKey, model: cfg.model, baseUrl: cfg.baseUrl, accountId: cfg.accountId, allowInsecureUrl: cfg.allowInsecureUrl, maxTokensParam: cfg.maxTokensParam || undefined, fetchImpl }));
  provider.model = cfg.model;
  return provider;
}


function createProviderPool(cfg, options = {}) {
  const configs = Array.isArray(cfg.providerConfigs) && cfg.providerConfigs.length ? cfg.providerConfigs : [cfg];
  return configs.map((item) => createProvider(item, options));
}

const cooldowns = new Map();
function canFallback(error) {
  return error instanceof ProviderError && ['auth', 'rate_limited', 'unavailable', 'bad_request'].includes(error.code);
}
async function generateWithFallback(providers, request, options = {}) {
  const list = Array.isArray(providers) ? providers : [providers];
  let lastError = null;
  let attempted = 0;
  for (const provider of list) {
    if (!provider || typeof provider.generate !== 'function') continue;
    const until = cooldowns.get(provider.name) || 0;
    if (list.length > 1 && until > Date.now()) continue;   // a lone provider is always tried: there is nothing to fail over to, so a cooldown would only keep the Companion dead
    attempted++;
    try {
      const out = await generateWithRetry(provider, request, options);
      cooldowns.delete(provider.name);
      return { ...out, providerName: provider.name, model: provider.model || null };
    } catch (error) {
      lastError = error;
      if (error instanceof ProviderError) {
        const duration = error.code === 'auth' ? 300000
          : error.code === 'rate_limited' ? Math.max(15000, Math.min(error.retryAfterMs || 30000, 120000))
          : error.code === 'unavailable' ? 30000 : 0;
        if (duration) cooldowns.set(provider.name, Date.now() + duration);
      }
      // Do not retry/fail over on network or timeout: the upstream may have accepted and billed the request
      // before the connection was lost. This prevents an ambiguous second generation.
      if (!canFallback(error)) throw error;
    }
  }
  if (lastError && attempted > 0) throw lastError;
  throw new ProviderError('unavailable', 'No configured AI provider is currently available.', { retryable: true });
}

const defaultSleep = (ms) => new Promise((r) => setTimeout(r, ms));

// One shared deadline for the whole call. One retry for rate limits, 5xx and network errors, if time allows.
async function generateWithRetry(provider, request, { timeoutMs = 25000, retries = 1, sleep = defaultSleep } = {}) {
  const deadline = Date.now() + timeoutMs;
  let attempt = 0;
  for (;;) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw new ProviderError('timeout', 'The AI provider did not answer in time.');
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), remaining);
    try {
      const out = await provider.generate({ ...request, signal: ac.signal });
      if (!out || typeof out.text !== 'string') throw new ProviderError('bad_response', 'The AI provider returned an unusable answer.');
      return out;
    } catch (e) {
      let err = e;
      if (!(err instanceof ProviderError)) err = new ProviderError(ac.signal.aborted ? 'timeout' : 'network', 'The AI provider could not be reached.', { retryable: !ac.signal.aborted });
      if (ac.signal.aborted && err.code !== 'timeout') err = new ProviderError('timeout', 'The AI provider did not answer in time.');
      if (!err.retryable || attempt >= retries) throw err;
      attempt++;
      const wait = Math.min(err.retryAfterMs || 400 * attempt, 3000);
      if (deadline - Date.now() <= wait + 1000) throw err;
      await sleep(wait);
    } finally { clearTimeout(timer); }
  }
}

// POST JSON and return parsed JSON. Provider error bodies are NOT copied into messages (they can echo request content);
// only a short machine label such as "invalid_api_key" is kept for server logs.
async function postJson(fetchImpl, url, headers, body, signal) {
  let res, text;
  try {
    res = await fetchImpl(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body), signal });
    text = await res.text();
  } catch (e) {
    if (e && e.name === 'AbortError') throw new ProviderError('timeout', 'The AI provider did not answer in time.');
    throw new ProviderError('network', 'The AI provider could not be reached.', { retryable: false });
  }
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch (_) { json = null; }
  if (!res.ok) {
    const s = res.status;
    const label = String((json && json.error && (json.error.type || json.error.code)) || '').replace(/[^\w.\-]/g, '').slice(0, 60);
    const ra = Number(res.headers && res.headers.get && res.headers.get('retry-after'));
    const retryAfterMs = Number.isFinite(ra) && ra > 0 ? Math.min(ra, 10) * 1000 : 0;
    if (s === 401 || s === 403) throw new ProviderError('auth', 'The AI provider rejected our credentials.', { status: s, detail: label });
    if (s === 429) throw new ProviderError('rate_limited', 'The AI provider is busy.', { status: s, retryable: true, retryAfterMs, detail: label });
    if (s >= 500) throw new ProviderError('unavailable', 'The AI provider is having problems.', { status: s, retryable: true, retryAfterMs, detail: label });
    throw new ProviderError('bad_request', 'The AI provider refused the request.', { status: s, detail: label });
  }
  if (!json || typeof json !== 'object') throw new ProviderError('bad_response', 'The AI provider returned an unusable answer.', { status: res.status });
  return json;
}

function requireHttps(baseUrl, allowInsecure) {
  let u;
  try { u = new URL(baseUrl); } catch (_) { throw new Error('AI_BASE_URL is not a valid URL.'); }
  if (u.protocol !== 'https:' && !allowInsecure) throw new Error('AI_BASE_URL must use https.');
  if (u.username || u.password) throw new Error('AI_BASE_URL must not contain credentials.');
  return baseUrl.replace(/\/+$/, '');
}

module.exports = { createProvider, createProviderPool, generateWithRetry, generateWithFallback, assertProvider, postJson, requireHttps, REGISTRY };
