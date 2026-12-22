'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createBoardAi } = require('../board-ai');

const actor = '11111111-1111-4111-8111-111111111111';
const sourceId = '22222222-2222-4222-8222-222222222222';
const botId = '33333333-3333-4333-8333-333333333333';
const replyId = '44444444-4444-4444-8444-444444444444';

function fixture({ sourceBody = 'Hey @AI, what do you think?', sourceAuthor = actor } = {}) {
  const calls = [];
  const db = {
    from(table) {
      return {
        select() {
          const q = {
            eq() { return q; },
            maybeSingle: async () => table === 'profiles'
              ? { data: { id: botId }, error: null }
              : { data: { id: sourceId, author_id: sourceAuthor, body: sourceBody, parent_id: null, root_id: null, deleted_at: null, status: 'published' }, error: null },
            in: async () => ({ data: [{ id: actor, username: 'bmn' }], error: null }),
            or() { return q; }, is() { return q; }, order() { return q; },
            limit: async () => ({ data: [{ author_id: actor, body: sourceBody }], error: null })
          };
          return q;
        }
      };
    },
    async rpc(name, args) { calls.push({ name, args }); return { data: name === 'bmn_board_ai_reply' ? replyId : sourceId, error: null }; }
  };
  const provider = { name: 'test', async generate() { return { text: 'Here is a useful answer.' }; } };
  return { calls, ai: createBoardAi({ supabaseAdmin: db, provider, cfg: { enabled: true, configured: true, maxOutputTokens: 200 }, now: () => 1000 }) };
}

test('an @AI mention publishes one contextual reply as @bmnteam', async () => {
  const { calls, ai } = fixture();
  const result = await ai.mention(actor, sourceId);
  assert.deepEqual(result, { reply_id: replyId, identity: '@bmnteam' });
  assert.equal(calls[0].name, 'bmn_board_ai_reply');
  assert.equal(calls[0].args.p_bot, botId);
  assert.equal(calls[0].args.p_requester, actor);
});

test('a post without @AI is rejected before generation or publishing', async () => {
  const { calls, ai } = fixture({ sourceBody: 'Just a regular post' });
  await assert.rejects(ai.mention(actor, sourceId), /eligible @AI mention/);
  assert.equal(calls.length, 0);
});

test('a mention authored by someone else is rejected', async () => {
  const { calls, ai } = fixture({ sourceAuthor: botId });
  await assert.rejects(ai.mention(actor, sourceId), /eligible @AI mention/);
  assert.equal(calls.length, 0);
});

test('owner publishing writes through the @bmnteam profile', async () => {
  const { calls, ai } = fixture();
  const result = await ai.publish(actor, 'A quick update from BMN Team.');
  assert.deepEqual(result, { post_id: sourceId, identity: '@bmnteam' });
  assert.equal(calls[0].name, 'bmn_board_ai_publish');
  assert.equal(calls[0].args.p_bot, botId);
  assert.equal(calls[0].args.p_actor, actor);
});

test('owner publishing rejects empty and oversized content', async () => {
  const { calls, ai } = fixture();
  await assert.rejects(ai.publish(actor, ' '), /1–500 characters/);
  await assert.rejects(ai.publish(actor, 'x'.repeat(501)), /1–500 characters/);
  assert.equal(calls.length, 0);
});
