'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { readConfig } = require('../config');
const { createProvider } = require('../providers/registry');

const response = (body, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  headers: { get: () => null },
  text: async () => JSON.stringify(body),
});

test('Gemini config accepts a provider-specific key without exposing it in diagnostics', () => {
  const cfg = readConfig({ COMPANION_ENABLED: 'true', AI_PROVIDER: 'gemini', AI_MODEL: 'gemini-2.5-flash', AI_GEMINI_API_KEY: 'private-gemini-key' });
  assert.equal(cfg.configured, true);
  assert.equal(cfg.apiKey, 'private-gemini-key');
  assert.doesNotMatch(JSON.stringify(cfg.problems), /private-gemini-key/);
});

test('Groq config accepts a provider-specific key and defaults to Groq API', () => {
  const cfg = readConfig({ COMPANION_ENABLED: 'true', AI_PROVIDER: 'groq', AI_MODEL: 'llama-3.3-70b-versatile', AI_GROQ_API_KEY: 'private-groq-key' });
  assert.equal(cfg.configured, true);
  const provider = createProvider(cfg, { fetchImpl: async () => response({ choices: [{ message: { content: 'hello' }, finish_reason: 'stop' }], usage: { prompt_tokens: 4, completion_tokens: 2 } }) });
  assert.equal(provider.name, 'groq');
});

test('Gemini adapter sends the key in a header and normalizes text and usage', async () => {
  let seen;
  const provider = createProvider({ provider: 'gemini', apiKey: 'secret', model: 'gemini-test' }, {
    fetchImpl: async (url, options) => {
      seen = { url, options };
      return response({ candidates: [{ content: { parts: [{ text: 'Hello ' }, { text: 'from Gemini' }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 9, candidatesTokenCount: 5 } });
    },
  });
  const out = await provider.generate({ system: 'Be helpful', messages: [{ role: 'user', content: 'Hi' }], maxOutputTokens: 80 });
  assert.equal(out.text, 'Hello from Gemini');
  assert.equal(out.inputTokens, 9);
  assert.equal(out.outputTokens, 5);
  assert.match(seen.url, /models\/gemini-test:generateContent$/);
  assert.equal(seen.options.headers['x-goog-api-key'], 'secret');
  assert.doesNotMatch(seen.url, /secret/);
  const body = JSON.parse(seen.options.body);
  assert.equal(body.contents[0].role, 'user');
  assert.equal(body.systemInstruction.parts[0].text, 'Be helpful');
});

test('Gemini errors retain only a safe machine code, not the provider message', async () => {
  const provider = createProvider({ provider: 'gemini', apiKey: 'secret', model: 'gemini-test' }, {
    fetchImpl: async () => response({ error: { code: 404, status: 'NOT_FOUND', message: 'private request text must never be logged' } }, 404),
  });
  await assert.rejects(
    provider.generate({ system: 'SYS', messages: [{ role: 'user', content: 'private request text' }], maxOutputTokens: 40 }),
    (error) => {
      assert.equal(error.code, 'bad_request');
      assert.equal(error.status, 404);
      assert.equal(error.detail, 'NOT_FOUND');
      assert.doesNotMatch(error.detail, /private request text/);
      return true;
    },
  );
});

test('Groq adapter uses its own OpenAI-compatible endpoint and bearer header', async () => {
  let seen;
  const provider = createProvider({ provider: 'groq', apiKey: 'groq-secret', model: 'llama-test' }, {
    fetchImpl: async (url, options) => {
      seen = { url, options };
      return response({ choices: [{ message: { content: 'Groq reply' }, finish_reason: 'stop' }], usage: { prompt_tokens: 6, completion_tokens: 3 } });
    },
  });
  const out = await provider.generate({ system: 'SYS', messages: [{ role: 'user', content: 'Hi' }], maxOutputTokens: 40 });
  assert.equal(out.text, 'Groq reply');
  assert.equal(out.inputTokens, 6);
  assert.equal(seen.url, 'https://api.groq.com/openai/v1/chat/completions');
  assert.equal(seen.options.headers.authorization, 'Bearer groq-secret');
});
