// Front page / Spotlight / Settings test fixture. Forked from tests/dbserver.js (in-memory Supabase stand-in).
// TEST FIXTURE ONLY (never shipped, never your production database). Adds: generic /seedrows, /media/ static files
// (MEDIA_DIR env), and stand-ins for the read RPCs the new front-end files call. Port 8130 like the original.
const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const pathMod = require('path');
const MEDIA_DIR = process.env.MEDIA_DIR || pathMod.join(__dirname, 'media');
const EXTRA = require('./frontdb_rpc.js');
const U = { A: 'aaaaaaaa-0000-4000-8000-000000000001', B: 'bbbbbbbb-0000-4000-8000-000000000002', C: 'cccccccc-0000-4000-8000-000000000003', D: 'dddddddd-0000-4000-8000-000000000004' };
function fresh() {
  return {
    tables: {
      profiles: [
        { id: U.A, username: 'alice_test', display_name: 'Alice Test', cover_url: null }, { id: U.B, username: 'bob_test', display_name: 'Bob Test', avatar_url: U.B + '/avatars/bob.png', cover_url: U.B + '/covers/bob.jpg' },
        { id: U.C, username: 'cara_test', display_name: 'Cara Test', avatar_url: U.C + '/avatars/cara.png', cover_url: null }, { id: U.D, username: 'dan_test', display_name: 'Dan Founder', is_founder: true }],
      messages: [], notifications: [], follows: [{ follower_id: U.A, following_id: U.B }]
    },
    events: [], seq: 0, flags: { rt: true, failInsert: false, rpcInbox: false, latency: 0, markReadRpc: true, offline: false }, storage: {}, log: []
  };
}
let DB = fresh();
const now = () => new Date().toISOString();
const SELF_COLS = new Set();
function cmp(a, b) { return a < b ? -1 : a > b ? 1 : 0; }
function parseTerm(t) { const m = /^([a-z_]+)\.([a-z]+)\.(.*)$/.exec(t); return m ? { col: m[1], op: m[2], val: m[3] } : null; }
function splitTop(s) { const out = []; let d = 0, cur = ''; for (const ch of s) { if (ch === '(') d++; if (ch === ')') d--; if (ch === ',' && d === 0) { out.push(cur); cur = ''; } else cur += ch; } if (cur) out.push(cur); return out; }
function evalTerm(row, f) {
  const v = row[f.col];
  switch (f.op) {
    case 'eq': return String(v) === f.val;
    case 'neq': return String(v) !== f.val;
    case 'is': return f.val === 'null' ? v == null : v === (f.val === 'true');
    case 'lt': return v < f.val; case 'lte': return v <= f.val; case 'gt': return v > f.val; case 'gte': return v >= f.val;
    case 'ilike': { const re = new RegExp('^' + f.val.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '.*') + '$', 'i'); return re.test(String(v == null ? '' : v)); }
    case 'in': return f.val.replace(/^\(|\)$/g, '').split(',').map(x => x.replace(/^"|"$/g, '')).includes(String(v));
    default: return true;
  }
}
function evalOr(row, str) {
  return splitTop(str).some(term => {
    const m = /^and\((.*)\)$/.exec(term);
    if (m) return splitTop(m[1]).every(t => { const f = parseTerm(t); return f ? evalTerm(row, f) : true; });
    const f = parseTerm(term); return f ? evalTerm(row, f) : false;
  });
}
function applyFilters(rows, filters) {
  return rows.filter(r => filters.every(f => {
    if (f.k === 'or') return evalOr(r, f.v);
    if (f.k === 'in') return f.v.map(String).includes(String(r[f.col]));
    if (f.k === 'is') return f.v === null ? r[f.col] == null : r[f.col] === f.v;
    if (f.k === 'ilike') return evalTerm(r, { col: f.col, op: 'ilike', val: f.v });
    return evalTerm(r, { col: f.col, op: f.k, val: String(f.v) });
  }));
}
// RLS emulation for messages: SELECT = participant && not soft-deleted for me; INSERT = sender is me; UPDATE/DELETE = no policy (0 rows)
function rlsVisible(table, rows, uid) {
  if (table === 'notifications') return rows.filter(n => n.user_id === uid);   // N1: a person reads only their own notifications
  if (table === 'user_settings') return rows.filter(n => n.user_id === uid);
  if (table === 'bmn_drafts') return rows.filter(n => n.user_id === uid);   // policy drafts_owner_all: user_id = auth.uid()
  if (table === 'message_reactions') return rows.filter(r => DB.tables.messages.some(m => m.id === r.message_id && (m.sender_id === uid || m.recipient_id === uid)));   // participant select policy
  if (table === 'content_reports') return [];   // only BMN owners can read reports
  if (table !== 'messages') return rows;
  return rows.filter(m => (m.sender_id === uid && !m.deleted_by_sender) || (m.recipient_id === uid && !m.deleted_by_recipient));
}
function emit(table, eventType, row) { DB.events.push({ n: ++DB.seq, table, eventType, new: row }); }
function pick(row, cols) { if (!cols || cols === '*') return row; const o = {}; cols.split(',').map(s => s.trim()).forEach(c => { o[c] = row[c]; }); return o; }
const KNOWN_MSG_COLS = ['id', 'sender_id', 'recipient_id', 'content', 'created_at', 'read_at', 'deleted_by_sender', 'deleted_by_recipient', 'reply_to_message_id', 'edited_at', 'message_type', 'metadata', 'client_message_id'];   // = the LIVE messages table (no reply_to_id / unsent_at / forwarded_from_* : proposed migration M3 not applied)
function execQuery(q, uid) {
  const t = DB.tables[q.table] || (DB.tables[q.table] = []);
  if (DB.flags.offline) return { error: { message: 'Failed to fetch' } };
  if (q.table === 'messages' && q.select && q.select !== '*') {
    for (const c of q.select.split(',').map(s => s.trim())) if (!KNOWN_MSG_COLS.includes(c)) return { error: { message: 'column messages.' + c + ' does not exist', code: '42703' } };
  }
  if (q.op === 'select') {
    let rows = applyFilters(rlsVisible(q.table, t, uid), q.filters);
    (q.orders || []).slice().reverse().forEach(o => { rows = rows.slice().sort((a, b) => (o.asc ? 1 : -1) * (cmp(a[o.col], b[o.col]) || cmp(a.id, b.id))); });
    if (q.limit != null) rows = rows.slice(0, q.limit);
    if (q.head) return { data: null, count: rows.length };
    rows = rows.map(r => pick(r, q.select));
    if (q.table === 'profiles' && DB.flags.noCoverCol) rows = rows.map(r => { const c = { ...r }; delete c.cover_url; return c; });   // proposed migration P1 not applied
    if (q.single && q.maybe && rows.length === 0) return { data: null };
    if (q.single) return rows.length === 1 ? { data: rows[0] } : { error: { message: 'JSON object requested, multiple (or no) rows returned', code: 'PGRST116' } };
    return { data: rows };
  }
  if (q.op === 'upsert') {
    if (q.table === 'user_settings') { const o = q.values; if (o.user_id !== uid) return { error: { code: '42501', message: 'row violates row-level security policy' } }; const ex = t.find(r => r.user_id === uid); if (ex) Object.assign(ex, o); else t.push(Object.assign({ notif_prefs: {} }, o)); return { data: null }; }
    if (q.table === 'bmn_story_views') { const o = q.values; if (o.viewer_id !== uid) return { error: { code: '42501', message: 'row violates row-level security policy' } }; if (!t.some(r => r.story_id === o.story_id && r.viewer_id === o.viewer_id)) t.push(Object.assign({ viewed_at: now() }, o)); return { data: null }; }
    if (q.table === 'reads_library') { const o = q.values; if (o.user_id !== uid) return { error: { code: '42501', message: 'row violates row-level security policy' } }; const ex = t.find(r => r.user_id === o.user_id && r.book_id === o.book_id); if (ex) Object.assign(ex, o); else t.push(Object.assign({}, o)); return { data: null }; }
    return { error: { message: 'upsert not mocked for ' + q.table } };
  }
  if (q.op === 'insert') {
    if (q.table === 'notifications') return { error: { code: '42501', message: 'permission denied for table notifications' } };   // N1: browsers cannot insert
    const objs = Array.isArray(q.values) ? q.values : [q.values]; const made = [];
    for (const o of objs) {
      if (q.table === 'messages') {
        if (DB.flags.failInsert) return { error: { message: 'Failed to fetch' } };
        if (o.sender_id !== uid) return { error: { code: '42501', message: 'new row violates row-level security policy for table "messages"' } };
        if (!DB.tables.profiles.some(p => p.id === o.recipient_id)) return { error: { code: '23503', message: 'insert or update on table "messages" violates foreign key constraint' } };
        if (!o.content || !String(o.content).trim()) return { error: { code: '23514', message: 'violates check constraint' } };
      }
      if (q.table === 'content_reports') {
        if (o.reporter_id !== uid) return { error: { code: '42501', message: 'new row violates row-level security policy for table "content_reports"' } };
        if (!['nudity', 'sexual_content', 'violence', 'harassment', 'hate', 'spam', 'scam', 'copyright', 'other'].includes(o.reason)) return { error: { code: '23514', message: 'violates check constraint "content_reports_reason_check"' } };
      }
      if (q.table === 'message_reactions') {
        if (o.user_id !== uid || !DB.tables.messages.some(m => m.id === o.message_id && (m.sender_id === uid || m.recipient_id === uid))) return { error: { code: '42501', message: 'new row violates row-level security policy for table "message_reactions"' } };
        if (!o.reaction || String(o.reaction).length > 32) return { error: { code: '23514', message: 'violates check constraint "message_reactions_reaction_check"' } };
        if (t.some(r => r.message_id === o.message_id && r.user_id === uid && r.reaction === o.reaction)) return { error: { code: '23505', message: 'duplicate key value violates unique constraint' } };
      }
      if (q.table === 'bmn_drafts') {
        if (DB.flags.failDraftWrite) return { error: { code: '42501', message: 'permission denied for table bmn_drafts' } };
        if (o.user_id !== uid) return { error: { code: '42501', message: 'new row violates row-level security policy for table "bmn_drafts"' } };
        if (o.status && !['draft', 'published'].includes(o.status)) return { error: { code: '23514', message: 'violates check constraint "bmn_drafts_status_check"' } };
      }
      const row = Object.assign({ id: crypto.randomUUID(), created_at: now() }, q.table === 'bmn_drafts' ? { caption: '', hashtags: [], options: {}, status: 'draft', updated_at: now(), media_ref: null, poster_ref: null } : {}, q.table === 'messages' ? { read_at: null, deleted_by_sender: false, deleted_by_recipient: false } : {}, q.table === 'bmn_stories' ? { expires_at: new Date(Date.now() + 864e5).toISOString(), audience: 'followers' } : {}, o);
      t.push(row); made.push(row); emit(q.table, 'INSERT', row);
    }
    if (!q.select) return { data: null };
    const rows = made.map(r => pick(r, q.select));
    return q.single ? { data: rows[0] } : { data: rows };
  }
  if (q.op === 'update') {
    if (q.table === 'messages') {   // live policy messages_sender_update_own: USING sender_id = me AND NOT deleted_by_sender, WITH CHECK sender_id = me. Recipients cannot update.
      if (Object.keys(q.values).some(k => !KNOWN_MSG_COLS.includes(k))) return { error: { code: '42703', message: 'column "' + Object.keys(q.values).find(k => !KNOWN_MSG_COLS.includes(k)) + '" of relation "messages" does not exist' } };
      const own = applyFilters(t, q.filters).filter(r => r.sender_id === uid && !r.deleted_by_sender);
      own.forEach(r => { Object.assign(r, q.values); emit('messages', 'UPDATE', r); }); DB.log.push('messages update ' + JSON.stringify(Object.keys(q.values)) + ' rows=' + own.length);
      return { data: q.select ? own.map(r => pick(r, q.select)) : null };
    }
    if (q.table === 'notifications') {
      if (Object.keys(q.values).some(k => !['read', 'read_at'].includes(k))) return { error: { code: '42501', message: 'permission denied for table notifications' } };   // N1 column grant
      const rows = applyFilters(rlsVisible('notifications', t, uid), q.filters); rows.forEach(r => { Object.assign(r, q.values); if (r.read && !r.read_at) r.read_at = now(); emit('notifications', 'UPDATE', r); }); return { data: null };
    }
    if (q.table === 'profiles') {   // mirrors the real policies / constraint
      if ('cover_url' in q.values && DB.flags.noCoverCol) return { error: { code: '42703', message: 'column "cover_url" of relation "profiles" does not exist' } };
      if (DB.flags.failCoverUpdate) return { error: { code: '42501', message: 'permission denied for table profiles' } };
      if (DB.flags.netCoverUpdate) return { error: { message: 'Failed to fetch' } };
      const own = applyFilters(t, q.filters).filter(r => r.id === uid);   // RLS: only the signed-in user's own row
      for (const r of own) if (q.values.cover_url && !String(q.values.cover_url).startsWith(r.id + '/covers/')) return { error: { code: '23514', message: 'violates check constraint "profiles_cover_url_own_folder"' } };
      own.forEach(r => Object.assign(r, q.values)); DB.log.push('profiles update ' + JSON.stringify(q.values) + ' rows=' + own.length); return { data: null };
    }
    if (q.table === 'bmn_drafts' && DB.flags.failDraftWrite) return { error: { code: '42501', message: 'permission denied for table bmn_drafts' } };
    const rows = applyFilters(rlsVisible(q.table, t, uid), q.filters); rows.forEach(r => Object.assign(r, q.values)); return q.select ? { data: rows.map(r => pick(r, q.select)) } : { data: null };
  }
  if (q.op === 'delete') { if (q.table === 'messages') return { data: null }; DB.tables[q.table] = t.filter(r => !(applyFilters([r], q.filters).length && (!['bmn_drafts', 'message_reactions'].includes(q.table) || r.user_id === uid))); return { data: null }; }
  return { data: null };
}
function rpc(name, args, uid) {
  if (DB.flags.offline) return { error: { message: 'Failed to fetch' } };
  if (name === 'bmn_mark_notifications_read') { if (DB.flags.failMarkAll) return { error: { message: 'boom' } }; let n = 0; DB.tables.notifications.forEach(r => { if (r.user_id === uid && !r.read) { r.read = true; r.read_at = now(); n++; emit('notifications', 'UPDATE', r); } }); return { data: n }; }
  if (name === 'bmn_mark_messages_read') {
    if (!DB.flags.markReadRpc) return { error: { code: '42883', message: 'function bmn_mark_messages_read does not exist' } };
    let n = 0; DB.tables.messages.forEach(m => { if (m.recipient_id === uid && m.sender_id === args.p_sender_id && !m.read_at) { m.read_at = now(); n++; emit('messages', 'UPDATE', m); } });
    DB.log.push('mark_read by ' + uid.slice(0,4) + ' of ' + String(args.p_sender_id).slice(0,4) + ' n=' + n + ' @' + Date.now()%100000);
    return { data: n };
  }
  if (name === 'bmn_clear_conversation') {
    if (args.p_peer === uid) return { error: { code: 'P0001', message: 'Cannot clear a conversation with yourself' } };
    DB.tables.messages.forEach(m => {
      if (m.sender_id === uid && m.recipient_id === args.p_peer) { m.deleted_by_sender = true; emit('messages', 'UPDATE', m); }
      if (m.recipient_id === uid && m.sender_id === args.p_peer) { m.deleted_by_recipient = true; emit('messages', 'UPDATE', m); }
    });
    return { data: null };
  }
  if (name === 'bmn_inbox_conversations') {
    if (!DB.flags.rpcInbox) return { error: { code: 'PGRST202', message: 'Could not find the function public.bmn_inbox_conversations' } };
    const vis = rlsVisible('messages', DB.tables.messages, uid).sort((a, b) => cmp(b.created_at, a.created_at)); const m = new Map();
    vis.forEach(x => { const peer = x.sender_id === uid ? x.recipient_id : x.sender_id; if (!m.has(peer)) m.set(peer, { peer_id: peer, last_message_id: x.id, last_content: x.content, last_sender_id: x.sender_id, last_created_at: x.created_at, unread_count: 0 }); if (x.recipient_id === uid && x.sender_id !== uid && !x.read_at) m.get(peer).unread_count++; });
    return { data: [...m.values()] };
  }
  const extra = EXTRA.rpc(DB, name, args, uid);
  if (extra) return extra;
  return { error: { code: 'PGRST202', message: 'Could not find the function public.' + name + ' in the schema cache' } };
}
const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="200"><defs><linearGradient id="g"><stop offset="0" stop-color="#f90"/><stop offset="1" stop-color="#09f"/></linearGradient></defs><rect width="300" height="200" fill="url(#g)"/></svg>';
http.createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*'); res.setHeader('Access-Control-Allow-Headers', '*'); res.setHeader('Access-Control-Allow-Methods', '*');
  if (req.method === 'OPTIONS') { res.end(); return; }
  const url = new URL(req.url, 'http://x');
  if (url.pathname.startsWith('/img/')) { res.setHeader('content-type', 'image/svg+xml'); res.end(svg); return; }
  if (url.pathname.startsWith('/media/')) {
    const f = pathMod.join(MEDIA_DIR, pathMod.basename(url.pathname));
    if (!fs.existsSync(f)) { res.statusCode = 404; res.end(); return; }
    const type = /\.webm$/.test(f) ? 'video/webm' : /\.mp4$/.test(f) ? 'video/mp4' : /\.jpe?g$/.test(f) ? 'image/jpeg' : 'application/octet-stream';
    const size = fs.statSync(f).size, range = req.headers.range;
    res.setHeader('content-type', type); res.setHeader('accept-ranges', 'bytes');
    if (range) { const m = /bytes=(\d*)-(\d*)/.exec(range); const s = m[1] ? +m[1] : 0, e = m[2] ? +m[2] : size - 1; res.statusCode = 206; res.setHeader('content-range', 'bytes ' + s + '-' + e + '/' + size); res.setHeader('content-length', e - s + 1); fs.createReadStream(f, { start: s, end: e }).pipe(res); }
    else { res.setHeader('content-length', size); fs.createReadStream(f).pipe(res); }
    return;
  }
  let body = ''; req.on('data', c => body += c); req.on('end', () => {
    const reply = o => { res.setHeader('content-type', 'application/json'); setTimeout(() => res.end(JSON.stringify(o)), DB.flags.latency); };
    const j = body ? JSON.parse(body) : {};
    if (url.pathname === '/reset') { DB = fresh(); return reply({ ok: true, U }); }
    if (url.pathname === '/flags') { Object.assign(DB.flags, j); return reply(DB.flags); }
    if (url.pathname === '/state') return reply({ tables: DB.tables, log: DB.log, storage: Object.keys(DB.storage), flags: DB.flags });
    if (url.pathname === '/seed') { (j.messages || []).forEach(m => DB.tables.messages.push(Object.assign({ id: crypto.randomUUID(), created_at: now(), read_at: null, deleted_by_sender: false, deleted_by_recipient: false }, m))); return reply({ n: DB.tables.messages.length }); }
    if (url.pathname === '/notify') { const row = Object.assign({ id: crypto.randomUUID(), created_at: now(), read: false, read_at: null, comment_id: null, post_id: null, message: null, data: {} }, j); DB.tables.notifications.push(row); emit('notifications', 'INSERT', row); return reply({ data: row }); }   // plays the part of the database trigger
    if (url.pathname === '/seedrows') { Object.keys(j).forEach(t => { (DB.tables[t] = DB.tables[t] || []).push(...j[t]); }); return reply({ ok: true }); }
    if (url.pathname === '/query') return reply(EXTRA.query ? (EXTRA.query(DB, j.q, j.uid) || execQuery(j.q, j.uid)) : execQuery(j.q, j.uid));
    if (url.pathname === '/rpc') return reply(rpc(j.name, j.args || {}, j.uid));
    if (url.pathname === '/events') { if (!DB.flags.rt) return reply({ events: [], seq: DB.seq, rt: false }); return reply({ events: DB.events.filter(e => e.n > j.since), seq: DB.seq, rt: true }); }
    if (url.pathname === '/upload') { DB.storage[j.path] = j.size; return reply({ data: { path: j.path } }); }
    if (url.pathname === '/remove') { (j.paths || []).forEach(p => delete DB.storage[p]); return reply({ data: [] }); }
    res.statusCode = 404; reply({ error: 'nf' });
  });
}).listen(8130, () => console.log('db up'));
