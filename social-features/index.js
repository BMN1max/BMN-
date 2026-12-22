'use strict';
const { createRouter } = require('./router');

function createSocialFeatures({ express, supabaseAdmin, requireUser, rateLimit, log = console } = {}) {
  if (!express || !supabaseAdmin || typeof requireUser !== 'function') {
    throw new TypeError('Social Features requires Express, the server-only Supabase client, and requireUser.');
  }
  const router = createRouter({ express, supabaseAdmin, requireUser, rateLimit, log });
  log.log?.('[social-features] API mounted (polls, Close Friends, collaborations, remote feature registry).');
  return { router };
}

module.exports = { createSocialFeatures };
