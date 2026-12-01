'use strict';
/* Adapter for the Anthropic Messages API (POST {baseUrl}/messages, x-api-key + anthropic-version headers).
   NOT yet exercised against the real service: it is tested here only against a local stand-in server. */
const { ProviderError } = require('../errors');
const { postJson, requireHttps } = require('./registry');
const { estimateTokens } = require('../prompt');

function create({ apiKey, model, baseUrl, name = 'anthropic', fetchImpl = globalThis.fetch, allowInsecureUrl = false }) {
  if (!apiKey) throw new Error('An API key is required.');
  if (!model) throw new Error('A model name is required.');
  if (typeof fetchImpl !== 'function') throw new Error('fetch is not available (Node 18+ required).');
  const base = requireHttps(baseUrl || 'https://api.anthropic.com/v1', allowInsecureUrl);
  return {
    name,
    async generate({ system, messages, maxOutputTokens, temperature, signal }) {
      const body = { model, max_tokens: maxOutputTokens, system, messages };
      if (typeof temperature === 'number') body.temperature = Math.min(1, temperature);   // this API accepts 0 to 1
      const json = await postJson(fetchImpl, `${base}/messages`, { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' }, body, signal);
      const blocks = Array.isArray(json.content) ? json.content.filter((b) => b && b.type === 'text' && typeof b.text === 'string') : [];
      if (!blocks.length) throw new ProviderError('bad_response', 'The AI provider returned an unusable answer.');
      const text = blocks.map((b) => b.text).join('');
      const u = json.usage || {};
      const have = Number.isFinite(u.input_tokens) && Number.isFinite(u.output_tokens);
      return {
        text,
        inputTokens: have ? u.input_tokens : estimateTokens(system + messages.map((m) => m.content).join('')),
        outputTokens: have ? u.output_tokens : estimateTokens(text),
        finishReason: String(json.stop_reason || ''),
        estimated: !have,
      };
    },
  };
}

module.exports = { create };
