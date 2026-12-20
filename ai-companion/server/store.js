'use strict';
/* Storage for Companion messages and daily usage. Two implementations of one interface:
     createSupabaseStore(supabaseAdmin)  production. Uses the server-side service-role client; needs ai-companion/db/proposed/C1_companion_engine.sql.
     createMemoryStore()                 tests only (data vanishes on restart). Never selected by the running API.
   Interface (conversationId is optional everywhere: null means "not scoped to one chat"):
     getHistory(userId, limit, conversationId)       -> [{id, role, content, created_at}] oldest first
     listPage(userId, {limit, before, conversationId}) -> { messages (oldest first), hasMore }
     appendPair(userId, userText, assistantText, meta, conversationId) -> { user, assistant }
     getUsage(userId, day)                           -> { tokens, requests }
     addUsage(userId, day, {inputTokens, outputTokens})
     createConversation(userId, title)               -> {id, title, created_at, updated_at}   (needs C2 SQL)
     getConversation(userId, id)                     -> conversation | null
     listConversations(userId, {limit, before})      -> { conversations (newest first), hasMore }
     deleteConversation(userId, id)                  -> boolean (true if it existed); its messages go with it
     getMemberAge(userId)                            -> number | null   age from private auth user_metadata.bmn_details.dob\n     isEligible(userId)                              -> boolean   true for a valid saved birthday aged 13+
     isOwner(userId)                                 -> boolean   the BMN owner (public.bmn_admins role 'owner')
     findMember(actorId, username)                   -> [{id, username}]            owner only
     setEligibility(actorId, userId, action, ref)    -> 'verified' | 'revoked'      owner only; action 'verify' | 'revoke'
     listEligibility(actorId, limit)                 -> [{user_id, username, status, verified_at, verifier_ref, updated_at}]   owner only
     getProfile(userId)                              -> persona object | null
     saveProfile(userId, persona)                    -> persona
   Every query is filtered by user_id: a member can only ever be served their own rows. */
const crypto = require('node:crypto');
const { StorageError } = require('./errors');

const T_MSG = 'companion_messages';
const T_CONV = 'companion_conversations';
const T_PROF = 'companion_profiles';
const COLS = 'id,role,content,created_at';
const CCOLS = 'id,title,created_at,updated_at';

function toStorageError(error) {
  const code = String((error && error.code) || ''), msg = String((error && error.message) || '');
  if (code === '42501') return new StorageError('forbidden', 'Not allowed.');                 // an owner-only database function refused the actor
  if (code === '22023') return new StorageError('invalid', 'That request was not valid.');     // e.g. unknown member, missing reference
  if (code === '42P01' || code === 'PGRST205' || code === 'PGRST202' || code === '42883' || /does not exist|schema cache|could not find the (table|function)/i.test(msg)) {
    return new StorageError('storage_not_ready', 'Companion storage is not set up yet.');
  }
  return new StorageError('storage_error', 'Companion storage failed.');   // the database message is deliberately not forwarded
}

function ageFromDob(dob, now = new Date()) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dob || ''));
  if (!m) return null;
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
  const check = new Date(Date.UTC(y, mo - 1, d));
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d) return null;
  let age = now.getFullYear() - y;
  if (now.getMonth() + 1 < mo || (now.getMonth() + 1 === mo && now.getDate() < d)) age--;
  return age >= 0 && age <= 120 ? age : null;
}

