'use strict';
/* Server-side age eligibility gate for the Companion. This is the ONLY thing that decides whether a member may use it.
   - A member is eligible only when their saved private BMN birthday is valid and calculates to age 13+. Missing/invalid DOB = not eligible.
   - The decision is read from the database on EVERY request (no cache), so a revocation takes effect on the very next call.
   - It is never derived from the request body, the access token's user metadata, or anything else the browser controls.
   - Any failure to read the record DENIES access (fail closed).
   - It gates the Companion only. Nothing here touches BMN's general account access: minors keep using the rest of BMN.
   Owner checks use the same rule as BMN's is_bmn_owner(): a row in public.bmn_admins with role 'owner'. */
const { CompanionError, StorageError } = require('./errors');

const NOT_ELIGIBLE = 'Add your birthday in BMN Settings → Account → Personal details. The AI Companion is available to members aged 13 and older.';

function createEligibility({ store, log = console }) {
  const warn = (...a) => { try { log.warn ? log.warn(...a) : log.log && log.log(...a); } catch (_) { /* never break a request */ } };
  return {
    // Resolves to true / false. Any error resolves to false (deny).
    async isEligible(userId) {
      if (!userId || typeof userId !== 'string') return false;
      try { return (await store.isEligible(userId)) === true; } catch (e) { warn('[companion] eligibility lookup failed; denying', { code: e && e.code }); return false; }
    },
    // Throws a CompanionError unless the member is verified.
    async require(userId) {
      if (!userId || typeof userId !== 'string') throw new CompanionError('not_eligible', 403, NOT_ELIGIBLE);
      let ok;
      try { ok = (await store.isEligible(userId)) === true; }
      catch (e) {
        warn('[companion] eligibility lookup failed; denying', { code: e && e.code });
        if (e instanceof StorageError && e.code === 'storage_not_ready') throw new CompanionError('not_ready', 503, 'The companion is not available yet.');
        throw new CompanionError('eligibility_unavailable', 503, 'The companion is not available right now. Please try again later.');
      }
      if (!ok) throw new CompanionError('not_eligible', 403, NOT_ELIGIBLE);
    },
    async isOwner(userId) {
      if (!userId || typeof userId !== 'string') return false;
      try { return (await store.isOwner(userId)) === true; } catch (e) { warn('[companion] owner lookup failed; denying', { code: e && e.code }); return false; }
    },
    async requireOwner(userId) {
      if (!(await this.isOwner(userId))) throw new CompanionError('forbidden', 403, 'This is only available to the BMN owner.');
    },
  };
}

module.exports = { createEligibility, NOT_ELIGIBLE };
