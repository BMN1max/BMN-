'use strict';
/* Builds the push payload. Privacy rules: the payload (which travels through Apple / Google / Mozilla, encrypted) contains only the
   actor's public display name, a generic sentence and an in-app path. Never message text, never e-mail, never any token. */
const crypto = require('node:crypto');
const clean = (s, n) => String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f‪-‮⁦-⁩]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const safeUrl = (u) => (typeof u === 'string' && /^\/(?!\/|\\)/.test(u) ? u.slice(0, 300) : null);
const SENTENCE = { like: 'liked your post', comment: 'commented on your post', follow: 'started following you', repost: 'reposted your post', message: 'sent you a message' };

/* opts.preview: the text of the message, already turned into a short plain line (see previewOfMessage). Only used for type 'message'. */
function buildPayload(n, actor, opts) {
  const name = clean(actor && (actor.display_name || actor.username), 40) || 'Someone';
  const data = n.data || {};
  let title, body, url;
  switch (n.type) {
    case 'system':
      title = clean(data.title, 80) || 'BMN'; body = clean(n.message, 240) || 'Open BMN to read this notice.'; url = safeUrl(data.url) || '/#notifications'; break;
    case 'mention':
      title = name; body = n.comment_id ? 'mentioned you in a comment' : 'mentioned you in a post'; url = n.post_id ? `/#reel-${n.post_id}` : '/#notifications'; break;
    case 'follow': title = name; body = SENTENCE.follow; url = n.actor_id ? `/#profile-${n.actor_id}` : '/#notifications'; break;
    case 'message': {
      const pv = clean(opts && opts.preview, 140);
      title = `${name} ${SENTENCE.message}`; body = pv || 'Open BMN to read it'; url = '/#inbox'; break;
    }
    case 'like': case 'comment': case 'repost':
      title = name; body = SENTENCE[n.type]; url = n.post_id ? `/#reel-${n.post_id}` : '/#notifications'; break;
    default: title = 'BMN'; body = clean(n.message, 120) || 'You have a new notification'; url = '/#notifications';
  }
  const tag = `bmn-${n.type}-${n.post_id || n.actor_id || n.id}`;
  return {
    v: 1, id: n.id, type: n.type, title, body, url, tag,
    icon: '/bmn-icon-192.png', badge: '/bmn-icon-192.png', ts: Date.parse(n.created_at) || Date.now(),
  };
}
const topicFor = (tag) => crypto.createHash('sha1').update(tag).digest('base64url').slice(0, 32);
/* Never 'low' / 'very-low': Apple and Google hold those back until the phone is charging or awake (Doze), so a like or follow would never
   "blink" onto the screen. Anything a person would want to see now is 'high'; the rest is 'normal' (still delivered immediately). */
const urgencyFor = (n) => (n.type === 'message' || n.type === 'mention' || n.type === 'comment' || n.type === 'follow' || (n.type === 'system' && n.data && n.data.level === 'important') ? 'high' : 'normal');
/* Turns a stored message into the one short line shown on the lock screen. Mirrors the in-app inbox preview (bmn-messaging.js). */
function previewOfMessage(content) {
  const t = String(content == null ? '' : content);
  if (!t.trim()) return '';
  if (t.startsWith('bmn-unsent:')) return '';
  if (t.startsWith('bmn-img:')) return '\u{1F4F7} Photo';
  if (t.startsWith('bmn-voice:')) return '\u{1F3A4} Voice message';
  if (t.startsWith('bmn-sys:')) return '';
  if (t.startsWith('bmn-ai:')) return '\u2726 ' + clean(t.slice(7), 120);
  if (/^bmn-(share|post):/.test(t)) return '\u{1F3AC} Shared a post';
  return clean(t, 140);
}
module.exports = { previewOfMessage, buildPayload, topicFor, urgencyFor, clean, safeUrl };
