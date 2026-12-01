'use strict';
/* Limits.
   - createRateLimiter: sliding one-minute window per member, plus a one-request-at-a-time lock per member. In memory, so it is
     per server instance (fine for one Render instance; the daily limits below are shared because they live in the database).
   - createUsageService: daily request and token allowance per member (UTC day), stored through the store.
   A member is checked BEFORE the provider is called (usage so far must be under the limit) and charged AFTER with the provider's real
   token counts, so one reply can overshoot the daily token limit by at most one request. */
const { CompanionError } = require('./errors');

function createRateLimiter({ perMin, now = Date.now }) {
  const hits = new Map();
  const busy = new Set();
  return {
    take(userId) {
      const t = now();
      const arr = (hits.get(userId) || []).filter((x) => t - x < 60000);
      if (arr.length >= perMin) {
        hits.set(userId, arr);
        return { ok: false, retryAfterSec: Math.max(1, Math.ceil((60000 - (t - arr[0])) / 1000)) };
      }
      arr.push(t);
      hits.set(userId, arr);
      if (hits.size > 5000) for (const [k, v] of hits) if (!v.length || t - v[v.length - 1] >= 60000) hits.delete(k);   // keep memory bounded
      return { ok: true };
    },
    acquire(userId) { if (busy.has(userId)) return false; busy.add(userId); return true; },
    release(userId) { busy.delete(userId); },
  };
}

function createUsageService({ store, cfg, now = Date.now }) {
  const dayOf = (t) => new Date(t).toISOString().slice(0, 10);
  const resetsAt = (t) => { const d = new Date(t); return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1)).toISOString(); };
  async function snapshot(userId) {
    const t = now();
    const u = await store.getUsage(userId, dayOf(t));
    return { day: dayOf(t), tokens_used: u.tokens, token_limit: cfg.dailyTokenLimit, requests_used: u.requests, request_limit: cfg.dailyRequestLimit, resets_at: resetsAt(t) };
  }
  return {
    snapshot,
    async check(userId) {
      const s = await snapshot(userId);
      if (s.requests_used >= s.request_limit || s.tokens_used >= s.token_limit) {
        throw new CompanionError('daily_limit', 429, "You've reached today's chat limit. It resets at midnight UTC.", { resetsAt: s.resets_at, retryAfterSec: Math.max(1, Math.ceil((Date.parse(s.resets_at) - now()) / 1000)) });
      }
      return s;
    },
    async record(userId, { inputTokens, outputTokens }) {
      await store.addUsage(userId, dayOf(now()), { inputTokens: Math.max(0, Math.floor(inputTokens || 0)), outputTokens: Math.max(0, Math.floor(outputTokens || 0)) });
    },
  };
}

module.exports = { createRateLimiter, createUsageService };
