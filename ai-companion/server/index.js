'use strict';
/* Entry point used by server.js. Safe by default: with no environment variables the routes answer "not available yet" and no provider
   is ever called. See ai-companion/README.md for the variables.
   Privacy: this module reads and writes only its own companion_* tables. It does not import, call or share a table with
   Platform Intelligence, and Platform Intelligence has no reference to these tables. */
const { readConfig } = require('./config');
const { createProvider, createProviderPool } = require('./providers/registry');
const { createSupabaseStore } = require('./store');
const { createRateLimiter, createUsageService } = require('./usage');
const { createConversationService } = require('./conversation');
const { createRouter } = require('./router');
const { createEligibility } = require('./eligibility');

function createCompanion({ express, supabaseAdmin, requireUser, rateLimit, env = process.env, log = console, store, provider, allowMock = false, fetchImpl, sleep } = {}) {
  const cfg = readConfig(env, { allowMock });
  if (!provider && cfg.enabled && cfg.configured) {
    try { provider = createProviderPool(cfg, { fetchImpl }); }   // primary provider + any configured fallbacks, with cooldowns
    catch (e) { cfg.configured = false; cfg.problems.push(e.message); }   // e.g. a base URL that is not https
  }
  if (!store && supabaseAdmin) store = createSupabaseStore(supabaseAdmin);
  if (provider && !cfg.configured && allowMock) cfg.configured = true;       // tests inject a provider directly
  const limiter = createRateLimiter({ perMin: cfg.ratePerMin });
  const usage = createUsageService({ store, cfg });
  const eligibility = createEligibility({ store, log });
  const service = createConversationService({ cfg, store, provider, usage, limiter, eligibility, log, sleep });
  // Built only when the owner runs the connectivity test (never at startup), so the test also works while COMPANION_ENABLED is off.
  let testProvider = null;
  const getProvider = () => (Array.isArray(provider) ? provider[0] : provider) || testProvider || (testProvider = createProvider(cfg, { fetchImpl }));   // the owner test checks the primary provider only
  const boardAi = supabaseAdmin && provider ? require('./board-ai').createBoardAi({ supabaseAdmin, provider, cfg }) : null;
  const router = express ? createRouter({ express, requireUser, rateLimit, service, cfg, eligibility, store, getProvider, boardAi, log }) : null;

  if (!cfg.enabled) log.log?.('[companion] OFF (set COMPANION_ENABLED=true to turn it on)');
  else if (!cfg.configured) log.log?.('[companion] enabled but NOT configured: ' + cfg.problems.join('; '));
  else if (!store) log.log?.('[companion] enabled and configured, but no database client was supplied');
  else { const active = Array.isArray(provider) ? provider : [provider]; log.log?.(`[companion] ready (provider=${active.map((p) => p.name).join(',')}, model=${cfg.model})`); if (cfg.fallbackProblems && cfg.fallbackProblems.length) log.log?.('[companion] fallback providers skipped: ' + cfg.fallbackProblems.join(', ')); }
  return { router, service, cfg, eligibility, enabled: cfg.enabled && cfg.configured && !!store };
}

module.exports = { createCompanion };
