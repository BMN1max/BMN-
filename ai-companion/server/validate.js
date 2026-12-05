'use strict';
/* Input validation for the Companion API. Hand-written (no new dependency). Unknown fields are ignored; every accepted field is
   length-capped and, where it ends up inside the prompt, stripped of control characters and line breaks. */
const { ValidationError } = require('./errors');

const CTRL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f​-‏‪-‮⁦-⁩﻿]/g;   // control + zero-width + bidi override characters

const RELATIONSHIPS = ['everyday_companion', 'best_friend', 'close_friend', 'girlfriend_style', 'boyfriend_style', 'study_partner', 'personal_assistant', 'creative_partner', 'professional_adviser'];
const ROMANTIC = new Set(['girlfriend_style', 'boyfriend_style']);
const TRAITS = ['funny', 'intelligent', 'calm', 'romantic', 'supportive', 'sarcastic', 'energetic', 'professional'];

// One line of text that is safe to place inside a prompt (names, short labels).
function cleanLine(v, max) {
  return String(v == null ? '' : v).replace(CTRL, '').replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}
// A display name: letters, numbers, spaces and a few name punctuation marks only.
function cleanName(v, max = 30) {
  return cleanLine(v, max * 2).replace(/[^\p{L}\p{N} .'\-_]/gu, '').replace(/\s+/g, ' ').trim().slice(0, max);
}
// Free text kept multi-line but safe: control characters removed, quote fences neutralised, capped.
function cleanNote(v, max) {
  return String(v == null ? '' : v).replace(CTRL, '').replace(/\r\n?/g, '\n').replace(/"""/g, "'''").replace(/\n{3,}/g, '\n\n').trim().slice(0, max);
}
const level = (v, d) => { const n = Number(v); return Number.isInteger(n) && n >= 0 && n <= 3 ? n : d; };

function sanitizePersona(input) {
  const p = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  const traits = Array.isArray(p.traits) ? [...new Set(p.traits.map((t) => String(t)).filter((t) => TRAITS.includes(t)))].slice(0, 4) : [];
  return {
    companion_name: cleanName(p.companion_name) || 'BMN Companion',
    user_name: cleanName(p.user_name),
    relationship: RELATIONSHIPS.includes(p.relationship) ? p.relationship : 'everyday_companion',
    traits,
    playfulness: level(p.playfulness, 1),
    affection: level(p.affection, 1),
    language: cleanName(p.language, 30),
    custom_notes: cleanNote(p.custom_notes, 300),
    // NOTE: there is deliberately no "adult confirmed" field. Anything a browser sends about age is ignored; eligibility is decided on the
    // server from the owner-controlled record (see eligibility.js).
  };
}

function parseMessage(v, maxChars) {
  if (typeof v !== 'string') throw new ValidationError('Write a message first.', 'message');
  const text = v.replace(CTRL, '').replace(/\r\n?/g, '\n').trim();
  if (!text) throw new ValidationError('Write a message first.', 'message');
  if (text.length > maxChars) throw new ValidationError(`Messages can be up to ${maxChars} characters.`, 'message');
  return text;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function parseId(v, field) {
  const s = String(v == null ? '' : v);
  if (!UUID.test(s)) throw new ValidationError('That chat id is not valid.', field);
  return s.toLowerCase();
}
// persona is null when the request carries none (the server then uses the member's saved preferences, or defaults).
function parseChatBody(body, cfg) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new ValidationError('The request was not understood.', 'body');
  const conversationId = body.conversation_id === undefined || body.conversation_id === null || body.conversation_id === '' ? null : parseId(body.conversation_id, 'conversation_id');
  const persona = body.persona === undefined || body.persona === null ? null : sanitizePersona(body.persona);
  return { message: parseMessage(body.message, cfg.maxInputChars), persona, conversationId };
}

// Owner request to verify or revoke a member's 18+ eligibility. The member is named by username or id; the reference is free text kept in the record.
function parseEligibilityBody(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new ValidationError('The request was not understood.', 'body');
  const action = body.action;
  if (action !== 'verify' && action !== 'revoke') throw new ValidationError('action must be "verify" or "revoke".', 'action');
  const reference = cleanLine(body.reference, 120);
  if (!reference) throw new ValidationError('A reference is required (for example "owner reviewed, ref 14").', 'reference');
  const hasId = body.user_id !== undefined && body.user_id !== null && body.user_id !== '';
  const username = cleanLine(body.username, 60);
  if (hasId === !!username) throw new ValidationError('Give either a username or a user_id.', hasId ? 'user_id' : 'username');
  return { action, reference, userId: hasId ? parseId(body.user_id, 'user_id') : null, username: hasId ? null : username };
}

function parseProfileBody(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body) || !body.persona || typeof body.persona !== 'object' || Array.isArray(body.persona)) throw new ValidationError('Send your companion preferences as { "persona": { ... } }.', 'persona');
  return sanitizePersona(body.persona);
}

function parseHistoryQuery(q) {
  const query = q && typeof q === 'object' ? q : {};
  let limit = 30;
  if (query.limit !== undefined) {
    limit = Number(query.limit);
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new ValidationError('limit must be a whole number from 1 to 100.', 'limit');
  }
  let before = null;
  if (query.before !== undefined && query.before !== '') {
    const s = String(query.before);
    if (s.length > 40 || !/^\d{4}-\d{2}-\d{2}T[\d:.]+(Z|[+-]\d{2}:?\d{2})$/.test(s) || Number.isNaN(Date.parse(s))) throw new ValidationError('before must be an ISO timestamp.', 'before');
    before = new Date(s).toISOString();
  }
  const conversationId = query.conversation_id === undefined || query.conversation_id === '' ? null : parseId(query.conversation_id, 'conversation_id');
  return { limit, before, conversationId };
}

function parseConversationsQuery(q) {
  const { limit, before } = parseHistoryQuery({ limit: q && q.limit, before: q && q.before });
  return { limit, before };
}

module.exports = { parseChatBody, parseProfileBody, parseEligibilityBody, parseConversationsQuery, parseId, parseHistoryQuery, parseMessage, sanitizePersona, cleanName, cleanLine, cleanNote, RELATIONSHIPS, ROMANTIC, TRAITS, CTRL };
