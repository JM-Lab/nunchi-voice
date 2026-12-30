import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ADAPTERS } from '../src/adapters/index.js';
import { defaultSettings } from '../src/lib/fields.js';
import { acceptsTypedKey, checkCredential, readCredential } from '../src/transports/credential.js';
import { createLiveTransport, liveAudioDelivery } from '../src/transports/index.js';

const TRANSPORT_METHODS = ['open', 'send', 'close', 'setMicrophoneMuted'];

test('every engine names a live transport that exists and says how its audio arrives', () => {
  const deliveries = Object.fromEntries(ADAPTERS.map((adapter) => [adapter.id, liveAudioDelivery(adapter)]));
  assert.deepEqual(deliveries, { 'openai-realtime': 'stream', 'openai-live': 'stream', 'gemini-live': 'pcm' });
});

test('every live transport has the same shape and lets the server cut an interrupted answer', () => {
  for (const adapter of ADAPTERS) {
    const transport = createLiveTransport(adapter, {
      getCredential: async () => ({ apiKey: 'test-key' }),
      openMicrophone: async () => ({ getTracks: () => [] }),
    });
    for (const method of TRANSPORT_METHODS) assert.equal(typeof transport[method], 'function', `${adapter.id}.${method}`);
    assert.equal(transport.capabilities.serverTruncates, true, adapter.id);
  }
});

test('a credential is a token, a key, or a plain string key, and anything else is refused', () => {
  assert.deepEqual(readCredential({ token: ' tok ', apiKey: 'key' }), { token: 'tok' });
  assert.deepEqual(readCredential({ apiKey: 'key' }), { apiKey: 'key' });
  assert.deepEqual(readCredential('AIza-plain'), { apiKey: 'AIza-plain' });
  assert.throws(() => readCredential({ token: '  ' }), /error\.noCredential/);
  assert.throws(() => readCredential(null), /error\.noCredential/);
});

test('a host can hand over a function that trades the connection offer for an answer', () => {
  const exchangeSdp = async () => 'v=0 answer';
  assert.deepEqual(readCredential({ exchangeSdp }), { exchangeSdp });
  assert.deepEqual(readCredential({ token: 'tok', exchangeSdp }), { token: 'tok' }, 'a token wins');
});

test('every engine declares the credentials it can connect with, and an engine that needs a server refuses a key before the microphone', async () => {
  const kinds = Object.fromEntries(ADAPTERS.map((adapter) => [adapter.id, adapter.credentialKinds]));
  assert.deepEqual(kinds, {
    'openai-realtime': ['token', 'exchangeSdp', 'apiKey'],
    'openai-live': ['exchangeSdp', 'apiKey'],
    'gemini-live': ['token', 'apiKey'],
  });
  const [gemini, realtime, openaiLive] = ['gemini-live', 'openai-realtime', 'openai-live'].map((id) => ADAPTERS.find((adapter) => adapter.id === id));
  const live = { ...openaiLive, credentialKinds: ['exchangeSdp'] };
  assert.equal(acceptsTypedKey(live), false, 'an engine that only takes a server exchange');
  assert.equal(acceptsTypedKey(realtime), true);
  assert.throws(() => checkCredential(live, { apiKey: 'sk-key' }), /error\.credentialKind/);
  assert.throws(() => checkCredential(gemini, { exchangeSdp: () => '' }), /error\.credentialKind/);
  assert.throws(() => checkCredential(openaiLive, { token: 'ek_short_lived' }), /error\.credentialKind/, 'gpt-live has no short-lived token');
  assert.deepEqual(checkCredential(live, { exchangeSdp: realtime.openRequest }), { exchangeSdp: realtime.openRequest });

  const errors = [];
  const transport = createLiveTransport(live, {
    getCredential: async () => ({ apiKey: 'sk-key' }),
    openMicrophone: async () => assert.fail('the microphone stays closed'),
  });
  await transport.open(live.openRequest(defaultSettings(live.fields)), { onRaw: () => {}, onMessage: () => {}, onError: (message) => errors.push(message) });
  assert.deepEqual(errors, ['error.credentialKind']);
});

test('an http failure reads as its status and the provider words, with the secret taken out', async () => {
  const { httpErrorMessage, readBody, sendRequest } = await import('../src/transports/http.js');
  assert.equal(httpErrorMessage(401, { error: { message: 'Bad key sk-secret-123' } }, 'sk-secret-123'), 'HTTP 401: Bad key [REDACTED]');
  assert.equal(httpErrorMessage(502, '  Bad gateway  ', 'sk-secret-123'), 'HTTP 502: Bad gateway');
  assert.equal(httpErrorMessage(500, '', 'sk-secret-123'), 'HTTP 500');
  assert.equal(httpErrorMessage(500, null, 'sk-secret-123'), 'HTTP 500');
  assert.deepEqual(await readBody({ text: async () => '{"ok":true}' }), { ok: true });
  assert.equal(await readBody({ text: async () => 'plain words' }), 'plain words');
  const logged = [];
  const failing = {
    fetchImpl: async () => {
      throw 'offline';
    },
    url: 'https://example.test/x',
    init: {},
    path: '/x',
    onRaw: (direction, message) => logged.push({ direction, message }),
  };
  await assert.rejects(sendRequest(failing), /error\.unreachable/);
  assert.deepEqual(logged, [{ direction: 'server', message: { type: 'http.failure', path: '/x', message: 'offline' } }]);
  assert.equal(await sendRequest({ ...failing, fetchImpl: async () => 'the response' }), 'the response');
});
