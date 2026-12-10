'use strict';
/* AI Companion configuration. Provider secrets are read only here and never returned to the browser or logged. */
const trim = (v) => String(v == null ? '' : v).trim();
const int = (v, d, min, max) => { const n = Number(trim(v)); return trim(v) && Number.isFinite(n) ? Math.min(max, Math.max(min, Math.floor(n))) : d; };
const num = (v, min, max) => { const s = trim(v); if (!s) return undefined; const n = Number(s); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : undefined; };
const flag = (v) => trim(v).toLowerCase() === 'true';

const PROVIDERS = ['openai', 'openai-compatible', 'anthropic', 'gemini', 'groq', 'cloudflare', 'openrouter', 'ollama'];
function isGroqEndpoint(value) {
  try {
    const u = new URL(trim(value));
    return u.protocol === 'https:' && u.hostname.toLowerCase() === 'api.groq.com' && /^\/openai\/v1\/?$/i.test(u.pathname);
  } catch (_) { return false; }
}
const keyFor = (name, env, primary) => {
  const specific = trim(env['AI_' + name.toUpperCase().replace(/-/g, '_') + '_API_KEY']);
  if (specific) return specific;
  if (name === 'groq') {
    const alias = trim(env.GROQ_API_KEY);
    if (alias) return alias;
    // Older BMN setup used AI_API_KEY with Groq's OpenAI-compatible endpoint.
    // Reuse it only when the configured endpoint proves that this generic key belongs to Groq.
    if (isGroqEndpoint(env.AI_BASE_URL)) return trim(env.AI_API_KEY);
  }
  return primary ? trim(env.AI_API_KEY) : '';
};
function makeProviderConfig(name, env, primary) {
  const prefix = 'AI_' + name.toUpperCase().replace(/-/g, '_');
  const accountId = name === 'cloudflare' ? trim(env.AI_CLOUDFLARE_ACCOUNT_ID) : '';
  let baseUrl = trim(env[prefix + '_BASE_URL']) || (primary || (name === 'groq' && isGroqEndpoint(env.AI_BASE_URL)) ? trim(env.AI_BASE_URL) : '');
  if (!baseUrl && name === 'cloudflare' && accountId) baseUrl = 'https://api.cloudflare.com/client/v4/accounts/' + accountId + '/ai/v1';
  if (!baseUrl && name === 'groq') baseUrl = 'https://api.groq.com/openai/v1';
  if (!baseUrl && name === 'openrouter') baseUrl = 'https://openrouter.ai/api/v1';
  return {
    provider: name,
    model: trim(env[prefix + '_MODEL']) || (name === 'groq' && isGroqEndpoint(env.AI_BASE_URL) ? trim(env.AI_MODEL) : '') || (primary ? trim(env.AI_MODEL) : ''),
    apiKey: keyFor(name, env, primary),
    baseUrl,
    accountId,
    allowInsecureUrl: flag(env.AI_ALLOW_INSECURE_URL),
    maxTokensParam: ['max_tokens', 'max_completion_tokens'].includes(trim(env.AI_MAX_TOKENS_PARAM)) ? trim(env.AI_MAX_TOKENS_PARAM) : '',
    primary: !!primary,
  };
}
function providerProblems(p, allowMock) {
  const problems = [];
  if (!p.provider) problems.push('AI_PROVIDER is not set');
  else if (!PROVIDERS.includes(p.provider) && !(allowMock && p.provider === 'mock')) problems.push('AI_PROVIDER is not a supported provider');
  if (!p.model) problems.push('AI_MODEL is not set');
  if (p.provider !== 'mock' && p.provider !== 'ollama' && !p.apiKey) problems.push(p.primary ? 'AI_API_KEY is not set' : 'The provider API key is not set');
  if (['openai-compatible', 'ollama'].includes(p.provider) && !p.baseUrl) problems.push('AI_BASE_URL is required for the selected endpoint');
  if (p.provider === 'cloudflare' && !p.accountId) problems.push('AI_CLOUDFLARE_ACCOUNT_ID is required for cloudflare');
  return problems;
}
function readConfig(env = process.env, { allowMock = false } = {}) {
  const provider = trim(env.AI_PROVIDER).toLowerCase();
  const primary = makeProviderConfig(provider, env, true);
  const problems = providerProblems(primary, allowMock);
  const fallbackOrder = [...new Set(trim(env.AI_FALLBACK_ORDER).split(',').map((x) => x.trim().toLowerCase()).filter((x) => x && x !== provider))];
  const fallbackProblems = [];
  const providerConfigs = [primary];
  for (const name of fallbackOrder) {
    if (!PROVIDERS.includes(name)) { fallbackProblems.push(name + ': unsupported provider'); continue; }
    if (name === 'groq' && provider === 'openai-compatible' && isGroqEndpoint(primary.baseUrl)) {
      fallbackProblems.push('groq: same upstream as primary'); continue;
    }
    const candidate = makeProviderConfig(name, env, false);
    const issues = providerProblems(candidate, false);
    if (issues.length) { fallbackProblems.push(name + ': not configured'); continue; }
    providerConfigs.push(candidate);
  }
  const cfg = {
    enabled: flag(env.COMPANION_ENABLED),
    provider,
    model: primary.model,
    apiKey: primary.apiKey,
    baseUrl: primary.baseUrl,
    accountId: primary.accountId,
    allowInsecureUrl: primary.allowInsecureUrl,
    maxTokensParam: primary.maxTokensParam,
    providerConfigs,
    fallbackOrder: providerConfigs.slice(1).map((p) => p.provider),
    fallbackProblems,
    temperature: num(env.AI_TEMPERATURE, 0, 2),
    timeoutMs: int(env.AI_TIMEOUT_MS, 25000, 3000, 60000),
    maxOutputTokens: int(env.AI_MAX_OUTPUT_TOKENS, 600, 50, 4000),
    contextTokens: int(env.AI_CONTEXT_TOKENS, 3000, 500, 32000),
    maxInputChars: int(env.COMPANION_MAX_INPUT_CHARS, 4000, 100, 20000),
    ratePerMin: int(env.COMPANION_RATE_PER_MIN, 12, 1, 120),
    dailyTokenLimit: int(env.AI_DAILY_TOKEN_LIMIT, 50000, 1000, 5000000),
    dailyRequestLimit: int(env.COMPANION_DAILY_REQUESTS, 200, 1, 10000),
    romanticEnabled: flag(env.COMPANION_ROMANTIC_ENABLED),
    problems,
    configured: problems.length === 0,
  };
  return cfg;
}
function publicConfig(cfg) {
  return {
    enabled: cfg.enabled, configured: cfg.configured,
    romantic_enabled: !!cfg.romanticEnabled,
    limits: { max_message_chars: cfg.maxInputChars, per_minute: cfg.ratePerMin, daily_tokens: cfg.dailyTokenLimit, daily_requests: cfg.dailyRequestLimit },
  };
}
module.exports = { readConfig, publicConfig, PROVIDERS };
