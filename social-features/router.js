'use strict';
const { createHash } = require('node:crypto');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const cleanText = (v, max) => typeof v === 'string' ? v.trim().slice(0, max) : '';
const validId = v => typeof v === 'string' && UUID.test(v);
const fail = (res, error, log, label) => {
  if (error && (error.code === '42P01' || error.code === 'PGRST205' || error.code === 'PGRST202')) {
    return res.status(503).json({ error: 'This BMN feature is being prepared.', code: 'feature_not_ready' });
  }
  log.error?.('[social-features] ' + label + ': ' + (error?.message || 'unknown error'));
  return res.status(500).json({ error: 'Something went wrong. Please try again.' });
};
const rolloutBucket = id => {
  const digest = createHash('sha256').update(String(id || 'guest')).digest();
  return digest.readUInt32BE(0) % 100;
};
function validatePollInput(body = {}) {
  const question = cleanText(body.question, 240);
  const options = Array.isArray(body.options) ? body.options.map(v => cleanText(v, 100)).filter(Boolean) : [];
  const closesAt = body.closes_at ? Date.parse(body.closes_at) : null;
  if (question.length < 3) return { error: 'Write a question of at least 3 characters.' };
  if (options.length < 2 || options.length > 10) return { error: 'A poll needs between 2 and 10 options.' };
  if (new Set(options.map(v => v.toLowerCase())).size !== options.length) return { error: 'Poll options must be different.' };
  if (body.closes_at && (!Number.isFinite(closesAt) || closesAt <= Date.now())) return { error: 'The closing date must be in the future.' };
  if (body.post_id && !validId(body.post_id)) return { error: 'Invalid post.' };
  return { question, options, closes_at: closesAt ? new Date(closesAt).toISOString() : null, allow_multiple: body.allow_multiple === true, post_id: body.post_id || null };
}
function createRouter({ express, supabaseAdmin, requireUser, rateLimit, log = console }) {
  const router = express.Router();
  const limit = (windowMs, max) => rateLimit ? rateLimit({ windowMs, limit: max, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many requests. Please try again shortly.' } }) : (_q, _s, next) => next();
  const readLimit = limit(60_000, 90), writeLimit = limit(60_000, 12);
  const me = req => String(req.user.id);
  const noStore = (_req, res, next) => { res.set('Cache-Control', 'private, no-store'); next(); };

  router.use(noStore);

  async function isOwner(userId) {
    const { data, error } = await supabaseAdmin.rpc('pi_is_owner', { p_user: userId });
    if (error) throw error;
    return data === true;
  }

  router.get('/features/manage', requireUser, readLimit, async (req, res) => {
    try {
      if (!await isOwner(me(req))) return res.status(403).json({ error: 'Owner access required.' });
      const { data, error } = await supabaseAdmin.from('bmn_remote_features')
        .select('feature_key,title,description,enabled,rollout_percent,config,updated_at')
        .order('feature_key');
      if (error) throw error;
      return res.json({ features: data || [] });
    } catch (e) { return fail(res, e, log, 'manage feature registry'); }
  });

  router.patch('/features/:key', requireUser, writeLimit, async (req, res) => {
    const key = String(req.params.key || '');
    if (!/^[a-z][a-z0-9_]{1,63}$/.test(key)) return res.status(400).json({ error: 'Invalid feature key.' });
    const body = req.body || {}, patch = { updated_by: me(req), updated_at: new Date().toISOString() };
    if (typeof body.enabled === 'boolean') patch.enabled = body.enabled;
    if (body.rollout_percent !== undefined) {
      const n = Number(body.rollout_percent);
      if (!Number.isInteger(n) || n < 0 || n > 100) return res.status(400).json({ error: 'Rollout must be between 0 and 100.' });
      patch.rollout_percent = n;
    }
    if (body.config !== undefined) {
      if (!body.config || typeof body.config !== 'object' || Array.isArray(body.config)) return res.status(400).json({ error: 'Config must be an object.' });
      patch.config = body.config;
    }
    if (Object.keys(patch).length === 2) return res.status(400).json({ error: 'Provide enabled, rollout_percent or config.' });
    try {
      if (!await isOwner(me(req))) return res.status(403).json({ error: 'Owner access required.' });
      const { data, error } = await supabaseAdmin.from('bmn_remote_features')
        .update(patch).eq('feature_key', key)
        .select('feature_key,title,description,enabled,rollout_percent,config,updated_at').maybeSingle();
      if (error) throw error;
      return data ? res.json({ feature: data }) : res.status(404).json({ error: 'Feature not found.' });
    } catch (e) { return fail(res, e, log, 'update feature flag'); }
  });

  router.get('/features', requireUser, readLimit, async (req, res) => {
    try {
      const { data, error } = await supabaseAdmin.from('bmn_remote_features')
        .select('feature_key,title,description,enabled,rollout_percent,config')
        .eq('enabled', true);
      if (error) throw error;
      const bucket = rolloutBucket(me(req));
      const features = (data || []).filter(f => bucket < Number(f.rollout_percent || 0))
        .map(({ feature_key, title, description, config }) => ({ key: feature_key, title, description, config: config || {} }));
      return res.json({ features });
    } catch (e) { return fail(res, e, log, 'feature registry'); }
  });

  async function loadPoll(pollId, viewerId) {
    const { data, error } = await supabaseAdmin.rpc('bmn_poll_summary', {
      p_poll_id: pollId, p_viewer_id: viewerId
    });
    if (error) throw error;
    return data || null;
  }

  router.post('/polls', requireUser, writeLimit, async (req, res) => {
    const input = validatePollInput(req.body);
    if (input.error) return res.status(400).json({ error: input.error });
    const userId = me(req);
    try {
      if (input.post_id) {
        const { data: post, error } = await supabaseAdmin.from('posts').select('id,user_id').eq('id', input.post_id).maybeSingle();
        if (error) throw error;
        if (!post || post.user_id !== userId) return res.status(403).json({ error: 'You can only attach a poll to your own post.' });
      }
      const { data: poll, error: pollError } = await supabaseAdmin.from('bmn_polls').insert({
        creator_id: userId, post_id: input.post_id, question: input.question,
        allow_multiple: input.allow_multiple, closes_at: input.closes_at, status: 'active'
      }).select('id').single();
      if (pollError) throw pollError;
      const rows = input.options.map((label, position) => ({ poll_id: poll.id, label, position }));
      const { error: optionError } = await supabaseAdmin.from('bmn_poll_options').insert(rows);
      if (optionError) {
        await supabaseAdmin.from('bmn_polls').delete().eq('id', poll.id);
        throw optionError;
      }
      const result = await loadPoll(poll.id, userId);
      return res.status(201).json({ poll: result });
    } catch (e) { return fail(res, e, log, 'create poll'); }
  });

  router.get('/polls/:id', requireUser, readLimit, async (req, res) => {
    if (!validId(req.params.id)) return res.status(400).json({ error: 'Invalid poll.' });
    try {
      const poll = await loadPoll(req.params.id, me(req));
      return poll ? res.json({ poll }) : res.status(404).json({ error: 'Poll not found.' });
    } catch (e) { return fail(res, e, log, 'read poll'); }
  });

  router.post('/polls/:id/vote', requireUser, writeLimit, async (req, res) => {
    if (!validId(req.params.id)) return res.status(400).json({ error: 'Invalid poll.' });
    const optionIds = Array.isArray(req.body?.option_ids) ? [...new Set(req.body.option_ids)] : [];
    if (!optionIds.length || optionIds.length > 10 || optionIds.some(id => !validId(id))) return res.status(400).json({ error: 'Choose valid poll options.' });
    const userId = me(req);
    try {
      const { data: poll, error: pollError } = await supabaseAdmin.from('bmn_polls')
        .select('id,allow_multiple,status,closes_at').eq('id', req.params.id).maybeSingle();
      if (pollError) throw pollError;
      if (!poll || poll.status !== 'active' || (poll.closes_at && Date.parse(poll.closes_at) <= Date.now())) return res.status(409).json({ error: 'This poll is closed.' });
      if (!poll.allow_multiple && optionIds.length !== 1) return res.status(400).json({ error: 'Choose one option for this poll.' });
      const { data: options, error: optionsError } = await supabaseAdmin.from('bmn_poll_options')
        .select('id').eq('poll_id', poll.id).in('id', optionIds);
      if (optionsError) throw optionsError;
      if ((options || []).length !== optionIds.length) return res.status(400).json({ error: 'One or more options do not belong to this poll.' });
      const { error: voteError } = await supabaseAdmin.rpc('bmn_cast_poll_vote', {
        p_poll_id: poll.id, p_user_id: userId, p_option_ids: optionIds
      });
      if (voteError) throw voteError;
      return res.json({ poll: await loadPoll(poll.id, userId) });
    } catch (e) { return fail(res, e, log, 'cast poll vote'); }
  });

  router.get('/close-friends', requireUser, readLimit, async (req, res) => {
    try {
      const { data: rows, error } = await supabaseAdmin.from('bmn_close_friends')
        .select('friend_id,created_at').eq('owner_id', me(req)).order('created_at', { ascending: false });
      if (error) throw error;
      const ids = (rows || []).map(r => r.friend_id);
      let profiles = [];
      if (ids.length) {
        const result = await supabaseAdmin.from('profiles').select('id,username,display_name,avatar_url').in('id', ids);
        if (result.error) throw result.error;
        profiles = result.data || [];
      }
      const byId = new Map(profiles.map(p => [p.id, p]));
      return res.json({ friends: (rows || []).map(r => ({ ...byId.get(r.friend_id), added_at: r.created_at })).filter(r => r.id) });
    } catch (e) { return fail(res, e, log, 'list close friends'); }
  });

  router.put('/close-friends/:userId', requireUser, writeLimit, async (req, res) => {
    const friendId = req.params.userId, ownerId = me(req);
    if (!validId(friendId) || friendId === ownerId) return res.status(400).json({ error: 'Choose a valid member.' });
    try {
      const { data: target, error: targetError } = await supabaseAdmin.from('profiles').select('id').eq('id', friendId).maybeSingle();
      if (targetError) throw targetError;
      if (!target) return res.status(404).json({ error: 'Member not found.' });
      const { data: blocked, error: blockError } = await supabaseAdmin.from('user_blocks')
        .select('user_id').or('and(user_id.eq.' + ownerId + ',target_id.eq.' + friendId + '),and(user_id.eq.' + friendId + ',target_id.eq.' + ownerId + ')').eq('kind', 'block').limit(1);
      if (blockError) throw blockError;
      if (blocked?.length) return res.status(409).json({ error: 'Close Friends cannot include a blocked member.' });
      const { count, error: countError } = await supabaseAdmin.from('bmn_close_friends')
        .select('friend_id', { count: 'exact', head: true }).eq('owner_id', ownerId);
      if (countError) throw countError;
      if (Number(count || 0) >= 500) return res.status(409).json({ error: 'Your Close Friends list is full (500 members).' });
      const { error } = await supabaseAdmin.from('bmn_close_friends').upsert({ owner_id: ownerId, friend_id: friendId }, { onConflict: 'owner_id,friend_id', ignoreDuplicates: true });
      if (error) throw error;
      return res.json({ ok: true });
    } catch (e) { return fail(res, e, log, 'add close friend'); }
  });

  router.delete('/close-friends/:userId', requireUser, writeLimit, async (req, res) => {
    const friendId = req.params.userId;
    if (!validId(friendId) || friendId === me(req)) return res.status(400).json({ error: 'Invalid member.' });
    try {
      const { error } = await supabaseAdmin.from('bmn_close_friends').delete().eq('owner_id', me(req)).eq('friend_id', friendId);
      if (error) throw error;
      return res.json({ ok: true });
    } catch (e) { return fail(res, e, log, 'remove close friend'); }
  });

  router.get('/collaborations', requireUser, readLimit, async (req, res) => {
    try {
      const id = me(req);
      const { data, error } = await supabaseAdmin.from('bmn_collaboration_invites')
        .select('id,inviter_id,invitee_id,post_id,note,status,created_at,responded_at')
        .or('inviter_id.eq.' + id + ',invitee_id.eq.' + id).order('created_at', { ascending: false }).limit(50);
      if (error) throw error;
      return res.json({ invitations: data || [] });
    } catch (e) { return fail(res, e, log, 'list collaboration invitations'); }
  });

  router.post('/collaborations', requireUser, writeLimit, async (req, res) => {
    const inviterId = me(req), inviteeId = req.body?.invitee_id;
    if (!validId(inviteeId) || inviteeId === inviterId) return res.status(400).json({ error: 'Choose another BMN member.' });
    const postId = req.body?.post_id || null;
    if (postId && !validId(postId)) return res.status(400).json({ error: 'Invalid post.' });
    const note = cleanText(req.body?.note, 500);
    try {
      const { data: invitee, error: inviteeError } = await supabaseAdmin.from('profiles').select('id').eq('id', inviteeId).maybeSingle();
      if (inviteeError) throw inviteeError;
      if (!invitee) return res.status(404).json({ error: 'Member not found.' });
      const { data: blocked, error: blockError } = await supabaseAdmin.from('user_blocks')
        .select('user_id').or('and(user_id.eq.' + inviterId + ',target_id.eq.' + inviteeId + '),and(user_id.eq.' + inviteeId + ',target_id.eq.' + inviterId + ')').eq('kind', 'block').limit(1);
      if (blockError) throw blockError;
      if (blocked?.length) return res.status(409).json({ error: 'You cannot invite a member who has blocked you or whom you have blocked.' });
      if (postId) {
        const { data: post, error } = await supabaseAdmin.from('posts').select('id,user_id').eq('id', postId).maybeSingle();
        if (error) throw error;
        if (!post || post.user_id !== inviterId) return res.status(403).json({ error: 'You can only invite collaborators to your own post.' });
      }
      const { data, error } = await supabaseAdmin.from('bmn_collaboration_invites')
        .insert({ inviter_id: inviterId, invitee_id: inviteeId, post_id: postId, note })
        .select('id,inviter_id,invitee_id,post_id,note,status,created_at').single();
      if (error?.code === '23505') return res.status(409).json({ error: 'A pending invitation already exists.' });
      if (error) throw error;
      return res.status(201).json({ invitation: data });
    } catch (e) { return fail(res, e, log, 'create collaboration invitation'); }
  });

  router.post('/collaborations/:id/respond', requireUser, writeLimit, async (req, res) => {
    if (!validId(req.params.id)) return res.status(400).json({ error: 'Invalid invitation.' });
    const status = req.body?.decision === 'accept' ? 'accepted' : req.body?.decision === 'decline' ? 'declined' : null;
    if (!status) return res.status(400).json({ error: 'Choose accept or decline.' });
    try {
      const { data, error } = await supabaseAdmin.from('bmn_collaboration_invites')
        .update({ status, responded_at: new Date().toISOString() })
        .eq('id', req.params.id).eq('invitee_id', me(req)).eq('status', 'pending')
        .select('id,inviter_id,invitee_id,post_id,note,status,created_at,responded_at').maybeSingle();
      if (error) throw error;
      return data ? res.json({ invitation: data }) : res.status(404).json({ error: 'Pending invitation not found.' });
    } catch (e) { return fail(res, e, log, 'respond to collaboration invitation'); }
  });

  // Anonymous Questions: sender identity is stored privately for abuse handling but never returned to the recipient API.
  router.post('/questions/:recipientId', requireUser, writeLimit, async (req, res) => {
    const recipientId = req.params.recipientId, senderId = me(req), question = cleanText(req.body?.question, 1000);
    if (!validId(recipientId) || recipientId === senderId || question.length < 1) return res.status(400).json({ error: 'Write a question for a valid member.' });
    try {
      const { data: recipient, error: profileError } = await supabaseAdmin.from('profiles').select('id').eq('id', recipientId).maybeSingle();
      if (profileError) throw profileError; if (!recipient) return res.status(404).json({ error: 'Member not found.' });
      const { data: blocked, error: blockError } = await supabaseAdmin.from('user_blocks').select('user_id')
        .or('and(user_id.eq.' + senderId + ',target_id.eq.' + recipientId + '),and(user_id.eq.' + recipientId + ',target_id.eq.' + senderId + ')').eq('kind','block').limit(1);
      if (blockError) throw blockError; if (blocked?.length) return res.status(403).json({ error: 'You cannot send a question to this member.' });
      const { data, error } = await supabaseAdmin.from('bmn_anonymous_questions').insert({ recipient_id: recipientId, sender_id: senderId, question }).select('id,question,status,created_at').single();
      if (error) throw error; return res.status(201).json({ question: data });
    } catch (e) { return fail(res, e, log, 'send anonymous question'); }
  });
  router.get('/questions/inbox', requireUser, readLimit, async (req, res) => {
    try { const { data, error } = await supabaseAdmin.from('bmn_anonymous_questions').select('id,question,answer,status,answered_at,created_at').eq('recipient_id',me(req)).neq('status','deleted').order('created_at',{ascending:false}).limit(100);
      if (error) throw error; return res.json({ questions: data || [] });
    } catch (e) { return fail(res, e, log, 'read anonymous question inbox'); }
  });
  router.patch('/questions/:id/answer', requireUser, writeLimit, async (req, res) => {
    if (!validId(req.params.id)) return res.status(400).json({ error: 'Invalid question.' });
    const answer = cleanText(req.body?.answer,3000); if (!answer) return res.status(400).json({ error: 'Write an answer first.' });
    try { const { data, error } = await supabaseAdmin.from('bmn_anonymous_questions').update({ answer,status:'answered',answered_at:new Date().toISOString() }).eq('id',req.params.id).eq('recipient_id',me(req)).eq('status','open').select('id,question,answer,status,answered_at').maybeSingle();
      if (error) throw error; return data ? res.json({ question:data }) : res.status(404).json({ error:'Open question not found.' });
    } catch (e) { return fail(res, e, log, 'answer anonymous question'); }
  });

  // Profile visit tracking is strictly opt-in on both sides.
  router.patch('/profile-visits/settings', requireUser, writeLimit, async (req,res) => {
    const show = req.body?.show_visitors, record = req.body?.allow_visit_recording;
    if (typeof show !== 'boolean' || typeof record !== 'boolean') return res.status(400).json({ error:'Both privacy settings must be boolean.' });
    try {
      const { data,error } = await supabaseAdmin.from('bmn_profile_visit_settings').upsert({ user_id:me(req),show_visitors:show,allow_visit_recording:record,updated_at:new Date().toISOString() }).select('show_visitors,allow_visit_recording').single();
      if (error) throw error;
      if (!record) {
        const { error: cleanupError } = await supabaseAdmin.from('bmn_profile_visits').delete().eq('visitor_id',me(req));
        if (cleanupError) throw cleanupError;
      }
      return res.json({ settings:data });
    } catch(e) { return fail(res,e,log,'update profile visit settings'); }
  });
  router.post('/profile-visits/:profileId', requireUser, writeLimit, async (req,res) => {
    const profileId=req.params.profileId, visitorId=me(req); if(!validId(profileId)) return res.status(400).json({error:'Invalid profile.'});
    if(profileId===visitorId) return res.json({recorded:false});
    try {
      const [{data:ownerSettings,error:ownerError},{data:visitorSettings,error:visitorError}] = await Promise.all([
        supabaseAdmin.from('bmn_profile_visit_settings').select('allow_visit_recording').eq('user_id',profileId).maybeSingle(),
        supabaseAdmin.from('bmn_profile_visit_settings').select('allow_visit_recording').eq('user_id',visitorId).maybeSingle()
      ]); if(ownerError) throw ownerError; if(visitorError) throw visitorError;
      if(ownerSettings?.allow_visit_recording===true && visitorSettings?.allow_visit_recording===true) {
        const {error}=await supabaseAdmin.from('bmn_profile_visits').upsert({profile_id:profileId,visitor_id:visitorId,last_visited_at:new Date().toISOString(),visit_count:1},{onConflict:'profile_id,visitor_id',ignoreDuplicates:true});
        if(error && error.code!=='23505') throw error;
        const {data:old,error:oldError}=await supabaseAdmin.from('bmn_profile_visits').select('visit_count').eq('profile_id',profileId).eq('visitor_id',visitorId).maybeSingle();
        if(oldError) throw oldError; if(old) { const {error:updateError}=await supabaseAdmin.from('bmn_profile_visits').update({last_visited_at:new Date().toISOString(),visit_count:old.visit_count+1}).eq('profile_id',profileId).eq('visitor_id',visitorId); if(updateError) throw updateError; }
        return res.json({recorded:true});
      } return res.json({recorded:false});
    } catch(e) { return fail(res,e,log,'record profile visit'); }
  });
  router.get('/profile-visits', requireUser, readLimit, async (req,res) => {
    try { const {data:settings,error:settingsError}=await supabaseAdmin.from('bmn_profile_visit_settings').select('show_visitors').eq('user_id',me(req)).maybeSingle();
      if(settingsError) throw settingsError; if(settings?.show_visitors!==true) return res.json({visitors:[],enabled:false});
      const {data:visits,error}=await supabaseAdmin.from('bmn_profile_visits').select('visitor_id,last_visited_at,visit_count').eq('profile_id',me(req)).order('last_visited_at',{ascending:false}).limit(100);
      if(error) throw error; const ids=(visits||[]).map(v=>v.visitor_id); let profiles=[];
      if(ids.length){const result=await supabaseAdmin.from('profiles').select('id,username,display_name,avatar_url').in('id',ids);if(result.error)throw result.error;profiles=result.data||[];}
      const byId=new Map(profiles.map(p=>[p.id,p])); return res.json({visitors:(visits||[]).map(v=>({...byId.get(v.visitor_id),last_visited_at:v.last_visited_at,visit_count:v.visit_count})).filter(v=>v.id),enabled:true});
    } catch(e) { return fail(res,e,log,'read profile visitors'); }
  });

  // Profile highlights: only pin posts owned by the profile owner, with six slots.
  router.get('/highlights/:userId', requireUser, readLimit, async (req,res) => {
    if(!validId(req.params.userId)) return res.status(400).json({error:'Invalid profile.'});
    try { const {data,error}=await supabaseAdmin.from('bmn_profile_highlights').select('post_id,position,created_at').eq('user_id',req.params.userId).order('position');
      if(error) throw error; return res.json({highlights:data||[]});
    } catch(e) { return fail(res,e,log,'read profile highlights'); }
  });
  router.put('/highlights/:postId', requireUser, writeLimit, async (req,res) => {
    const postId=req.params.postId, userId=me(req), position=Number(req.body?.position);
    if(!validId(postId)||!Number.isInteger(position)||position<0||position>5) return res.status(400).json({error:'Choose a valid post and highlight position (0–5).'});
    try { const {data:post,error:postError}=await supabaseAdmin.from('posts').select('id,user_id').eq('id',postId).maybeSingle();
      if(postError) throw postError; if(!post||post.user_id!==userId) return res.status(403).json({error:'You can only highlight your own posts.'});
      const {error:deleteError}=await supabaseAdmin.from('bmn_profile_highlights').delete().eq('user_id',userId).eq('position',position); if(deleteError) throw deleteError;
      const {data,error}=await supabaseAdmin.from('bmn_profile_highlights').upsert({user_id:userId,post_id:postId,position},{onConflict:'user_id,post_id'}).select('post_id,position').single();
      if(error) throw error; return res.json({highlight:data});
    } catch(e) { return fail(res,e,log,'add profile highlight'); }
  });
  router.delete('/highlights/:postId', requireUser, writeLimit, async (req,res) => {
    if(!validId(req.params.postId)) return res.status(400).json({error:'Invalid post.'});
    try { const {error}=await supabaseAdmin.from('bmn_profile_highlights').delete().eq('user_id',me(req)).eq('post_id',req.params.postId);
      if(error) throw error; return res.json({ok:true});
    } catch(e) { return fail(res,e,log,'remove profile highlight'); }
  });

  // Mutual follows are derived from the existing follows table; no duplicate social graph is stored.
  router.get('/mutual-friends/:userId', requireUser, readLimit, async (req,res) => {
    const targetId=req.params.userId, viewerId=me(req); if(!validId(targetId)) return res.status(400).json({error:'Invalid member.'});
    try { const [{data:a,error:ea},{data:b,error:eb}]=await Promise.all([
      supabaseAdmin.from('follows').select('following_id').eq('follower_id',viewerId),
      supabaseAdmin.from('follows').select('following_id').eq('follower_id',targetId)
    ]); if(ea) throw ea; if(eb) throw eb;
      const set=new Set((a||[]).map(x=>x.following_id)); const ids=(b||[]).map(x=>x.following_id).filter(id=>set.has(id)).slice(0,100);
      let profiles=[]; if(ids.length){const result=await supabaseAdmin.from('profiles').select('id,username,display_name,avatar_url').in('id',ids);if(result.error)throw result.error;profiles=result.data||[];}
      return res.json({mutual_friends:profiles,total:ids.length});
    } catch(e) { return fail(res,e,log,'list mutual friends'); }
  });
  // Scheduled posts are queued here; publishing requires the separate Render worker.
  router.post('/scheduled-posts', requireUser, writeLimit, async (req,res) => {
    const caption=cleanText(req.body?.caption,5000), mediaRef=cleanText(req.body?.media_ref,1000), mediaType=req.body?.media_type|| (mediaRef?'video':'text'), publishAt=Date.parse(req.body?.publish_at||'');
    if(!Number.isFinite(publishAt)||publishAt<=Date.now()) return res.status(400).json({error:'Choose a future publishing time.'});
    if(!['image','video','text'].includes(mediaType)||(!caption&&!mediaRef)) return res.status(400).json({error:'Add a caption or valid media reference.'});
    try { const {data,error}=await supabaseAdmin.from('bmn_scheduled_posts').insert({creator_id:me(req),caption,media_ref:mediaRef||null,media_type:mediaType,publish_at:new Date(publishAt).toISOString()}).select('id,caption,media_ref,media_type,publish_at,status,created_at').single();
      if(error) throw error; return res.status(201).json({scheduled_post:data});
    } catch(e) { return fail(res,e,log,'schedule post'); }
  });
  router.get('/scheduled-posts', requireUser, readLimit, async (req,res) => {
    try { const {data,error}=await supabaseAdmin.from('bmn_scheduled_posts').select('id,caption,media_ref,media_type,publish_at,status,last_error,created_at').eq('creator_id',me(req)).order('publish_at').limit(100);
      if(error) throw error; return res.json({scheduled_posts:data||[]});
    } catch(e) { return fail(res,e,log,'list scheduled posts'); }
  });
  router.delete('/scheduled-posts/:id', requireUser, writeLimit, async (req,res) => {
    if(!validId(req.params.id)) return res.status(400).json({error:'Invalid scheduled post.'});
    try { const {data,error}=await supabaseAdmin.from('bmn_scheduled_posts').update({status:'cancelled',updated_at:new Date().toISOString()}).eq('id',req.params.id).eq('creator_id',me(req)).eq('status','scheduled').select('id,status').maybeSingle();
      if(error) throw error; return data?res.json({scheduled_post:data}):res.status(404).json({error:'Scheduled post not found or already processing.'});
    } catch(e) { return fail(res,e,log,'cancel scheduled post'); }
  });

  // Community challenges: creator-owned challenge creation and member joining.
  router.post('/challenges', requireUser, writeLimit, async (req,res) => {
    const title=cleanText(req.body?.title,100), description=cleanText(req.body?.description,2000), starts=Date.parse(req.body?.starts_at||''), ends=Date.parse(req.body?.ends_at||'');
    if(title.length<3||!Number.isFinite(starts)||!Number.isFinite(ends)||ends<=starts||ends<=Date.now()) return res.status(400).json({error:'Provide a title and valid future challenge dates.'});
    try { const {data,error}=await supabaseAdmin.from('bmn_challenges').insert({creator_id:me(req),title,description,starts_at:new Date(starts).toISOString(),ends_at:new Date(ends).toISOString(),status:'draft'}).select('id,title,description,starts_at,ends_at,status,created_at').single();
      if(error) throw error; return res.status(201).json({challenge:data});
    } catch(e) { return fail(res,e,log,'create challenge'); }
  });
  router.get('/challenges', requireUser, readLimit, async (_req,res) => {
    try { const {data,error}=await supabaseAdmin.from('bmn_challenges').select('id,creator_id,title,description,starts_at,ends_at,status,created_at').in('status',['active','completed']).order('starts_at',{ascending:false}).limit(100);
      if(error) throw error; return res.json({challenges:data||[]});
    } catch(e) { return fail(res,e,log,'list challenges'); }
  });
  router.post('/challenges/:id/join', requireUser, writeLimit, async (req,res) => {
    if(!validId(req.params.id)) return res.status(400).json({error:'Invalid challenge.'});
    try { const {data:challenge,error:challengeError}=await supabaseAdmin.from('bmn_challenges').select('id,status,starts_at,ends_at').eq('id',req.params.id).maybeSingle();
      if(challengeError) throw challengeError; if(!challenge||challenge.status!=='active'||Date.parse(challenge.ends_at)<=Date.now()) return res.status(409).json({error:'This challenge is not accepting entries.'});
      const {data,error}=await supabaseAdmin.from('bmn_challenge_entries').upsert({challenge_id:req.params.id,user_id:me(req)},{onConflict:'challenge_id,user_id',ignoreDuplicates:true}).select('challenge_id,user_id,status,joined_at').maybeSingle();
      if(error) throw error; return res.status(201).json({entry:data||{challenge_id:req.params.id,status:'joined'}});
    } catch(e) { return fail(res,e,log,'join challenge'); }
  });

  router.get('/achievements', requireUser, readLimit, async (req,res) => {
    try { const {data,error}=await supabaseAdmin.from('bmn_user_achievements').select('achievement_key,awarded_at,source,bmn_achievement_catalog(title,description,icon_key,points)').eq('user_id',me(req)).order('awarded_at',{ascending:false}).limit(100);
      if(error) throw error; return res.json({achievements:data||[]});
    } catch(e) { return fail(res,e,log,'list achievements'); }
  });
  router.get('/creator-tiers/:creatorId', requireUser, readLimit, async (req,res) => {
    if(!validId(req.params.creatorId)) return res.status(400).json({error:'Invalid creator.'});
    try { const {data,error}=await supabaseAdmin.from('bmn_creator_subscription_tiers').select('id,creator_id,name,description,price_minor,currency,interval').eq('creator_id',req.params.creatorId).eq('active',true).order('price_minor');
      if(error) throw error; return res.json({tiers:data||[]});
    } catch(e) { return fail(res,e,log,'list creator subscription tiers'); }
  });
  router.get('/posts/:postId/translations', requireUser, readLimit, async (req,res) => {
    if(!validId(req.params.postId)) return res.status(400).json({error:'Invalid post.'});
    try { const {data,error}=await supabaseAdmin.from('bmn_post_translations').select('target_language,translated_caption,source_language,created_at').eq('post_id',req.params.postId).order('target_language');
      if(error) throw error; return res.json({translations:data||[]});
    } catch(e) { return fail(res,e,log,'read post translations'); }
  });
  return router;
}
module.exports = { createRouter, validatePollInput, rolloutBucket, validId };
