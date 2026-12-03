'use strict';
/* Entry point used by server.js. Safe by default: with no environment variables the routes answer "not available yet" and no provider
   is ever called. See ai-companion/README.md for the variables.
   Privacy: this module reads and writes only companion_messages / companion_usage. It does not import, call or share a table with
   Platform Intelligence, and Platform Intelligence has no reference to these tables. */
const { readConfig } = require('./config');
const { createProviderPool } = require('./providers/registry');
const { createSupabaseStore } = require('./store');
const { createRateLimiter, createUsageService } = require('./usage');
const { createConversationService } = require('./conversation');
const { createRouter } = require('./router');

function createCompanion({ express, supabaseAdmin, requireUser, rateLimit, env = process.env, log = console, store, provider, allowMock = false, fetchImpl, sleep } = {}) {
  const cfg = readConfig(env, { allowMock });
  if (!provider && cfg.enabled && cfg.configured) {
    try { provider = createProviderPool(cfg, { fetchImpl }); }
    catch (e) { cfg.configured = false; cfg.problems.push(e.message); }
  }
  if (!store && supabaseAdmin) store = createSupabaseStore(supabaseAdmin);
  if (provider && !cfg.configured && allowMock) cfg.configured = true;       // tests inject a provider directly
  const limiter = createRateLimiter({ perMin: cfg.ratePerMin });
  const usage = createUsageService({ store, cfg });
  const service = createConversationService({ cfg, store, provider, usage, limiter, log, sleep });
  const router = express ? createRouter({ express, requireUser, rateLimit, service, cfg, log }) : null;

  if (!cfg.enabled) log.log?.('[companion] OFF (set COMPANION_ENABLED=true to turn it on)');
  else if (!cfg.configured) log.log?.('[companion] enabled but NOT configured: ' + cfg.problems.join('; '));
  else if (!store) log.log?.('[companion] enabled and configured, but no database client was supplied');
  else { const active = Array.isArray(provider) ? provider : [provider]; log.log?.(`[companion] ready (provider=${active.map((p) => p.name).join(',')}, model=${cfg.model})`); if (cfg.fallbackProblems && cfg.fallbackProblems.length) log.log?.('[companion] fallback providers skipped: ' + cfg.fallbackProblems.join(', ')); }
  return { router, service, cfg, enabled: cfg.enabled && cfg.configured && !!store };
}

module.exports = { createCompanion };
