'use strict';
/* Writes bmn_security into the user's app_metadata with the service-role admin API. app_metadata cannot be edited from the browser. */
function createStore(supabaseAdmin) {
  return {
    async setSecurity(user, bmn_security) {
      const merged = { ...(user.app_metadata || {}), bmn_security };
      const { error } = await supabaseAdmin.auth.admin.updateUserById(user.id, { app_metadata: merged });
      if (error) throw new Error(error.message);
      user.app_metadata = merged;
    }
  };
}
module.exports = { createStore };
