import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findAdapter } from '../src/adapters/index.js';
import { defaultSettings } from '../src/lib/fields.js';
import { createCredentials } from '../src/playground/credentials.js';
import { callHost, inspectorOptions, inspectorWords, readFeatures, readOptions } from '../src/playground/options.js';

const TYPED_KEY = 'typed-key-for-tests-9876';
const realtime = findAdapter('openai-realtime');
const settings = defaultSettings(realtime.fields);

function collectReportedErrors(context) {
  const reported = [];
  const original = globalThis.reportError;
  globalThis.reportError = (error) => reported.push(error.message);
  context.after(() => {
    globalThis.reportError = original;
  });
  return reported;
}

function credentialsWith({ sources = {}, keyInput = true, stored = {} } = {}) {
  const keyStore = { read: (platformId) => stored[platformId] ?? '' };
  return createCredentials({ sources, keyInput, keyStore });
}

const request = (platformId, signal = new AbortController().signal) => ({ platformId, adapter: realtime, settings, signal });

test('with nothing from the host the key a person typed is used, and only its last four letters are shown', async () => {
  const credentials = credentialsWith({ stored: { openai: TYPED_KEY } });
  assert.deepEqual(credentials.keyState('openai'), { kind: 'stored', lastFour: '9876', canEdit: true });
  assert.deepEqual(credentials.keyState('google'), { kind: 'missing', canEdit: true });
  assert.equal(credentials.has('openai'), true);
  assert.equal(credentials.has('google'), false);
  assert.deepEqual(await credentials.resolve(request('openai')), { apiKey: TYPED_KEY });
  assert.equal(JSON.stringify(credentials.keyState('openai')).includes(TYPED_KEY), false);
});

test('with key input off a stored key is ignored and cannot be edited', async () => {
  const credentials = credentialsWith({ keyInput: false, stored: { openai: TYPED_KEY } });
  assert.deepEqual(credentials.keyState('openai'), { kind: 'missing', canEdit: false });
  assert.deepEqual(await credentials.resolve(request('openai')), { apiKey: '' });
});

test('a value from the host wins over a typed key, and a null entry means the host gives nothing', async () => {
  const credentials = credentialsWith({ sources: { openai: { token: 'host-token' }, google: null }, stored: { openai: TYPED_KEY, google: TYPED_KEY } });
  assert.deepEqual(credentials.keyState('openai'), { kind: 'injected', canEdit: false });
  assert.deepEqual(await credentials.resolve(request('openai')), { token: 'host-token' });
  assert.equal(credentials.keyState('google').kind, 'stored');
  assert.equal(credentialsWith({ sources: 'not an object' }).keyState('openai').kind, 'missing');
});

test('a host function is asked at each start with the engine, the model and the request', async () => {
  const asked = [];
  const credentials = credentialsWith({
    sources: {
      openai: (context) => {
        asked.push(context);
        return { token: 'fresh' };
      },
    },
  });
  const { signal } = new AbortController();
  assert.deepEqual(await credentials.resolve(request('openai', signal)), { token: 'fresh' });
  assert.equal(asked[0].platformId, 'openai');
  assert.equal(asked[0].adapterId, 'openai-realtime');
  assert.equal(asked[0].model, settings.model);
  assert.deepEqual(asked[0].sessionRequest, realtime.openRequest(settings));
  assert.equal(asked[0].signal, signal);
});

test('a failing host function becomes one fixed message, and the detail is reported only when not cancelled', async (context) => {
  const reported = collectReportedErrors(context);
  const credentials = credentialsWith({
    sources: {
      openai: async () => {
        throw new Error('host detail');
      },
    },
  });
  await assert.rejects(credentials.resolve(request('openai')), /^Error: error\.hostCredentials$/);
  assert.deepEqual(reported, ['host detail']);
  const cancelled = new AbortController();
  cancelled.abort();
  await assert.rejects(credentials.resolve(request('openai', cancelled.signal)), /error\.hostCredentials/);
  assert.deepEqual(reported, ['host detail'], 'a cancelled request is not an error to report');
});

