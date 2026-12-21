'use strict';
/* Database access for the Shop (Supabase, service key, server side only). Tests replace this with an in-memory store. */
const NOT_READY = 'shop_not_ready';
function createStore({ supabaseAdmin }) {
  const db = () => { if (!supabaseAdmin) throw Object.assign(new Error('Database is not configured.'), { code: NOT_READY }); return supabaseAdmin; };
  const chk = ({ data, error, count }) => {
    if (error) { throw Object.assign(new Error(error.message || 'Database error'), { code: error.code === '42P01' || /does not exist|schema cache/i.test(error.message || '') ? NOT_READY : 'db', cause: error }); }
    return { data, count };
  };
  const LIST = 'id,seller_id,title,description,category,price,currency,link_url,link_type,image_key,status,removal_reason,created_at';
  const esc = (q) => String(q || '').replace(/[%_\\,()*"'`;:]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
  return {
    NOT_READY,
    async listActive({ q, category, linkType, seller, before, limit }) {
      let r = db().from('shop_listings').select(LIST).eq('status', 'active').order('created_at', { ascending: false }).limit(limit);
      if (category) r = r.eq('category', category);
      if (linkType) r = r.eq('link_type', linkType);
      if (seller) r = r.eq('seller_id', seller);
      if (before) r = r.lt('created_at', before);
      const t = esc(q); if (t) r = r.or('title.ilike.%' + t + '%,description.ilike.%' + t + '%');
      return chk(await r).data || [];
    },
    async mine(uid, limit = 60) { return chk(await db().from('shop_listings').select(LIST).eq('seller_id', uid).order('created_at', { ascending: false }).limit(limit)).data || []; },
    async get(id) { return chk(await db().from('shop_listings').select(LIST + ',link_checked_at').eq('id', id).maybeSingle()).data || null; },
    async insert(row) { return chk(await db().from('shop_listings').insert(row).select(LIST).single()).data; },
    async deleteOwn(id, uid) { return chk(await db().from('shop_listings').delete().eq('id', id).eq('seller_id', uid).select('id')).data || []; },
    async countActive(uid) { return chk(await db().from('shop_listings').select('id', { count: 'exact', head: true }).eq('seller_id', uid).eq('status', 'active')).count || 0; },
    async findDuplicate(uid, title, linkUrl, sinceIso) { return (chk(await db().from('shop_listings').select('id').eq('seller_id', uid).eq('title', title).eq('link_url', linkUrl).eq('status', 'active').gte('created_at', sinceIso).limit(1)).data || []).length > 0; },
    async addReport(listingId, reporter, reason) {
      const r = await db().from('shop_reports').upsert({ listing_id: listingId, reporter_id: reporter, reason }, { onConflict: 'listing_id,reporter_id', ignoreDuplicates: true });
      chk(r);
      return chk(await db().from('shop_reports').select('reporter_id', { count: 'exact', head: true }).eq('listing_id', listingId)).count || 0;
    },
    async remove(id, reason) { chk(await db().from('shop_listings').update({ status: 'removed', removal_reason: reason, updated_at: new Date().toISOString() }).eq('id', id)); },
    async log(row) { try { chk(await db().from('shop_moderation_log').insert(row)); } catch (_) { /* the log must never break a request */ } },
    async rejectsSince(uid, sinceIso) { return chk(await db().from('shop_moderation_log').select('id', { count: 'exact', head: true }).eq('user_id', uid).eq('decision', 'rejected').eq('severe', true).gte('created_at', sinceIso)).count || 0; },
    async forRecheck(limit) { return chk(await db().from('shop_listings').select('id,seller_id,link_url,link_type').eq('status', 'active').order('link_checked_at', { ascending: true, nullsFirst: true }).limit(limit)).data || []; },
    async markChecked(id) { chk(await db().from('shop_listings').update({ link_checked_at: new Date().toISOString() }).eq('id', id)); },
    async profiles(ids) {
      if (!ids.length) return {};
      const rows = chk(await db().from('profiles').select('id,username,display_name,avatar_url').in('id', ids)).data || [];
      return Object.fromEntries(rows.map((p) => [p.id, p]));
    }
  };
}
module.exports = { createStore, NOT_READY };
