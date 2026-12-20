'use strict';
/* Native Google Gemini generateContent adapter. The API key is sent only in the x-goog-api-key header. */
const { ProviderError } = require('../errors');
const { estimateTokens } = require('../prompt');

function requireHttps(baseUrl, allowInsecure) {
  let u;
  try { u = new URL(baseUrl); } catch (_) { throw new Error('Gemini API base URL is invalid.'); }
  if (u.protocol !== 'https:' && !allowInsecure) throw new Error('Gemini API base URL must use https.');
  if (u.username || u.password) throw new Error('Gemini API base URL must not contain credentials.');
  return baseUrl.replace(/\/+$/, '');
}

async function postGeminiJson(fetchImpl, url, apiKey, body, signal) {
  let res, raw;
  try {
    res = await fetchImpl(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify(body),
      signal,
    });
    raw = await res.text();
  } catch (e) {
    if (e && e.name === 'AbortError') throw new ProviderError('timeout', 'The AI provider did not answer in time.');
    throw new ProviderError('network', 'The AI provider could not be reached.', { retryable: false });
  }
  let json = null;
  try { json = raw ? JSON.parse(raw) : null; } catch (_) {}
  if (!res.ok) {
    const status = res.status;
    // Keep only Google's short machine-readable status/code. Never log its message:
    // provider error messages can contain request details.
    const error = json && json.error && typeof json.error === 'object' ? json.error : {};
    const detail = String(error.status || error.code || error.reason || '')
      .replace(/[^A-Za-z0-9_.-]/g, '')
      .slice(0, 60);
    const retryHeader = res.headers && res.headers.get && res.headers.get('retry-after');
    const retrySeconds = Number(retryHeader);
    const retryAfterMs = Number.isFinite(retrySeconds) && retrySeconds > 0
      ? Math.min(retrySeconds, 10) * 1000 : 0;
    if (status === 401 || status === 403) throw new ProviderError('auth', 'The AI provider rejected our credentials.', { status, detail });
    if (status === 429) throw new ProviderError('rate_limited', 'The AI provider is busy.', { status, retryable: true, retryAfterMs, detail });
    if (status >= 500) throw new ProviderError('unavailable', 'The AI provider is having problems.', { status, retryable: true, retryAfterMs, detail });
    throw new ProviderError('bad_request', 'The AI provider refused the request.', { status, detail });
  }
  if (!json || typeof json !== 'object') throw new ProviderError('bad_response', 'The AI provider returned an unusable answer.', { status: res.status });
  return json;
}

function create({ apiKey, model, baseUrl, fetchImpl = globalThis.fetch, allowInsecureUrl = false }) {
  if (!apiKey) throw new Error('An API key is required.');
  if (!model) throw new Error('A model name is required.');
  if (typeof fetchImpl !== 'function') throw new Error('fetch is not available (Node 18+ required).');
  const base = requireHttps(baseUrl || 'https://generativelanguage.googleapis.com/v1beta', allowInsecureUrl);
  return {
    name: 'gemini',
    async generate({ system, messages, maxOutputTokens, temperature, webSearch = false, signal }) {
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
      // Google Search grounding is requested only for messages classified as needing current information.
      // Gemini returns grounding metadata; we turn those verified web results into readable source links below.
      if (webSearch) body.tools = [{ google_search: {} }];
      const json = await postGeminiJson(fetchImpl, `${base}/models/${encodeURIComponent(model)}:generateContent`, apiKey, body, signal);
      const parts = json.candidates && json.candidates[0] && json.candidates[0].content && json.candidates[0].content.parts;
      let text = Array.isArray(parts) ? parts.filter((p) => p && typeof p.text === 'string').map((p) => p.text).join('') : '';
      if (!text) throw new ProviderError('bad_response', 'The AI provider returned an unusable answer.');
      const grounding = json.candidates[0] && json.candidates[0].groundingMetadata;
      const chunks = grounding && Array.isArray(grounding.groundingChunks) ? grounding.groundingChunks : [];
      const sources = [];
      const seen = new Set();
      for (const chunk of chunks) {
        const web = chunk && chunk.web;
        const uri = web && typeof web.uri === 'string' ? web.uri : '';
        const title = web && typeof web.title === 'string' ? web.title.trim() : '';
        if (!uri || !/^https?:\\/\\//i.test(uri) || seen.has(uri)) continue;
        seen.add(uri);
        sources.push({ title: title || new URL(uri).hostname, uri });
        if (sources.length >= 6) break;
      }
      if (sources.length) text += '\\n\\nSources\\n' + sources.map((source, i) => '[' + (i + 1) + '] ' + source.title + ' — ' + source.uri).join('\\n');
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