function createSupabaseStore(db) {
  const check = ({ data, error }) => { if (error) throw toStorageError(error); return data; };
  return {
    async getHistory(userId, limit = 40, conversationId = null) {
      let q = db.from(T_MSG).select(COLS).eq('user_id', userId);
      if (conversationId) q = q.eq('conversation_id', conversationId);
      const data = check(await q.order('created_at', { ascending: false }).order('id', { ascending: false }).limit(limit));
      return (data || []).reverse();
    },
    async listPage(userId, { limit = 30, before = null, conversationId = null } = {}) {
      let q = db.from(T_MSG).select(COLS).eq('user_id', userId);
      if (conversationId) q = q.eq('conversation_id', conversationId);
      if (before) q = q.lt('created_at', before);
      const data = check(await q.order('created_at', { ascending: false }).order('id', { ascending: false }).limit(limit + 1)) || [];
      return { messages: data.slice(0, limit).reverse(), hasMore: data.length > limit };
    },
    async appendPair(userId, userText, assistantText, meta = {}, conversationId = null) {
      const t = Date.now();
      const extra = conversationId ? { conversation_id: conversationId } : {};
      const rows = [
        { user_id: userId, role: 'user', content: userText, meta: {}, created_at: new Date(t).toISOString(), ...extra },
        { user_id: userId, role: 'assistant', content: assistantText, meta, created_at: new Date(t + 1).toISOString(), ...extra },
      ];
      const data = check(await db.from(T_MSG).insert(rows).select(COLS)) || [];
      if (conversationId) check(await db.from(T_CONV).update({ updated_at: new Date(t + 1).toISOString() }).eq('id', conversationId).eq('user_id', userId));
      return { user: data.find((r) => r.role === 'user'), assistant: data.find((r) => r.role === 'assistant') };
    },
    async getUsage(userId, day) {
      const d = check(await db.from('companion_usage').select('input_tokens,output_tokens,requests').eq('user_id', userId).eq('day', day).maybeSingle());
      return d ? { tokens: Number(d.input_tokens) + Number(d.output_tokens), requests: Number(d.requests) } : { tokens: 0, requests: 0 };
    },
    async addUsage(userId, day, { inputTokens, outputTokens }) {
      check(await db.rpc('companion_usage_add', { p_user: userId, p_day: day, p_in: inputTokens, p_out: outputTokens }));
    },
    async createConversation(userId, title) {
      const data = check(await db.from(T_CONV).insert({ user_id: userId, title }).select(CCOLS).single());
      return data;
    },
    async getConversation(userId, id) {
      return check(await db.from(T_CONV).select(CCOLS).eq('user_id', userId).eq('id', id).maybeSingle()) || null;
    },
    async listConversations(userId, { limit = 30, before = null } = {}) {
      let q = db.from(T_CONV).select(CCOLS).eq('user_id', userId);
      if (before) q = q.lt('updated_at', before);
      const data = check(await q.order('updated_at', { ascending: false }).order('id', { ascending: false }).limit(limit + 1)) || [];
      return { conversations: data.slice(0, limit), hasMore: data.length > limit };
    },
    async deleteConversation(userId, id) {
      const data = check(await db.from(T_CONV).delete().eq('user_id', userId).eq('id', id).select('id')) || [];
      return data.length > 0;
    },
    async getMemberAge(userId) {
      if (!db.auth || !db.auth.admin || typeof db.auth.admin.getUserById !== 'function') throw new StorageError('storage_error', 'Account details are unavailable.');
      const result = await db.auth.admin.getUserById(userId);
      if (result.error) throw toStorageError(result.error);
      const details = result.data && result.data.user && result.data.user.user_metadata && result.data.user.user_metadata.bmn_details;
      return details && details.done ? ageFromDob(details.dob) : null;
    },
    async isEligible(userId) { const age = await this.getMemberAge(userId); return age !== null && age >= 13; },
    async isOwner(userId) { return check(await db.rpc('companion_is_owner', { p_user: userId })) === true; },
    async findMember(actorId, username) { return check(await db.rpc('companion_find_member', { p_actor: actorId, p_username: username })) || []; },
    async setEligibility(actorId, userId, action, ref) { return check(await db.rpc('companion_set_eligibility', { p_actor: actorId, p_user: userId, p_action: action, p_ref: ref })); },
    async listEligibility(actorId, limit = 50) { return check(await db.rpc('companion_list_eligibility', { p_actor: actorId, p_limit: limit })) || []; },
    async getProfile(userId) {
      const d = check(await db.from(T_PROF).select('persona').eq('user_id', userId).maybeSingle());
      return d && d.persona && typeof d.persona === 'object' ? d.persona : null;
    },
    async saveProfile(userId, persona) {
      check(await db.from(T_PROF).upsert({ user_id: userId, persona, updated_at: new Date().toISOString() }, { onConflict: 'user_id' }));
      return persona;
    },
  };
}

