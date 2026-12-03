'use strict';
/* HTTP layer. Mounted by server.js at /api/companion.
     GET  /status    configuration state (limits only) and today's usage
     GET  /history   the member's own messages (?limit=1..100&before=<ISO time>)
     GET  /conversations   the member's chats, newest first (?limit&before)
     DELETE /conversations/:id   delete one chat and its messages
     GET  /profile, PUT /profile   the member's saved companion preferences ({ persona })
     POST /chat      { message, conversation_id?, persona? } -> the companion's reply (no conversation_id starts a new chat)
   Every route requires a signed-in member (the existing requireUser: Supabase access token in the Authorization header). The member id comes
   from the verified token, never from the request body or URL, so one member cannot read or write another member's conversation.
   The handlers are plain functions (no Express objects) so they can be tested without Express. */
const { CompanionError } = require('./errors');
const { parseChatBody, parseHistoryQuery, parseConversationsQuery, parseProfileBody, parseId } = require('./validate');
const { publicConfig } = require('./config');

function createHandlers({ service, cfg }) {
  return {
    async status(userId) {
      const body = { ...publicConfig(cfg), usage: null };
      if (cfg.enabled && cfg.configured) { try { body.usage = await service.status(userId); } catch (_) { body.usage = null; } }
      return { status: 200, body };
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

function createRouter({ express, requireUser, rateLimit, service, cfg, log = console }) {
  const router = express.Router();
  const handlers = createHandlers({ service, cfg });
  // A broad per-address ceiling in front of the per-member limits (the per-member limits live in the conversation service).
  if (rateLimit) router.use(rateLimit({ windowMs: 60000, limit: 120, standardHeaders: true, legacyHeaders: false, message: { error: 'rate_limited', message: 'Too many requests. Slow down.' } }));
  router.use(requireUser);

  const run = (fn) => async (req, res) => {
    try {
      const out = await fn(req.user.id, req);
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

  router.get('/status', run((id) => handlers.status(id)));
  router.get('/history', run((id, req) => handlers.history(id, req.query)));
  router.post('/chat', run((id, req) => handlers.chat(id, req.body)));
  router.get('/conversations', run((id, req) => handlers.conversations(id, req.query)));
  router.delete('/conversations/:id', run((id, req) => handlers.removeConversation(id, req.params.id)));
  router.get('/profile', run((id) => handlers.getProfile(id)));
  router.put('/profile', run((id, req) => handlers.saveProfile(id, req.body)));
  return router;
}

module.exports = { createRouter, createHandlers };
