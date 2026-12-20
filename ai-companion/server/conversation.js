'use strict';
/* Conversation service: the whole path of one chat turn.
   switch check -> per-member rate limit -> one-at-a-time lock -> daily allowance -> history -> prompt -> provider (timeout, one retry)
   -> charge real usage -> save the pair of messages -> reply.
   Failure rules: if the provider fails, nothing is saved and nothing is charged (the member can simply retry). If the provider
   succeeded but saving failed, the usage is still charged (the tokens were spent) and the member sees an error.
   Logging: codes and counts only. Message text is never written to logs. */
const { CompanionError, ProviderError, StorageError } = require('./errors');
const { buildSystemPrompt, selectContext } = require('./prompt');
const { sanitizePersona } = require('./validate');
const { generateWithFallback } = require('./providers/registry');

const MAX_REPLY_CHARS = 8000;

// Ask Gemini's Google Search grounding only for requests that clearly need live web information.
// Other providers continue to answer normally and are never told that a search happened.
function needsWebSearch(message) {
  const m = String(message || '').toLowerCase();
  return /\b(search (the )?web|search online|look (it|this|that) up|look online|google it|find (the )?(latest|current|recent)|latest news|current news|today'?s news|right now|currently|as of today|latest (price|version|release|update|results|score|forecast)|current (price|version|exchange rate|weather|forecast|law|policy)|what happened today|who won today|this week'?s news)\b/.test(m);
}
// A chat is titled with the first words of its first message (the member's own text, trimmed); no AI call is spent on titles.
const titleFrom = (m) => { const t = String(m || '').replace(/\s+/g, ' ').trim(); return (t.length > 48 ? t.slice(0, 47).trimEnd() + '…' : t) || 'New chat'; };

function createConversationService({ cfg, store, provider, usage, limiter, eligibility = null, log = console, now = () => new Date(), sleep }) {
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
    if (!cfg.configured || !(Array.isArray(provider) ? provider.length : provider)) throw new CompanionError('not_configured', 503, 'The companion is not available yet.');
  }

  return {
    async reply(userId, { message, persona, conversationId = null }) {
      requireReady();
      const rl = limiter.take(userId);
      if (!rl.ok) throw new CompanionError('rate_limited', 429, 'You are sending messages too fast. Wait a moment and try again.', { retryAfterSec: rl.retryAfterSec });
      if (!limiter.acquire(userId)) throw new CompanionError('busy', 409, 'Your companion is still answering your last message.');
      try {
        await usage.check(userId);
        let conv = null;
        if (conversationId) {
          conv = await store.getConversation(userId, conversationId);
          if (!conv) throw new CompanionError('not_found', 404, 'That chat was not found.');
        }
        else await store.listConversations(userId, { limit: 1 });   // fails fast with "not ready" BEFORE any provider call if the storage is missing, so no tokens are spent for a reply that cannot be saved
        const history = conv ? await store.getHistory(userId, 40, conv.id) : [];
        const chosen = persona || (await store.getProfile(userId).catch(() => null)) || sanitizePersona({});
        const date = now();
        const memberAge = typeof store.getMemberAge === 'function' ? await store.getMemberAge(userId) : null;\n        const { system, effective } = buildSystemPrompt({ persona: sanitizePersona(chosen), memories: [], summary: '', now: date, cfg, memberAge });
        const turns = selectContext(history, message, cfg.contextTokens);
        const out = await generateWithFallback(provider, { system, messages: turns, maxOutputTokens: cfg.maxOutputTokens, temperature: cfg.temperature, webSearch: needsWebSearch(message) }, { timeoutMs: cfg.timeoutMs, sleep });
        const text = out.text.replace(/\u0000/g, '').trim().slice(0, MAX_REPLY_CHARS);
        if (!text) throw new ProviderError('bad_response', 'The AI provider returned an empty answer.');
        try { await usage.record(userId, out); } catch (e) { warn('[companion] could not record usage', { code: e && e.code }); }
        if (eligibility) await eligibility.require(userId);   // revoked while the provider was answering: the reply is dropped (tokens were spent, so they stay charged)
        if (!conv) conv = await store.createConversation(userId, titleFrom(message));
        const saved = await store.appendPair(userId, message, text, { provider: out.providerName || (Array.isArray(provider) ? provider[0].name : provider.name), model: out.model || cfg.model, input_tokens: out.inputTokens, output_tokens: out.outputTokens, finish_reason: out.finishReason || '', estimated: !!out.estimated }, conv.id);
        let snap = null;
        try { snap = await usage.snapshot(userId); } catch (_) { /* the reply matters more than the counter */ }
        return { conversation: { ...conv, updated_at: saved.assistant && saved.assistant.created_at ? saved.assistant.created_at : conv.updated_at }, user_message: saved.user, message: saved.assistant, truncated: out.finishReason === 'length' || out.finishReason === 'max_tokens', usage: snap, persona: effective };
      } catch (e) {
        throw fromProvider(e);
      } finally {
        limiter.release(userId);
      }
    },

    async history(userId, { limit, before, conversationId = null }) {
      try {
        if (conversationId && !(await store.getConversation(userId, conversationId))) throw new CompanionError('not_found', 404, 'That chat was not found.');
        return await store.listPage(userId, { limit, before, conversationId });
      } catch (e) { throw fromStorage(e); }
    },

    async conversations(userId, { limit, before }) {
      try { return await store.listConversations(userId, { limit, before }); } catch (e) { throw fromStorage(e); }
    },

    async removeConversation(userId, id) {
      try { if (!(await store.deleteConversation(userId, id))) throw new CompanionError('not_found', 404, 'That chat was not found.'); return true; } catch (e) { throw fromStorage(e); }
    },

    async getProfile(userId) {
      try { return await store.getProfile(userId); } catch (e) { throw fromStorage(e); }
    },

    async saveProfile(userId, persona) {
      if (!cfg.enabled) throw new CompanionError('disabled', 503, 'The companion is not available yet.');
      try { return await store.saveProfile(userId, persona); } catch (e) { throw fromStorage(e); }
    },

    async status(userId) {
      try { return await usage.snapshot(userId); } catch (e) { throw fromStorage(e); }
    },
  };
}

module.exports = { createConversationService, needsWebSearch };
