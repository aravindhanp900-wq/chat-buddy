import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import { createFetchHandler, createRateLimiter, createRequestHandler, sanitizeLiveOptions } from '../server/index.mjs';

async function invokeHandler(handler, { method = 'GET', url = '/', body } = {}) {
  const req = new EventEmitter();
  req.method = method;
  req.url = url;
  req.headers = { host: 'localhost' };
  req.socket = { remoteAddress: '127.0.0.1' };
  req.destroy = () => {};

  let statusCode = 200;
  let headers = {};
  let rawBody = '';

  const res = {
    writeHead(code, hdrs = {}) {
      statusCode = code;
      headers = hdrs;
    },
    end(chunk = '') {
      rawBody += Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk);
    },
  };

  const pending = handler(req, res);
  if (body !== undefined) {
    req.emit('data', Buffer.from(JSON.stringify(body), 'utf8'));
  }
  req.emit('end');
  await pending;

  return {
    status: statusCode,
    headers,
    json: () => JSON.parse(rawBody),
  };
}

test('sanitizeLiveOptions falls back to safe defaults for invalid voice or language', () => {
  const safe = sanitizeLiveOptions({
    voiceName: 'InvalidVoice',
    language: 'en-US; DROP TABLE',
    recentContext: '  hello context  ',
  });

  assert.equal(safe.voiceName, 'Aoede');
  assert.equal(safe.language, 'en-US');
  assert.equal(safe.recentContext, 'hello context');

  const valid = sanitizeLiveOptions({
    voiceName: 'Kore',
    language: 'ja-JP',
    resumptionHandle: 'handle_123',
  });
  assert.equal(valid.voiceName, 'Kore');
  assert.equal(valid.language, 'ja-JP');
  assert.equal(valid.resumptionHandle, 'handle_123');
});

test('createRateLimiter enforces maxRequests per window and recovers after window', () => {
  const limiter = createRateLimiter({ windowMs: 1000, maxRequests: 2 });
  assert.equal(limiter.check('ip1', 100).allowed, true);
  assert.equal(limiter.check('ip1', 200).allowed, true);
  const blocked = limiter.check('ip1', 300);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.retryAfterSeconds >= 1, true);
  assert.equal(limiter.check('ip1', 1300).allowed, true);
});

test('server endpoints validate config, mint ephemeral token via SDK adapter, and proxy chat/transcribe', async () => {
  const handler = createRequestHandler({
    apiKey: 'test-server-only-key',
    aiFactory: () => ({
      authTokens: {
        create: async () => ({ name: 'auth_tokens/ephemeral_test_123' }),
      },
      models: {
        generateContent: async ({ contents }) => {
          const hasInline = JSON.stringify(contents).includes('inlineData');
          return {
            text: hasInline ? 'Transcribed hello from Gemini' : 'Hello from Gemini server!',
          };
        },
      },
    }),
  });

  const healthRes = await invokeHandler(handler, { method: 'GET', url: '/api/health' });
  assert.equal(healthRes.status, 200);
  const health = healthRes.json();
  assert.equal(health.configured, true);
  assert.equal(health.ok, true);

  const tokenRes = await invokeHandler(handler, {
    method: 'POST',
    url: '/api/live-token',
    body: { voiceName: 'Puck', language: 'es-ES' },
  });
  assert.equal(tokenRes.status, 200);
  const tokenPayload = tokenRes.json();
  assert.equal(tokenPayload.token, 'auth_tokens/ephemeral_test_123');
  assert.equal(tokenPayload.voiceName, 'Puck');
  assert.equal(tokenPayload.language, 'es-ES');
  assert.equal(tokenPayload.apiVersion, 'v1alpha');

  const chatRes = await invokeHandler(handler, {
    method: 'POST',
    url: '/api/chat',
    body: {
      prompt: 'Summarize attached doc',
      attachments: [{ name: 'notes.txt', textContent: 'Line 1' }],
    },
  });
  assert.equal(chatRes.status, 200);
  assert.equal(chatRes.json().reply, 'Hello from Gemini server!');

  const transcribeRes = await invokeHandler(handler, {
    method: 'POST',
    url: '/api/transcribe',
    body: { audioBase64: 'AAAA', mimeType: 'audio/webm', language: 'en-US' },
  });
  assert.equal(transcribeRes.status, 200);
  assert.equal(transcribeRes.json().transcript, 'Transcribed hello from Gemini');
});

test('server returns 503 when GEMINI_API_KEY is missing', async () => {
  const handler = createRequestHandler({ apiKey: '' });
  const res = await invokeHandler(handler, {
    method: 'POST',
    url: '/api/live-token',
    body: {},
  });
  assert.equal(res.status, 503);
  assert.match(res.json().error, /GEMINI_API_KEY/);
});

test('createFetchHandler handles Vercel Web Request/Response endpoints', async () => {
  const healthHandler = createFetchHandler({
    route: '/api/health',
    apiKey: 'test-key',
  });
  const healthRes = await healthHandler(new Request('https://chat-buddy-pi.vercel.app/api/health'));
  assert.equal(healthRes.status, 200);
  const healthJson = await healthRes.json();
  assert.equal(healthJson.ok, true);
  assert.equal(healthJson.configured, true);

  const chatHandler = createFetchHandler({
    route: '/api/chat',
    apiKey: 'test-key',
    aiFactory: () => ({
      models: {
        generateContent: async () => ({ text: 'Vercel reply OK' }),
      },
    }),
  });

  const badJsonRes = await chatHandler(
    new Request('https://chat-buddy-pi.vercel.app/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{invalid-json',
    }),
  );
  assert.equal(badJsonRes.status, 400);

  const chatRes = await chatHandler(
    new Request('https://chat-buddy-pi.vercel.app/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: 'hi' }),
    }),
  );
  assert.equal(chatRes.status, 200);
  assert.equal((await chatRes.json()).reply, 'Vercel reply OK');
});

test('Vercel api/* entrypoints expose valid fetch handlers', async () => {
  const modules = await Promise.all([
    import('../api/health.js'),
    import('../api/chat.js'),
    import('../api/live-token.js'),
    import('../api/transcribe.js'),
  ]);
  for (const mod of modules) {
    assert.equal(typeof mod.default?.fetch, 'function');
  }
  const res = await modules[0].default.fetch(new Request('https://example.com/api/health'));
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
});
