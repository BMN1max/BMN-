'use strict';
/* Entry used by server.js: createShop({ express, supabaseAdmin, requireUser, rateLimit }) -> { router, recheck, start, stop }.
   Safe by default: until the Shop tables exist (shop/001_shop.up.sql, needs your approval) every route answers 503 "opening soon" and nothing else happens.
   Env (names only): R2_* (same as media), optional ANTHROPIC_API_KEY + SHOP_IMAGE_MODERATION=true (photo check), GOOGLE_SAFE_BROWSING_KEY (link danger list),
   SHOP_MAX_ACTIVE, SHOP_REPORTS_TO_HIDE, SHOP_RECHECK_MINUTES (default 360, 0 turns the re-check off), PUBLIC_API_URL. */
const { createStore } = require('./store');
const { createStorage } = require('./storage');
const { createImageChecker } = require('./image-check');
const { createRouter, recheckLinks } = require('./router');

function createShop({ express, supabaseAdmin, requireUser, rateLimit, env = process.env, log = console, store = createStore({ supabaseAdmin }), storage = createStorage({ env }), imageCheck = createImageChecker({ env, log }), fetchImpl = globalThis.fetch, lookup } = {}) {
  const router = express ? createRouter({ express, store, storage, imageCheck, requireUser, rateLimit, env, log, fetchImpl, lookup }) : null;
  let timer = null;
  const recheck = (limit) => recheckLinks({ store, limit, fetchImpl, lookup, env, log });
  function start() {
    const mins = Number(env.SHOP_RECHECK_MINUTES === undefined ? 360 : env.SHOP_RECHECK_MINUTES);
    if (timer || !Number.isFinite(mins) || mins <= 0) return;
    timer = setInterval(() => { recheck(25).catch((e) => { if (e && e.code !== store.NOT_READY) log.error && log.error('[shop] re-check failed: ' + e.message); }); }, Math.max(5, mins) * 60_000);
    timer.unref && timer.unref();
  }
  function stop() { if (timer) clearInterval(timer); timer = null; }
  log.log && log.log('[shop] ready (photo check ' + (imageCheck.enabled ? 'ON' : 'off') + ', link danger list ' + (String(env.GOOGLE_SAFE_BROWSING_KEY || '').trim() ? 'ON' : 'off') + ')');
  return { router, recheck, start, stop, imageCheck };
}
module.exports = { createShop };