function createMemoryStore() {
  const msgs = [];
  const convs = [];
  const profiles = new Map();
  const owners = new Set();            // test helpers: ids that count as the BMN owner
  const eligibility = new Map();       // test-only legacy owner approvals\n  const birthdays = new Map();         // test-only DOB values matching auth user_metadata.bmn_details.dob
  const members = new Map();           // username (lower case) -> id
  const usage = new Map();
  let clock = Date.now();
  const stamp = () => new Date(clock++).toISOString();
  const pubC = (c) => ({ id: c.id, title: c.title, created_at: c.created_at, updated_at: c.updated_at });
  const pub = (m) => ({ id: m.id, role: m.role, content: m.content, created_at: m.created_at });
  return {
    _rows: msgs,
    _convs: convs, _owners: owners, _eligibility: eligibility, _members: members, _birthdays: birthdays,
    async getMemberAge(userId) { const dob = this._birthdays.get(userId); return dob ? ageFromDob(dob) : null; },
    async isEligible(userId) { const age = await this.getMemberAge(userId); if (age !== null) return age >= 13; const e = eligibility.get(userId); return !!e && e.status === 'verified'; },
    async isOwner(userId) { return owners.has(userId); },
    async findMember(actorId, username) {
      if (!owners.has(actorId)) throw new StorageError('forbidden', 'Not allowed.');
      const id = members.get(String(username || '').trim().toLowerCase()); return id ? [{ id, username: String(username).trim().toLowerCase() }] : [];
    },
    async setEligibility(actorId, userId, action, ref) {
      if (!owners.has(actorId)) throw new StorageError('forbidden', 'Not allowed.');
      if (action !== 'verify' && action !== 'revoke') throw new StorageError('invalid', 'bad');
      const r = String(ref || '').trim(); if (!r || r.length > 120) throw new StorageError('invalid', 'bad');
      const status = action === 'verify' ? 'verified' : 'revoked';
      eligibility.set(userId, { status, verified_at: action === 'verify' ? new Date().toISOString() : null, verifier_ref: r, updated_at: new Date().toISOString() });
      return status;
    },
    async listEligibility(actorId, limit = 50) {
      if (!owners.has(actorId)) throw new StorageError('forbidden', 'Not allowed.');
      return [...eligibility.entries()].slice(0, limit).map(([user_id, e]) => ({ user_id, username: null, ...e }));
    },
    async getHistory(userId, limit = 40, conversationId = null) { return msgs.filter((m) => m.user_id === userId && (!conversationId || m.conversation_id === conversationId)).slice(-limit).map(pub); },
    async listPage(userId, { limit = 30, before = null, conversationId = null } = {}) {
      const all = msgs.filter((m) => m.user_id === userId && (!conversationId || m.conversation_id === conversationId) && (!before || m.created_at < before));
      return { messages: all.slice(-limit).map(pub), hasMore: all.length > limit };
    },
    async appendPair(userId, userText, assistantText, meta = {}, conversationId = null) {
      const user = { id: crypto.randomUUID(), user_id: userId, conversation_id: conversationId, role: 'user', content: userText, meta: {}, created_at: stamp() };
      const assistant = { id: crypto.randomUUID(), user_id: userId, conversation_id: conversationId, role: 'assistant', content: assistantText, meta, created_at: stamp() };
      msgs.push(user, assistant);
      const c = conversationId && convs.find((x) => x.id === conversationId && x.user_id === userId);
      if (c) c.updated_at = assistant.created_at;
      return { user: pub(user), assistant: pub(assistant) };
    },
    async getUsage(userId, day) { const u = usage.get(`${userId}|${day}`); return u ? { tokens: u.i + u.o, requests: u.r } : { tokens: 0, requests: 0 }; },
    async addUsage(userId, day, { inputTokens, outputTokens }) {
      const k = `${userId}|${day}`, u = usage.get(k) || { i: 0, o: 0, r: 0 };
      u.i += inputTokens; u.o += outputTokens; u.r += 1; usage.set(k, u);
    },
    async createConversation(userId, title) {
      const t = stamp(); const c = { id: crypto.randomUUID(), user_id: userId, title, created_at: t, updated_at: t };
      convs.push(c); return pubC(c);
    },
    async getConversation(userId, id) { const c = convs.find((x) => x.id === id && x.user_id === userId); return c ? pubC(c) : null; },
    async listConversations(userId, { limit = 30, before = null } = {}) {
      const all = convs.filter((c) => c.user_id === userId && (!before || c.updated_at < before)).sort((a, b) => (a.updated_at < b.updated_at ? 1 : a.updated_at > b.updated_at ? -1 : 0));
      return { conversations: all.slice(0, limit).map(pubC), hasMore: all.length > limit };
    },
    async deleteConversation(userId, id) {
      const i = convs.findIndex((x) => x.id === id && x.user_id === userId);
      if (i < 0) return false;
      convs.splice(i, 1);
      for (let j = msgs.length - 1; j >= 0; j--) if (msgs[j].conversation_id === id) msgs.splice(j, 1);
      return true;
    },
    async getProfile(userId) { return profiles.has(userId) ? { ...profiles.get(userId) } : null; },
    async saveProfile(userId, persona) { profiles.set(userId, { ...persona }); return persona; },
  };
}

module.exports = { createSupabaseStore, createMemoryStore, toStorageError, ageFromDob };
