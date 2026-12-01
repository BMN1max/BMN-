'use strict';
/* Conversation service: the whole path of one chat turn.
   switch check -> per-member rate limit -> one-at-a-time lock -> daily allowance -> history -> prompt -> provider (timeout, one retry)
   -> charge real usage -> save the pair of messages -> reply.
   Failure rules: if the provider fails, nothing is saved and nothing is charged (the member can simply retry). If the provider
   succeeded but saving failed, the usage is still charged (the tokens were spent) and the member sees an error.
   Logging: codes and counts only. Message text is never written to logs. */
const { CompanionError, ProviderError, StorageError } = require('./errors');
const { buildSystemPrompt, selectContext } = require('./prompt');
const { generateWithRetry } = require('./providers/registry');

const MAX_REPLY_CHARS = 8000;

function createConversationService({ cfg, store, provider, usage, limiter, log = console, now = () => new Date(), sleep }) {
  const warn = (...a) => { try { log.warn ? log.warn(...a) : log.log && log.log(...a); } catch (_) { /* logging must never break a request */ } };

  function fromProvider(e) {
    if (e instanceof CompanionError) return e;
    if (e instanceof ProviderError) {
      warn('[companion] provider error', { code: e.code, status: e.status, detail: e.detail });
      if (e.code === 'timeout') return new CompanionError('timeout', 504, 'The companion took too long to answer. Please try again.');
      if (e.code === 'rate_limited') return new CompanionError('busy', 503, 'The companion is very busy right now. Please try again in a moment.', { retryAfterSec: 10 });
      if (e.code === 'auth' || e.code === 'bad_request') return new CompanionError('unavailable', 503, 'The companion is temporarily unavailable.');   // our configuration problem; the owner sees it in the logs
      return new CompanionError('provider_error', 502, 'The companion could not answer right now. Please try again.');
    }
    return fromStorage(e);
  }
  function fromStorage(e) {
    if (e instanceof CompanionError) return e;
    if (e instanceof StorageError) {
      warn('[companion] storage error', { code: e.code });
      return e.code === 'storage_not_ready'
        ? new CompanionError('not_ready', 503, 'The companion is not available yet.')
        : new CompanionError('storage_error', 500, 'Something went wrong. Please try again.');
    }
    warn('[companion] unexpected error', { name: e && e.name });
    return new CompanionError('server_error', 500, 'Something went wrong. Please try again.');
  }
  function requireReady() {
    if (!cfg.enabled) throw new CompanionError('disabled', 503, 'The companion is not available yet.');
    if (!cfg.configured || !provider) throw new CompanionError('not_configured', 503, 'The companion is not available yet.');
  }

  return {
    async reply(userId, { message, persona }) {
      requireReady();
      const rl = limiter.take(userId);
      if (!rl.ok) throw new CompanionError('rate_limited', 429, 'You are sending messages too fast. Wait a moment and try again.', { retryAfterSec: rl.retryAfterSec });
      if (!limiter.acquire(userId)) throw new CompanionError('busy', 409, 'Your companion is still answering your last message.');
      try {
        await usage.check(userId);
        const history = await store.getHistory(userId, 40);
        const date = now();
        const { system, effective } = buildSystemPrompt({ persona, memories: [], summary: '', now: date, cfg });
        const turns = selectContext(history, message, cfg.contextTokens);
        const out = await generateWithRetry(provider, { system, messages: turns, maxOutputTokens: cfg.maxOutputTokens, temperature: cfg.temperature }, { timeoutMs: cfg.timeoutMs, sleep });
        const text = out.text.replace(/\u0000/g, '').trim().slice(0, MAX_REPLY_CHARS);
        if (!text) throw new ProviderError('bad_response', 'The AI provider returned an empty answer.');
        try { await usage.record(userId, out); } catch (e) { warn('[companion] could not record usage', { code: e && e.code }); }
        const saved = await store.appendPair(userId, message, text, { provider: provider.name, model: cfg.model, input_tokens: out.inputTokens, output_tokens: out.outputTokens, finish_reason: out.finishReason || '', estimated: !!out.estimated });
        let snap = null;
        try { snap = await usage.snapshot(userId); } catch (_) { /* the reply matters more than the counter */ }
        return { user_message: saved.user, message: saved.assistant, truncated: out.finishReason === 'length' || out.finishReason === 'max_tokens', usage: snap, persona: effective };
      } catch (e) {
        throw fromProvider(e);
      } finally {
        limiter.release(userId);
      }
    },

    async history(userId, { limit, before }) {
      try { return await store.listPage(userId, { limit, before }); } catch (e) { throw fromStorage(e); }
    },

    async status(userId) {
      try { return await usage.snapshot(userId); } catch (e) { throw fromStorage(e); }
    },
  };
}

module.exports = { createConversationService };
