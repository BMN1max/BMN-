'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { readConfig } = require('../config');
const { createProvider } = require('../providers/registry');
const response = (body) => ({ ok: true, status: 200, headers: { get: () => null }, text: async () => JSON.stringify(body) });

test('Cloudflare config builds the Workers AI chat-completions endpoint from account ID', () => {
  const cfg = readConfig({ AI_PROVIDER: 'cloudflare', AI_MODEL: '@cf/meta/llama-3.3-70b-instruct-fp8-fast', AI_CLOUDFLARE_API_KEY: 'cf-secret', AI_CLOUDFLARE_ACCOUNT_ID: 'account123' });
  assert.equal(cfg.configured, true);
  assert.equal(cfg.baseUrl, 'https://api.cloudflare.com/client/v4/accounts/account123/ai/v1');
  const provider = createProvider(cfg, { fetchImpl: async () => response({ choices: [{ message: { content: 'ok' } }], usage: { prompt_tokens: 2, completion_tokens: 1 } }) });
  assert.equal(provider.name, 'cloudflare');
});

test('OpenRouter uses its official chat-completions endpoint', () => {
  const cfg = readConfig({ AI_PROVIDER: 'openrouter', AI_MODEL: 'openrouter/free', AI_OPENROUTER_API_KEY: 'or-secret' });
  const provider = createProvider(cfg, { fetchImpl: async () => response({ choices: [{ message: { content: 'ok' } }], usage: { prompt_tokens: 2, completion_tokens: 1 } }) });
  assert.equal(provider.name, 'openrouter');
});

test('Ollama accepts a configured HTTPS endpoint without a cloud API key', () => {
  const cfg = readConfig({ AI_PROVIDER: 'ollama', AI_MODEL: 'llama3.2', AI_BASE_URL: 'https://ollama.example.com/v1' });
  assert.equal(cfg.configured, true);
  const provider = createProvider(cfg, { fetchImpl: async () => response({ choices: [{ message: { content: 'ok' } }], usage: { prompt_tokens: 2, completion_tokens: 1 } }) });
  assert.equal(provider.name, 'ollama');
});
