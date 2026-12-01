'use strict';
/* Entry point used by server.js. Safe by default: with no VAPID keys the router answers { enabled:false } and the worker never starts.
   Env (Render):  VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (mailto:you@domain),  PUSH_WORKER_ENABLED=true  (optional PUSH_POLL_MS, PUSH_BATCH) */
const { createStore } = require('./store');
const { createRouter } = require('./router');
const { createWorker } = require('./worker');
const webpush = require('./webpush');

function readVapid(env) {
  const publicKey = (env.VAPID_PUBLIC_KEY || '').trim(), privateKey = (env.VAPID_PRIVATE_KEY || '').trim(), subject = (env.VAPID_SUBJECT || '').trim();
  if (!publicKey || !privateKey || !subject) return null;
  webpush.validateSubject(subject);
  webpush.vapidAuthorization({ publicKey, privateKey, subject }, 'https://fcm.googleapis.com/x');   // throws now (at boot), not at the first push, if the keys are malformed
  return { publicKey, privateKey, subject };
}

function createNotifications({ express, supabaseAdmin, requireUser, rateLimit, env = process.env, log = console, store = createStore(supabaseAdmin), send = webpush.sendNotification }) {
  let vapid = null;
  try { vapid = readVapid(env); } catch (e) { log.error?.('[push] VAPID configuration is invalid, push is disabled:', e.message); }
  const worker = createWorker({ store, send, vapid, log, intervalMs: Math.max(2000, Number(env.PUSH_POLL_MS) || 5000), batch: Math.min(100, Math.max(1, Number(env.PUSH_BATCH) || 20)) });
  const router = express ? createRouter({ express, store, requireUser, rateLimit, vapid, send, log }) : null;
  if (vapid && String(env.PUSH_WORKER_ENABLED).toLowerCase() === 'true') { worker.start(); log.log?.('[push] worker started'); }
  else log.log?.(vapid ? '[push] configured; worker is OFF (set PUSH_WORKER_ENABLED=true to deliver)' : '[push] not configured (no VAPID keys); push is OFF');
  return { router, worker, store, enabled: !!vapid };
}
module.exports = { createNotifications, readVapid };
