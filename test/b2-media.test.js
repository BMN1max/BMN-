'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const path = require('node:path');
const { PassThrough } = require('node:stream');

const routes = {};
const signed = [];
const sent = [];
class HeadBucketCommand { constructor(input) { this.input = input; } }
class PutObjectCommand { constructor(input) { this.input = input; } }
class GetObjectCommand { constructor(input) { this.input = input; } }
const fakeClient = {
  send: async command => {
    sent.push(command.input);
    if (command instanceof GetObjectCommand) {
      const body = new PassThrough();
      setImmediate(() => body.end('B2 VIDEO'));
      return { ContentType: 'video/mp4', ContentLength: 8, Body: body };
    }
    return {};
  }
};
const stubs = {
  express: { Router: () => ({
    get: (route, ...handlers) => { routes['GET ' + route] = handlers[handlers.length - 1]; },
    post: (route, ...handlers) => { routes['POST ' + route] = handlers[handlers.length - 1]; }
  }) },
  '@aws-sdk/client-s3': {
    S3Client: function () { return fakeClient; },
    HeadBucketCommand, PutObjectCommand, GetObjectCommand
  },
  '@aws-sdk/s3-request-presigner': {
    getSignedUrl: async (_client, command, options) => {
      signed.push({ input: command.input, options });
      return 'https://b2.example/signed';
    }
  },
  '../supabase': { requireUser: (_req, _res, next) => next && next() }
};
const originalLoad = Module._load;
Module._load = function (request, ...args) {
  return Object.prototype.hasOwnProperty.call(stubs, request) ? stubs[request] : originalLoad.call(this, request, ...args);
};
process.env.B2_KEY_ID = 'key';
process.env.B2_APPLICATION_KEY = 'secret';
process.env.B2_BUCKET_NAME = 'bmn-test';
process.env.B2_S3_ENDPOINT = 'https://s3.example.invalid';
process.env.B2_REGION = 'eu-central-003';
process.env.PUBLIC_API_URL = 'https://staging.example';
require(path.join(__dirname, '..', 'routes', 'b2-media.js'));
Module._load = originalLoad;

const KEY = 'uploads/11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222.mp4';
function response() {
  const headers = {};
  const res = new PassThrough();
  res.statusCode = 200;
  res.headersSent = false;
  res.set = (key, value) => { headers[key] = value; return res; };
  res.status = code => { res.statusCode = code; return res; };
  res.json = body => { res.body = body; res.end(); return res; };
  res.redirect = (code, url) => { res.statusCode = code; res.location = url; res.end(); return res; };
  res.headers = headers;
  return res;
}
function request(query = {}, body = {}, userId = '11111111-1111-4111-8111-111111111111') {
  return { query, body, user: { id: userId }, ip: Math.random().toString(), on() {} };
}

test('B2 diagnostic checks bucket access', async () => {
  const res = response();
  await routes['GET /check'](request(), res);
  assert.equal(res.body.ok, true);
  assert.equal(res.body.storage, 'backblaze-b2');
});

test('B2 presign returns the existing upload contract and B2 playback URL', async () => {
  const res = response();
  await routes['POST /presign-video'](request({}, {
    filename: 'clip.mp4', content_type: 'video/mp4', size_bytes: 1024
  }), res);
  assert.equal(res.body.storage, 'backblaze-b2');
  assert.equal(res.body.upload_url, 'https://b2.example/signed');
  assert.match(res.body.media_url, /\/api\/media-b2\/play\?key=/);
  assert.equal(res.body.headers['Content-Type'], 'video/mp4');
  assert.match(res.body.object_key, /^uploads\/[0-9a-f-]+\/[0-9a-f-]+\.mp4$/i);
});

test('B2 presign rejects unsupported media types and oversized files', async () => {
  let res = response();
  await routes['POST /presign-video'](request({}, { filename: 'x.exe', content_type: 'application/x-msdownload', size_bytes: 10 }), res);
  assert.equal(res.statusCode, 415);
  res = response();
  await routes['POST /presign-video'](request({}, { filename: 'huge.mp4', content_type: 'video/mp4', size_bytes: 999999999 }), res);
  assert.equal(res.statusCode, 413);
});

test('B2 playback rejects malformed object keys and signs valid ones', async () => {
  let res = response();
  await routes['GET /play'](request({ key: '../../secret' }), res);
  assert.equal(res.statusCode, 400);
  res = response();
  await routes['GET /play'](request({ key: KEY }), res);
  assert.equal(res.statusCode, 302);
  assert.equal(res.location, 'https://b2.example/signed');
});

test('B2 original download is restricted to the uploader', async () => {
  let res = response();
  await routes['GET /download-url'](request({ key: KEY }, {}, '33333333-3333-4333-8333-333333333333'), res);
  assert.equal(res.statusCode, 403);
  res = response();
  await routes['GET /download-url'](request({ key: KEY }), res);
  assert.equal(res.body.expires_in, 300);
  assert.equal(res.body.url, 'https://b2.example/signed');
});

test('B2 download link and file stream return downloadable media', async () => {
  let res = response();
  await routes['GET /download-link'](request({ key: KEY, name: 'sample' }), res);
  assert.equal(res.statusCode, 302);
  assert.equal(res.location, 'https://b2.example/signed');
  res = response();
  const chunks = [];
  res.on('data', chunk => chunks.push(chunk));
  await routes['GET /file'](request({ key: KEY, name: 'sample' }), res);
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(Buffer.concat(chunks).toString(), 'B2 VIDEO');
  assert.match(res.headers['Content-Disposition'], /attachment; filename="sample\.mp4"/);
});
