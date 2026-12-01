'use strict';
/* Storage for Companion messages and daily usage. Two implementations of one interface:
     createSupabaseStore(supabaseAdmin)  production. Uses the server-side service-role client; needs ai-companion/db/proposed/C1_companion_engine.sql.
     createMemoryStore()                 tests only (data vanishes on restart). Never selected by the running API.
   Interface:
     getHistory(userId, limit)                       -> [{id, role, content, created_at}] oldest first
     listPage(userId, {limit, before})               -> { messages (oldest first), hasMore }
     appendPair(userId, userText, assistantText, meta) -> { user, assistant }
     getUsage(userId, day)                           -> { tokens, requests }
     addUsage(userId, day, {inputTokens, outputTokens})
   Every query is filtered by user_id: a member can only ever be served their own rows. */
const crypto = require('node:crypto');
const { StorageError } = require('./errors');

const T_MSG = 'companion_messages';
const COLS = 'id,role,content,created_at';

function toStorageError(error) {
  const code = String((error && error.code) || ''), msg = String((error && error.message) || '');
  if (code === '42P01' || code === 'PGRST205' || code === 'PGRST202' || code === '42883' || /does not exist|schema cache|could not find the (table|function)/i.test(msg)) {
    return new StorageError('storage_not_ready', 'Companion storage is not set up yet.');
  }
  return new StorageError('storage_error', 'Companion storage failed.');   // the database message is deliberately not forwarded
}

function createSupabaseStore(db) {
  const check = ({ data, error }) => { if (error) throw toStorageError(error); return data; };
  return {
    async getHistory(userId, limit = 40) {
      const data = check(await db.from(T_MSG).select(COLS).eq('user_id', userId).order('created_at', { ascending: false }).order('id', { ascending: false }).limit(limit));
      return (data || []).reverse();
    },
    async listPage(userId, { limit = 30, before = null } = {}) {
      let q = db.from(T_MSG).select(COLS).eq('user_id', userId);
      if (before) q = q.lt('created_at', before);
      const data = check(await q.order('created_at', { ascending: false }).order('id', { ascending: false }).limit(limit + 1)) || [];
      return { messages: data.slice(0, limit).reverse(), hasMore: data.length > limit };
    },
    async appendPair(userId, userText, assistantText, meta = {}) {
      const t = Date.now();
      const rows = [
        { user_id: userId, role: 'user', content: userText, meta: {}, created_at: new Date(t).toISOString() },
        { user_id: userId, role: 'assistant', content: assistantText, meta, created_at: new Date(t + 1).toISOString() },
      ];
      const data = check(await db.from(T_MSG).insert(rows).select(COLS)) || [];
      return { user: data.find((r) => r.role === 'user'), assistant: data.find((r) => r.role === 'assistant') };
    },
    async getUsage(userId, day) {
      const d = check(await db.from('companion_usage').select('input_tokens,output_tokens,requests').eq('user_id', userId).eq('day', day).maybeSingle());
      return d ? { tokens: Number(d.input_tokens) + Number(d.output_tokens), requests: Number(d.requests) } : { tokens: 0, requests: 0 };
    },
    async addUsage(userId, day, { inputTokens, outputTokens }) {
      check(await db.rpc('companion_usage_add', { p_user: userId, p_day: day, p_in: inputTokens, p_out: outputTokens }));
    },
  };
}

function createMemoryStore() {
  const msgs = [];
  const usage = new Map();
  let clock = Date.now();
  const stamp = () => new Date(clock++).toISOString();
  const pub = (m) => ({ id: m.id, role: m.role, content: m.content, created_at: m.created_at });
  return {
    _rows: msgs,
    async getHistory(userId, limit = 40) { return msgs.filter((m) => m.user_id === userId).slice(-limit).map(pub); },
    async listPage(userId, { limit = 30, before = null } = {}) {
      const all = msgs.filter((m) => m.user_id === userId && (!before || m.created_at < before));
      return { messages: all.slice(-limit).map(pub), hasMore: all.length > limit };
    },
    async appendPair(userId, userText, assistantText, meta = {}) {
      const user = { id: crypto.randomUUID(), user_id: userId, role: 'user', content: userText, meta: {}, created_at: stamp() };
      const assistant = { id: crypto.randomUUID(), user_id: userId, role: 'assistant', content: assistantText, meta, created_at: stamp() };
      msgs.push(user, assistant);
      return { user: pub(user), assistant: pub(assistant) };
    },
    async getUsage(userId, day) { const u = usage.get(`${userId}|${day}`); return u ? { tokens: u.i + u.o, requests: u.r } : { tokens: 0, requests: 0 }; },
    async addUsage(userId, day, { inputTokens, outputTokens }) {
      const k = `${userId}|${day}`, u = usage.get(k) || { i: 0, o: 0, r: 0 };
      u.i += inputTokens; u.o += outputTokens; u.r += 1; usage.set(k, u);
    },
  };
}

module.exports = { createSupabaseStore, createMemoryStore, toStorageError };
