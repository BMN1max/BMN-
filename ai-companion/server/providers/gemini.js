'use strict';
/* Native Google Gemini generateContent adapter. The API key is sent only in the x-goog-api-key header. */
const { ProviderError } = require('../errors');
const { postJson, requireHttps } = require('./registry');
const { estimateTokens } = require('../prompt');

function create({ apiKey, model, baseUrl, fetchImpl = globalThis.fetch, allowInsecureUrl = false }) {
  if (!apiKey) throw new Error('An API key is required.');
  if (!model) throw new Error('A model name is required.');
  if (typeof fetchImpl !== 'function') throw new Error('fetch is not available (Node 18+ required).');
  const base = requireHttps(baseUrl || 'https://generativelanguage.googleapis.com/v1beta', allowInsecureUrl);
  return {
    name: 'gemini',
    async generate({ system, messages, maxOutputTokens, temperature, signal }) {
      const contents = messages.map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.content }],
      }));
      const body = {
        systemInstruction: { parts: [{ text: system }] },
        contents,
        generationConfig: { maxOutputTokens },
      };
      if (typeof temperature === 'number') body.generationConfig.temperature = temperature;
      const json = await postJson(
        fetchImpl,
        `${base}/models/${encodeURIComponent(model)}:generateContent`,
        { 'x-goog-api-key': apiKey },
        body,
        signal
      );
      const parts = json.candidates && json.candidates[0] && json.candidates[0].content && json.candidates[0].content.parts;
      const text = Array.isArray(parts) ? parts.filter((p) => p && typeof p.text === 'string').map((p) => p.text).join('') : '';
      if (!text) throw new ProviderError('bad_response', 'The AI provider returned an unusable answer.');
      const usage = json.usageMetadata || {};
      const have = Number.isFinite(usage.promptTokenCount) && Number.isFinite(usage.candidatesTokenCount);
      return {
        text,
        inputTokens: have ? usage.promptTokenCount : estimateTokens(system + messages.map((m) => m.content).join('')),
        outputTokens: have ? usage.candidatesTokenCount : estimateTokens(text),
        finishReason: String((json.candidates[0] && json.candidates[0].finishReason) || ''),
        estimated: !have,
      };
    },
  };
}

module.exports = { create };
