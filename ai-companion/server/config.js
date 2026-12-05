'use strict';
/* AI Companion settings, read from environment variables (Render). Nothing is assumed: with no variables set the module answers
   "not available" and never calls a provider. Messages and logs name variables only, never their values. */
const trim = (v) => String(v == null ? '' : v).trim();
const int = (v, d, min, max) => { const n = Number(trim(v)); return trim(v) && Number.isFinite(n) ? Math.min(max, Math.max(min, Math.floor(n))) : d; };
const num = (v, min, max) => { const s = trim(v); if (!s) return undefined; const n = Number(s); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : undefined; };
const flag = (v) => trim(v).toLowerCase() === 'true';

const PROVIDERS = ['openai', 'openai-compatible', 'anthropic'];

function readConfig(env = process.env, { allowMock = false } = {}) {
  const provider = trim(env.AI_PROVIDER).toLowerCase();
  const cfg = {
    enabled: flag(env.COMPANION_ENABLED),            // master switch (kill switch): off unless explicitly "true"
    provider,
    model: trim(env.AI_MODEL),
    apiKey: trim(env.AI_API_KEY),                    // server-side only; never returned or logged
    baseUrl: trim(env.AI_BASE_URL),                  // optional (openai-compatible requires it); must be https
    temperature: num(env.AI_TEMPERATURE, 0, 2),      // optional; unset = the provider's own default
    timeoutMs: int(env.AI_TIMEOUT_MS, 25000, 3000, 60000),
    maxOutputTokens: int(env.AI_MAX_OUTPUT_TOKENS, 600, 50, 4000),
    contextTokens: int(env.AI_CONTEXT_TOKENS, 3000, 500, 32000),
    maxInputChars: int(env.COMPANION_MAX_INPUT_CHARS, 4000, 100, 20000),
    ratePerMin: int(env.COMPANION_RATE_PER_MIN, 12, 1, 120),
    dailyTokenLimit: int(env.AI_DAILY_TOKEN_LIMIT, 50000, 1000, 5000000),
    dailyRequestLimit: int(env.COMPANION_DAILY_REQUESTS, 200, 1, 10000),
    // Optional. Unset keeps the adapter's default ('max_tokens' for openai-compatible, 'max_completion_tokens' for openai). Groq documents
    // max_completion_tokens as current and max_tokens as deprecated; set AI_MAX_TOKENS_PARAM=max_completion_tokens to use the newer name.
    maxTokensParam: ['max_tokens', 'max_completion_tokens'].includes(trim(env.AI_MAX_TOKENS_PARAM)) ? trim(env.AI_MAX_TOKENS_PARAM) : '',
    romanticEnabled: flag(env.COMPANION_ROMANTIC_ENABLED),   // affectionate partner-style personas stay OFF unless the owner enables them
  };
  const problems = [];
  if (!provider) problems.push('AI_PROVIDER is not set');
  else if (!PROVIDERS.includes(provider) && !(allowMock && provider === 'mock')) problems.push('AI_PROVIDER is not a supported provider');
  if (!cfg.model) problems.push('AI_MODEL is not set');
  if (provider !== 'mock' && !cfg.apiKey) problems.push('AI_API_KEY is not set');
  if (provider === 'openai-compatible' && !cfg.baseUrl) problems.push('AI_BASE_URL is required for openai-compatible');
  cfg.problems = problems;
  cfg.configured = problems.length === 0;
  return cfg;
}

// What the browser may learn about the setup: limits only. No provider, model, key or problem list.
function publicConfig(cfg) {
  return {
    enabled: cfg.enabled, configured: cfg.configured,
    romantic_enabled: !!cfg.romanticEnabled,
    limits: { max_message_chars: cfg.maxInputChars, per_minute: cfg.ratePerMin, daily_tokens: cfg.dailyTokenLimit, daily_requests: cfg.dailyRequestLimit },
  };
}

module.exports = { readConfig, publicConfig, PROVIDERS };
