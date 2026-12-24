'use strict';
/* Thin data layer over the service-role Supabase client. Every query is explicit and scoped; nothing here is exposed to browsers. */
function createStore(sb) {
  const must = (r, what) => { if (r && r.error) { const e = new Error(`${what}: ${r.error.message || r.error}`); e.code = r.error.code; throw e; } return r; };
  return {
    async claim(limit) { return (must(await sb.rpc('bmn_push_claim', { p_limit: limit }), 'claim').data) || []; },
    async finish(id, ok, error, retrySeconds) { must(await sb.rpc('bmn_push_finish', { p_id: id, p_ok: ok, p_error: error || null, p_retry_seconds: retrySeconds == null ? null : retrySeconds }), 'finish'); },
    async actors(ids) {
      if (!ids.length) return new Map();
      const { data } = must(await sb.from('profiles').select('id,display_name,username').in('id', ids), 'actors');
      return new Map((data || []).map((p) => [p.id, p]));
    },
    /* The newest message this person sent to this recipient (for the lock-screen preview). Service-role read, scoped by both ids, one row, content only. */
    async latestMessage(senderId, recipientId) {
      const { data } = must(await sb.from('messages').select('content,created_at').eq('sender_id', senderId).eq('recipient_id', recipientId).order('created_at', { ascending: false }).limit(1), 'latest message');
      return (data && data[0]) || null;
    },
    async notifPrefs(userIds) {
      if (!userIds.length) return new Map();
      const { data } = must(await sb.from('user_settings').select('user_id,notif_prefs').in('user_id', userIds), 'prefs');
      return new Map((data || []).map((r) => [r.user_id, r.notif_prefs || {}]));
    },
    async subsForUsers(userIds) {
      if (!userIds.length) return [];
      return (must(await sb.from('push_subscriptions').select('id,user_id,endpoint,p256dh,auth,failure_count').in('user_id', userIds).is('disabled_at', null), 'subs').data) || [];
    },
    async subsOfUser(userId) {
      return (must(await sb.from('push_subscriptions').select('id,endpoint,p256dh,auth,created_at').eq('user_id', userId).is('disabled_at', null).order('created_at', { ascending: true }), 'user subs').data) || [];
    },
    async deleteSubById(id) { must(await sb.from('push_subscriptions').delete().eq('id', id), 'delete sub'); },
    async touchSub(id) { must(await sb.from('push_subscriptions').update({ failure_count: 0, last_seen_at: new Date().toISOString() }).eq('id', id), 'touch sub'); },
    async failSub(id, count, disable) { must(await sb.from('push_subscriptions').update({ failure_count: count, ...(disable ? { disabled_at: new Date().toISOString() } : {}) }).eq('id', id), 'fail sub'); },
    async upsertSub(row) { must(await sb.from('push_subscriptions').upsert(row, { onConflict: 'endpoint' }), 'upsert sub'); },
    async deleteUserSub(userId, endpoint) { must(await sb.from('push_subscriptions').delete().eq('user_id', userId).eq('endpoint', endpoint), 'unsubscribe'); },
  };
}
module.exports = { createStore };
