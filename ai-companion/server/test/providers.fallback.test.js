'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { readConfig } = require('../config');
const { createProviderPool, generateWithFallback } = require('../providers/registry');
const { ProviderError } = require('../errors');

test('fallback configuration only includes providers explicitly listed and fully configured', () => {
  const cfg = readConfig({
    AI_PROVIDER: 'gemini', AI_MODEL: 'gemini-primary', AI_GEMINI_API_KEY: 'gemini-secret',
    AI_FALLBACK_ORDER: 'groq,openrouter,ollama,cloudflare',
    AI_GROQ_API_KEY: 'groq-secret', AI_GROQ_MODEL: 'llama-test',
    AI_OPENROUTER_API_KEY: 'router-secret', AI_OPENROUTER_MODEL: 'openrouter/free',
    AI_OLLAMA_MODEL: 'llama3.2', AI_OLLAMA_BASE_URL: 'https://ollama.example.com/v1',
    AI_CLOUDFLARE_API_KEY: 'cf-secret'
  });
  assert.equal(cfg.configured, true);
  assert.deepEqual(cfg.fallbackOrder, ['groq', 'openrouter', 'ollama']);
  assert.ok(cfg.fallbackProblems.some((x) => x.startsWith('cloudflare:')));
  const pool = createProviderPool(cfg, { fetchImpl: async () => { throw new Error('not called'); } });
  assert.deepEqual(pool.map((p) => p.name), ['gemini', 'groq', 'openrouter', 'ollama']);
});

test('fallback uses the next configured provider for safe provider failures and records its identity', async () => {
  let primaryCalls = 0, backupCalls = 0;
  const providers = [
    { name: 'fallback-test-primary', model: 'primary-model', generate: async () => { primaryCalls++; throw new ProviderError('auth', 'bad key'); } },
    { name: 'fallback-test-backup', model: 'backup-model', generate: async () => { backupCalls++; return { text: 'backup answer', inputTokens: 3, outputTokens: 2 }; } }
  ];
  const out = await generateWithFallback(providers, { messages: [] }, { timeoutMs: 5000 });
  assert.equal(out.text, 'backup answer');
  assert.equal(out.providerName, 'fallback-test-backup');
  assert.equal(out.model, 'backup-model');
  assert.equal(primaryCalls, 1);
  assert.equal(backupCalls, 1);
});

test('fallback does not resend after an ambiguous network failure or timeout', async () => {
  let backupCalls = 0;
  const providers = [
    { name: 'fallback-test-network', generate: async () => { throw new ProviderError('network', 'connection lost', { retryable: false }); } },
    { name: 'fallback-test-network-backup', generate: async () => { backupCalls++; return { text: 'must not run' }; } }
  ];
  await assert.rejects(generateWithFallback(providers, { messages: [] }, { timeoutMs: 5000 }), (e) => e.code === 'network');
  assert.equal(backupCalls, 0);
});
