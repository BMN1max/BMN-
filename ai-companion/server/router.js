'use strict';
/* HTTP layer. Mounted by server.js at /api/companion.
     GET  /status    configuration state (limits only) and today's usage
     GET  /history   the member's own messages (?limit=1..100&before=<ISO time>)
     GET  /conversations   the member's chats, newest first (?limit&before)
     DELETE /conversations/:id   delete one chat and its messages
     GET  /profile, PUT /profile   the member's saved companion preferences ({ persona })
     POST /chat      { message, conversation_id?, persona? } -> the companion's reply (no conversation_id starts a new chat)
     POST /owner/provider-test      OWNER ONLY: one tiny provider request; reports success/failure category and latency only
     GET  /owner/eligibility        OWNER ONLY: who is verified / revoked
     POST /owner/eligibility        OWNER ONLY: { action: "verify"|"revoke", username | user_id, reference }
   Every route requires a signed-in member (the existing requireUser: Supabase access token in the Authorization header). The member id comes
   from the verified token, never from the request body or URL, so one member cannot read or write another member's conversation.
   Every member route ALSO requires server-verified 18+ eligibility (eligibility.js), checked on each request: no record = denied.
   GET /status is the one exception: it answers any signed-in member, but an ineligible member learns only enabled/eligible/owner.
   The handlers are plain functions (no Express objects) so they can be tested without Express. */
const { CompanionError } = require('./errors');
const { parseChatBody, parseHistoryQuery, parseConversationsQuery, parseProfileBody, parseEligibilityBody, parseId } = require('./validate');
const { runProviderTest } = require('./provider-check');
const { StorageError } = require('./errors');
const { publicConfig } = require('./config');

function createHandlers({ service, cfg, eligibility, store, getProvider, boardAi = null, log = console }) {
  const lastTest = { at: 0 };
  const storageFail = (e) => {
    if (e instanceof StorageError) {
      if (e.code === 'forbidden') return new CompanionError('forbidden', 403, 'This is only available to the BMN owner.');
      if (e.code === 'invalid') return new CompanionError('invalid_request', 400, 'That request was not valid. Check the member and the reference.');
      if (e.code === 'storage_not_ready') return new CompanionError('not_ready', 503, 'Eligibility storage is not set up yet (the C3 SQL has not been applied).');
    }
    return new CompanionError('storage_error', 500, 'Something went wrong. Please try again.');
  };
  return {
    async status(userId) {
      const [eligible, owner] = await Promise.all([eligibility.isEligible(userId), eligibility.isOwner(userId)]);
      if (!eligible) return { status: 200, body: { enabled: !!cfg.enabled, eligible: false, owner } };
      const body = { ...publicConfig(cfg), eligible: true, owner, usage: null };
      if (cfg.enabled && cfg.configured) { try { body.usage = await service.status(userId); } catch (_) { body.usage = null; } }
      return { status: 200, body };
    },
    // ---- owner only (the caller has already passed eligibility.requireOwner)
    async providerTest(userId) {
      const t = Date.now();
      if (t - lastTest.at < 10000) throw new CompanionError('rate_limited', 429, 'Wait a few seconds between provider tests.', { retryAfterSec: Math.ceil((10000 - (t - lastTest.at)) / 1000) });
      lastTest.at = t;
      const r = await runProviderTest({ cfg, getProvider });
      try { log.log && log.log(`[companion] provider test: ${r.ok ? 'ok' : 'failed'} category=${r.category} status=${r.status} latency=${r.latency_ms}ms`); } catch (_) { /* ignore */ }
      return { status: 200, body: r };
    },
    async listEligibility(userId) {
      try { return { status: 200, body: { members: await store.listEligibility(userId, 100) } }; } catch (e) { throw storageFail(e); }
    },
    async setEligibility(userId, rawBody) {
      const q = parseEligibilityBody(rawBody);
      try {
        let target = q.userId;
        if (!target) {
          const found = await store.findMember(userId, q.username);
          if (!found.length) throw new CompanionError('not_found', 404, 'No member with that username.');
          if (found.length > 1) throw new CompanionError('ambiguous', 409, 'More than one member has that username; use user_id.');
          target = found[0].id;
        }
        const status = await store.setEligibility(userId, target, q.action, q.reference);
        try { log.log && log.log(`[companion] eligibility ${q.action} recorded by owner`); } catch (_) { /* ignore */ }
        return { status: 200, body: { user_id: target, status } };
      } catch (e) { if (e instanceof CompanionError) throw e; throw storageFail(e); }
    },
    async boardMention(userId, rawBody) {
      if (!boardAi) throw new CompanionError('not_ready', 503, 'BMN Board AI is not available yet.');
      const id = rawBody && String(rawBody.post_id || '');
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) throw new CompanionError('invalid_request', 400, 'A valid Board post is required.');
      try { return { status: 200, body: await boardAi.mention(userId, id) }; }
      catch (e) { throw new CompanionError('board_ai_error', 400, e.message || 'BMN AI could not reply.'); }
    },
    async boardPublish(userId, rawBody) {
      if (!boardAi) throw new CompanionError('not_ready', 503, 'BMN Board AI is not available yet.');
      const body = String(rawBody && rawBody.body || '').trim();
      if (!body || body.length > 500) throw new CompanionError('invalid_request', 400, 'Write a Board post of 1–500 characters.');
      try { return { status: 200, body: await boardAi.publish(userId, body) }; }
      catch (e) { throw new CompanionError('board_ai_error', 400, e.message || 'BMN AI could not publish.'); }
    },
    async chat(userId, rawBody) {
      const input = parseChatBody(rawBody, cfg);
      const r = await service.reply(userId, input);
      return { status: 200, body: { conversation: r.conversation, message: r.message, user_message: r.user_message, truncated: r.truncated, usage: r.usage, ai: true } };
    },
    async history(userId, rawQuery) {
      const q = parseHistoryQuery(rawQuery);
      const r = await service.history(userId, q);
      return { status: 200, body: { messages: r.messages, has_more: r.hasMore } };
    },
    async conversations(userId, rawQuery) {
      const r = await service.conversations(userId, parseConversationsQuery(rawQuery));
      return { status: 200, body: { conversations: r.conversations, has_more: r.hasMore } };
    },
    async removeConversation(userId, id) {
      await service.removeConversation(userId, parseId(id, 'id'));
      return { status: 200, body: { deleted: true } };
    },
    async getProfile(userId) {
      const persona = await service.getProfile(userId);
      return { status: 200, body: { persona, romantic_available: !!cfg.romanticEnabled } };
    },
    async saveProfile(userId, rawBody) {
      const persona = await service.saveProfile(userId, parseProfileBody(rawBody));
      return { status: 200, body: { persona, romantic_available: !!cfg.romanticEnabled } };
    },
  };
}

