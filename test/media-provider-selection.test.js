'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { providerOrder } = require('../lib/media-provider-selection');

const both = {
  R2_ACCOUNT_ID: 'account',
  R2_ACCESS_KEY_ID: 'r2-key',
  R2_SECRET_ACCESS_KEY: 'r2-secret',
  R2_BUCKET_NAME: 'r2-bucket',
  B2_KEY_ID: 'b2-key',
  B2_APPLICATION_KEY: 'b2-secret',
  B2_BUCKET_NAME: 'b2-bucket',
  B2_S3_ENDPOINT: 'https://s3.example.invalid',
  B2_REGION: 'eu-central-003'
};

test('default weights distribute across both configured providers', () => {
  assert.deepEqual(providerOrder(both, () => 0.1), ['r2', 'b2']);
  assert.deepEqual(providerOrder(both, () => 0.9), ['b2', 'r2']);
});

test('configured weights control the first provider', () => {
  assert.deepEqual(providerOrder({ ...both, R2_UPLOAD_WEIGHT: '80', B2_UPLOAD_WEIGHT: '20' }, () => 0.79), ['r2', 'b2']);
  assert.deepEqual(providerOrder({ ...both, R2_UPLOAD_WEIGHT: '80', B2_UPLOAD_WEIGHT: '20' }, () => 0.81), ['b2', 'r2']);
});

test('zero weight disables a provider', () => {
  assert.deepEqual(providerOrder({ ...both, R2_UPLOAD_WEIGHT: '0', B2_UPLOAD_WEIGHT: '100' }, () => 0.5), ['b2']);
});

test('uses the only fully configured provider', () => {
  const onlyB2 = Object.fromEntries(Object.entries(both).filter(([key]) => !key.startsWith('R2_')));
  assert.deepEqual(providerOrder(onlyB2), ['b2']);
});

test('rejects when no configured provider has a positive weight', () => {
  assert.throws(() => providerOrder({ ...both, R2_UPLOAD_WEIGHT: '0', B2_UPLOAD_WEIGHT: '0' }), /No media storage provider/);
});

test('ignores incomplete provider configuration', () => {
  const incomplete = { ...both };
  delete incomplete.B2_APPLICATION_KEY;
  assert.deepEqual(providerOrder(incomplete, () => 0.5), ['r2']);
});
