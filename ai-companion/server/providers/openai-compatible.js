'use strict';
/* Adapter for providers that implement the "chat completions" HTTP shape (POST {baseUrl}/chat/completions, Bearer key).
   Serves AI_PROVIDER=openai and AI_PROVIDER=openai-compatible (any other host that copies that shape; set AI_BASE_URL).
   NOT yet exercised against a real provider: it is tested here only against a local stand-in server. */
const { ProviderError } = require('../errors');
const { postJson, requireHttps } = require('./registry');
const { estimateTokens } = require('../prompt');

function create({ apiKey, model, baseUrl, name = 'openai-compatible', maxTokensParam = 'max_tokens', fetchImpl = globalThis.fetch, allowInsecureUrl = false, requireApiKey = true }) {
  if (requireApiKey && !apiKey) throw new Error('An API key is required.');
  if (!model) throw new Error('A model name is required.');
  if (typeof fetchImpl !== 'function') throw new Error('fetch is not available (Node 18+ required).');
  const base = requireHttps(baseUrl, allowInsecureUrl);
  return {
    name,
    async generate({ system, messages, maxOutputTokens, temperature, signal }) {
      const body = { model, messages: [{ role: 'system', content: system }, ...messages], [maxTokensParam]: maxOutputTokens };
      if (typeof temperature === 'number') body.temperature = temperature;
      const headers = apiKey ? { authorization: `Bearer ${apiKey}` } : {};
      const json = await postJson(fetchImpl, `${base}/chat/completions`, headers, body, signal);
      const choice = Array.isArray(json.choices) ? json.choices[0] : null;
      const text = choice && choice.message && typeof choice.message.content === 'string' ? choice.message.content : null;
      if (text === null) throw new ProviderError('bad_response', 'The AI provider returned an unusable answer.');
      const u = json.usage || {};
      const have = Number.isFinite(u.prompt_tokens) && Number.isFinite(u.completion_tokens);
      return {
        text,
        inputTokens: have ? u.prompt_tokens : estimateTokens(system + messages.map((m) => m.content).join('')),
        outputTokens: have ? u.completion_tokens : estimateTokens(text),
        finishReason: String((choice && choice.finish_reason) || ''),
        estimated: !have,
      };
    },
  };
}

module.exports = { create };