function createRouter({ express, requireUser, rateLimit, service, cfg, eligibility, store, getProvider, boardAi = null, log = console }) {
  const router = express.Router();
  const handlers = createHandlers({ service, cfg, eligibility, store, getProvider, boardAi, log });
  // A broad per-address ceiling in front of the per-member limits (the per-member limits live in the conversation service).
  if (rateLimit) router.use(rateLimit({ windowMs: 60000, limit: 120, standardHeaders: true, legacyHeaders: false, message: { error: 'rate_limited', message: 'Too many requests. Slow down.' } }));
  router.use(requireUser);

  // gate: 'member' (default) = signed in AND saved birthday aged 13+; 'any' = signed in only (status); 'owner' = the BMN owner only.
  const run = (fn, gate = 'member') => async (req, res) => {
    try {
      const id = req.user && req.user.id;
      if (gate === 'member') await eligibility.require(id);
      else if (gate === 'owner') await eligibility.requireOwner(id);
      const out = await fn(id, req);
      res.set('Cache-Control', 'no-store');
      res.status(out.status).json(out.body);
    } catch (e) {
      res.set('Cache-Control', 'no-store');
      if (e instanceof CompanionError) {
        if (e.retryAfterSec) res.set('Retry-After', String(e.retryAfterSec));
        const body = { error: e.code, message: e.message };
        if (e.field) body.field = e.field;
        if (e.resetsAt) body.resets_at = e.resetsAt;
        if (e.retryAfterSec) body.retry_after = e.retryAfterSec;
        return res.status(e.status).json(body);
      }
      try { log.error && log.error('[companion] unexpected route error:', e && e.name); } catch (_) { /* ignore */ }
      return res.status(500).json({ error: 'server_error', message: 'Something went wrong. Please try again.' });
    }
  };

  router.get('/status', run((id) => handlers.status(id), 'any'));
  router.post('/owner/provider-test', run((id) => handlers.providerTest(id), 'owner'));
  router.get('/owner/eligibility', run((id) => handlers.listEligibility(id), 'owner'));
  router.post('/owner/eligibility', run((id, req) => handlers.setEligibility(id, req.body), 'owner'));
  router.get('/history', run((id, req) => handlers.history(id, req.query)));
  router.post('/board/mention', rateLimit ? rateLimit({ windowMs: 60000, limit: 12, standardHeaders: true, legacyHeaders: false }) : (_q,_s,n)=>n(), run((id, req) => handlers.boardMention(id, req.body)));
  router.post('/owner/board/post', run((id, req) => handlers.boardPublish(id, req.body), 'owner'));
  router.post('/chat', run((id, req) => handlers.chat(id, req.body)));
  router.get('/conversations', run((id, req) => handlers.conversations(id, req.query)));
  router.delete('/conversations/:id', run((id, req) => handlers.removeConversation(id, req.params.id)));
  router.get('/profile', run((id) => handlers.getProfile(id)));
  router.put('/profile', run((id, req) => handlers.saveProfile(id, req.body)));
  return router;
}

module.exports = { createRouter, createHandlers };
