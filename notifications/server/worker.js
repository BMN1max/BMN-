'use strict';
/* Push worker: claim queued notifications (database queue with SKIP LOCKED, so two instances never double-send),
   encrypt and POST them to each of the person's subscriptions, then record the outcome.
   Retry policy: 429 / 5xx / network error -> retry after 1 min, 5 min, 30 min (Retry-After wins if longer); the database gives up after 4 attempts.
   404 / 410 -> the subscription is deleted (the device unsubscribed or the app was removed). 400 / 401 / 403 / 413 -> permanent for this message. */
const { buildPayload, previewOfMessage, topicFor, urgencyFor } = require('./payload');
const BACKOFF = [60, 300, 1800];
const DISABLE_AFTER = 8;   // consecutive failed sends before a subscription is parked (it is also pruned by a 410 as soon as the push service says so)

function createWorker({ store, send, vapid, log = console, intervalMs = 5000, batch = 20 }) {
  let timer = null, busy = false, missingFnLogged = false, authAlerted = false;
  const stats = { ticks: 0, claimed: 0, sent: 0, failed: 0, retried: 0, goneSubs: 0, lastError: null, lastTickAt: null };

  async function deliver(n, subs, actor, prefs) {
    if (!subs.length) { await store.finish(n.id, false, 'no active subscription', null); stats.failed++; return; }
    let preview = '';
    if (n.type === 'message' && n.actor_id && !(prefs && prefs.previews === false)) {   // previews are on unless the member switched them off in Settings
      try { const m = await store.latestMessage(n.actor_id, n.user_id); preview = m ? previewOfMessage(m.content) : ''; } catch (e) { log.error?.('[push] preview lookup failed:', e.message); }
    }
    const payload = JSON.stringify(buildPayload(n, actor, { preview }));
    const results = [];
    for (const s of subs) {
      const r = await send({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { vapid, urgency: urgencyFor(n), topic: topicFor(`bmn-${n.type}-${n.post_id || n.actor_id || n.id}`), ttl: 86400 });
      results.push(r);
      try {
        if (r.ok) await store.touchSub(s.id);
        else if (r.gone) { await store.deleteSubById(s.id); stats.goneSubs++; }
        else if (r.retryable || r.status === 0) { const c = (s.failure_count || 0) + 1; await store.failSub(s.id, c, c >= DISABLE_AFTER); }
        if (!r.ok && (r.status === 401 || r.status === 403) && !authAlerted) { authAlerted = true; log.error?.('[push] push service rejected our VAPID credentials (HTTP ' + r.status + '). Check VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY / VAPID_SUBJECT on Render.'); }
      } catch (e) { log.error?.('[push] subscription bookkeeping failed:', e.message); }
    }
    if (results.some((r) => r.ok)) { await store.finish(n.id, true); stats.sent++; return; }
    const retry = results.filter((r) => r.retryable);
    if (retry.length) {
      const wait = Math.max(BACKOFF[Math.min((n.push_attempts || 1) - 1, BACKOFF.length - 1)], ...retry.map((r) => r.retryAfter || 0));
      await store.finish(n.id, false, retry[0].error, wait); stats.retried++; return;
    }
    if (results.every((r) => r.gone)) await store.finish(n.id, false, 'all subscriptions expired', null);
    else await store.finish(n.id, false, results[0].error, null);
    stats.failed++;
  }

  async function tick() {
    if (busy) return; busy = true; stats.ticks++; stats.lastTickAt = new Date().toISOString();
    try {
      const rows = await store.claim(batch);
      stats.claimed += rows.length;
      if (!rows.length) return;
      const subs = await store.subsForUsers([...new Set(rows.map((r) => r.user_id))]);
      let prefsMap = new Map(); try { prefsMap = await store.notifPrefs([...new Set(rows.filter((r) => r.type === 'message').map((r) => r.user_id))]); } catch (e) { log.error?.('[push] prefs lookup failed:', e.message); }
      const actors = await store.actors([...new Set(rows.map((r) => r.actor_id).filter(Boolean))]);
      for (const n of rows) {
        try { await deliver(n, subs.filter((s) => s.user_id === n.user_id), actors.get(n.actor_id), prefsMap.get(n.user_id)); }
        catch (e) { stats.lastError = e.message; log.error?.('[push] delivery error:', e.message); try { await store.finish(n.id, false, 'worker error', 60); } catch (_) { /* the database re-queues stuck rows after 2 minutes */ } }
      }
    } catch (e) {
      stats.lastError = e.message;
      if (/bmn_push_claim|does not exist|schema cache/i.test(e.message)) { if (!missingFnLogged) { missingFnLogged = true; log.error?.('[push] queue functions are missing. Run supabase/migrations/proposed/N1_notifications_v2.sql first.'); } }
      else log.error?.('[push] tick failed:', e.message);
    } finally { busy = false; }
  }
  function start() { if (timer) return; timer = setInterval(tick, intervalMs); timer.unref?.(); }
  function stop() { if (timer) clearInterval(timer); timer = null; }
  return { tick, start, stop, stats, get running() { return !!timer; } };
}
module.exports = { createWorker, BACKOFF };
