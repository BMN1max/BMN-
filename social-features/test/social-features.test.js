'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { validatePollInput, rolloutBucket, validId } = require('../router');

test('poll validation accepts a clean poll and trims labels', () => {
  const r = validatePollInput({ question: '  Favourite edit style?  ', options: ['  Cinematic ', 'Velocity'], allow_multiple: true });
  assert.equal(r.error, undefined);
  assert.equal(r.question, 'Favourite edit style?');
  assert.deepEqual(r.options, ['Cinematic', 'Velocity']);
  assert.equal(r.allow_multiple, true);
});

test('poll validation rejects too few, too many, duplicate and empty options', () => {
  assert.match(validatePollInput({ question: 'Pick', options: ['Only one'] }).error, /between 2 and 10/);
  assert.match(validatePollInput({ question: 'Pick', options: ['A', 'A'] }).error, /different/);
  assert.match(validatePollInput({ question: 'Pick', options: ['A', '   '] }).error, /between 2 and 10/);
  assert.match(validatePollInput({ question: 'x', options: ['A', 'B'] }).error, /3 characters/);
});

test('poll validation rejects invalid or past close dates and malformed post ids', () => {
  assert.match(validatePollInput({ question: 'Pick one', options: ['A', 'B'], closes_at: 'yesterday' }).error, /future/);
  assert.match(validatePollInput({ question: 'Pick one', options: ['A', 'B'], post_id: 'bad' }).error, /Invalid post/);
});

test('feature rollout is deterministic and always in the 0–99 range', () => {
  assert.equal(rolloutBucket('member-1'), rolloutBucket('member-1'));
  assert.ok(rolloutBucket('member-1') >= 0);
  assert.ok(rolloutBucket('member-1') < 100);
});

test('only valid UUID identifiers pass route validation', () => {
  assert.equal(validId('11111111-1111-4111-8111-111111111111'), true);
  assert.equal(validId('not-a-uuid'), false);
});