test('an engine that cannot take a typed key needs the host unless the host gives a credential', () => {
  const serverOnly = { ...realtime, credentialKinds: ['exchangeSdp'] };
  assert.equal(credentialsWith().needsServer('openai', serverOnly), true);
  assert.equal(credentialsWith({ sources: { openai: { exchangeSdp: async () => '' } } }).needsServer('openai', serverOnly), false);
  assert.equal(credentialsWith().needsServer('openai', realtime), false);
});

test('options get defaults, a storage that throws is tolerated, and features are on unless a host turns them off', () => {
  const config = readOptions({}, 'https://example.test/assets/');
  assert.equal(config.assetBaseUrl, 'https://example.test/assets/');
  assert.equal(config.storagePrefix, 'nunchi-voice');
  assert.equal(config.language, null);
  assert.deepEqual(config.presets, []);
  assert.deepEqual(config.features, {
    keyInput: true,
    demo: true,
    history: true,
    about: true,
    comparison: true,
    usage: true,
    dictation: true,
    defaultPresets: true,
    tools: true,
    sampleTools: true,
    mcpServers: true,
    mcpRegistry: true,
  });
  assert.equal(config.onSessionEnd, null);
  const custom = readOptions({ assetBaseUrl: '/static/', storagePrefix: 'mine', features: { demo: false, history: 'no', unknown: true } }, 'unused');
  assert.equal(custom.assetBaseUrl, '/static/');
  assert.equal(custom.storagePrefix, 'mine');
  assert.equal(custom.features.demo, false);
  assert.equal(custom.features.history, true, 'a value that is not a boolean keeps the default');
  assert.equal('unknown' in custom.features, false);
  assert.deepEqual(readFeatures(null), config.features);
});

test('a host callback that throws is reported and does not stop the page', (context) => {
  const reported = collectReportedErrors(context);
  const received = [];
  callHost((value) => received.push(value), 'first');
  callHost(() => {
    throw new Error('host bug');
  }, 'second');
  callHost(null, 'third');
  callHost('not a function', 'fourth');
  assert.deepEqual(received, ['first']);
  assert.deepEqual(reported, ['host bug']);
});

test('the server window shows what the host allows: its own registry, its sign-in client, or its servers only', () => {
  const optionsFor = (options) => inspectorOptions(readOptions(options, 'https://cdn.example.test/'));
  assert.deepEqual(optionsFor({}), { icons: true });
  assert.deepEqual(optionsFor({ mcpRegistryUrl: 'https://registry.example.test/v0.1/servers', mcpOAuth: { clientName: 'Voice Lab' } }), {
    icons: true,
    registry: 'https://registry.example.test/v0.1/servers',
    oauth: { clientName: 'Voice Lab' },
  });
  assert.deepEqual(
    optionsFor({ features: { mcpRegistry: false }, mcpRegistryUrl: 'https://registry.example.test/' }),
    { icons: false, registry: false },
    'without the registry no other site is asked for a picture',
  );
  assert.deepEqual(optionsFor({ features: { mcpServers: false } }), { layout: ['servers'], icons: false, registry: false });
});

test('the host words of the server window follow the language of the window', () => {
  const strings = {
    en: { 'app.title': 'Voice Lab', 'mcpWindow.tokenNote': 'Kept until you close both tabs.', 'mcpWindow.add': 'Add yours' },
    ko: { 'mcpWindow.ours': 'Korean list', 'mcpWindow.tokenNote': 7 },
    ja: { 'mcpWindow.add': 'Japanese add' },
  };
  assert.deepEqual(inspectorWords(strings, ['en', 'en']), { tokenNote: 'Kept until you close both tabs.', add: 'Add yours' });
  assert.deepEqual(inspectorWords(strings, ['ko', 'ko']), { ours: 'Korean list' }, 'no English word on a Korean window');
  assert.deepEqual(inspectorWords(strings, ['en', 'ja']), { tokenNote: 'Kept until you close both tabs.', add: 'Japanese add' });
  assert.deepEqual(inspectorWords({}, ['en', 'en']), {});
});
