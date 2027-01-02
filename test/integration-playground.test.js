import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mockVoiceClipNames } from '../src/adapters/mock/voice-clips.js';
import { PRICE_TABLE_DATE } from '../src/data/engines.js';
import { createTranslator } from '../src/i18n/index.js';
import { mockContentFor } from '../src/i18n/mock-content.js';
import { createMemoryStorage, installFakeBrowser, settle, until } from './helpers/fake-browser.js';
import { GOOGLE_KEY, METRIC, OPENAI_KEY, mountForTest } from './helpers/playground-harness.js';

const browser = installFakeBrowser();
const { mountPlayground } = await import('../src/nunchi-voice.js');
const ANSWER_SDP = 'v=0 fake answer';
const COMMON_PROMPT = 'Answer in one short sentence.';

browser.route('/mock-voice/', () => ({ status: 200, body: 'fake m4a bytes' }));
browser.route('/v1beta/auth_tokens', () => ({ status: 200, body: { name: 'auth_tokens/playground-test-token-0123456789' } }));
browser.route('/v1/realtime/client_secrets', () => ({ status: 200, body: { value: 'ek_playground_test_secret_0123456789' } }));
browser.route('/v1/realtime/calls', () => ({ status: 201, body: ANSWER_SDP }));
browser.route('/v1/live/sessions', () => ({ status: 201, body: { transport: { type: 'webrtc', sdp: ANSWER_SDP } } }));

const requestsTo = (fragment, since = 0) => browser.requests.slice(since).filter((request) => request.url.includes(fragment));
const lastBody = (fragment) => JSON.parse(requestsTo(fragment).at(-1).body);

test('the first screen offers the demo, and one press plays it with the recorded voice and no key or microphone', async () => {
  const page = mountForTest(browser, mountPlayground, { assetBaseUrl: 'https://cdn.example.test/tools/voice/' });
  await settle(5);
  const clipNames = mockVoiceClipNames(mockContentFor('en')).map((clip) => clip.fileName);
  assert.deepEqual(
    requestsTo('/mock-voice/')
      .slice(-clipNames.length)
      .map((request) => request.url)
      .sort(),
    clipNames.map((fileName) => `https://cdn.example.test/tools/voice/mock-voice/en/${fileName}`).sort(),
    'the clips load from where the bundle is, in the page language',
  );
  const microphonesBefore = browser.microphoneRequests.length;
  page.part('conversation').querySelector('.empty-action').querySelector('button').dispatch('click');
  assert.equal(page.localStorage.getItem('nunchi-voice.connection'), 'mock', 'the choice of demo is remembered');
  assert.equal(page.part('key-dialog').open, false);
  assert.equal(page.isRunning(), true);
  await until(() => page.sessionState() === 'ready', { what: 'the demo to connect' });
  page.say('Hello');
  await until(() => page.bubbles('bot') > 0, { what: 'the demo to answer' });
  const player = browser.audioContexts.at(-1);
  assert.ok(player.sources.length > 0, 'the answer is heard');
  assert.equal(browser.microphoneRequests.length, microphonesBefore, 'the demo never opens the microphone');
  page.pressSession();
  await until(() => !page.isRunning(), { what: 'the demo to end' });
  assert.equal((await page.storedRecords())[0].connectionMode, 'mock');
});

test('a session kept in memory only is still in the history after the language changes', async (context) => {
  const page = mountForTest(browser, mountPlayground, { indexedDB: null, initial: { platformId: 'openai' } });
  context.after(() => page.playground.destroy());
  page.chooseDemo();
  page.pressSession();
  await until(() => page.sessionState() === 'ready', { what: 'the demo to connect' });
  page.say('Hello');
  await until(() => page.bubbles('bot') > 0, { what: 'the demo to answer' });
  page.pressSession();
  await until(() => !page.isRunning(), { what: 'the demo to end' });
  page.part('language-toggle').dispatch('click');
  page.part('history-toggle').dispatch('click');
  await settle();
  assert.equal(page.part('history').querySelectorAll('.record').length, 1);
});

test('the page names the price table it counts with, but not beside a saved total from before the cost lines', async (context) => {
  const page = mountForTest(browser, mountPlayground, { initial: { platformId: 'openai' } });
  context.after(() => page.playground.destroy());
  const costNotes = () =>
    page
      .part('metrics')
      .querySelectorAll('.hint')
      .map((note) => note.textContent.trim());
  assert.match(costNotes().join(), /^Price table \d{4}-\d\d-\d\d \(\w+\)\.$/);
  page.chooseDemo();
  page.pressSession();
  await until(() => page.sessionState() === 'ready', { what: 'the demo to connect' });
  page.say('Hello');
  await until(() => page.metric(METRIC.cost).startsWith('$'), { what: 'the demo to cost something' });
  page.pressSession();
  await until(() => !page.isRunning(), { what: 'the demo to end' });
  await settle();
  const [{ costParts, ...earlierRecord }] = page.fromHost.ended;
  assert.ok(costParts.length > 0);
  const localStorage = createMemoryStorage();
  localStorage.setItem('nunchi-voice.history', JSON.stringify([earlierRecord]));
  const laterPage = mountForTest(browser, mountPlayground, { localStorage });
  context.after(() => laterPage.playground.destroy());
  laterPage.part('history-toggle').dispatch('click');
  await settle(5);
  laterPage.part('history').querySelector('.record-open').dispatch('click');
  await settle();
  assert.match(laterPage.metric(METRIC.cost), /^\$0\.\d{4}$/);
  assert.equal(laterPage.part('metrics').querySelector('.hint'), null);
});

test('a host changes the prices of a mounted page, and they stay when the language changes', (context) => {
  const page = mountForTest(browser, mountPlayground, { catalog: { prices: { mine: { activePerMinute: 1 } }, pricesDate: '2027-01-15' } });
  context.after(() => page.playground.destroy());
  const priceTable = () => page.part('metrics').querySelector('.price-table').textContent;
  assert.match(priceTable(), /2027-01-15/);
  assert.deepEqual(page.playground.setPrices({ prices: { mine: { activePerMinute: 2 } }, pricesDate: '2027-02-01' }), []);
  assert.match(priceTable(), /2027-02-01/);
  assert.deepEqual(page.playground.setPrices({ prices: 'none' }), ['"prices" is missing or is not an object']);
  assert.match(priceTable(), /2027-02-01/, 'the prices in use stay');
  page.part('language-toggle').dispatch('click');
  assert.match(priceTable(), /2027-02-01/);
  page.playground.setPrices(null);
  assert.ok(priceTable().includes(PRICE_TABLE_DATE));
});

test('a price the host got wrong at the start is named in the console', (context) => {
  const warnings = context.mock.method(console, 'warn', () => {});
  const page = mountForTest(browser, mountPlayground, { catalog: { prices: { 'whisper-1': { perMinute: 1 } } } });
  context.after(() => page.playground.destroy());
  assert.deepEqual(
    warnings.mock.calls.map(({ arguments: words }) => words),
    [['catalog.prices: whisper-1: there is no rate called perMinute']],
  );
});

test('microphone processing choices are remembered and used when the microphone opens', async () => {
  const localStorage = createMemoryStorage();
  const first = mountForTest(browser, mountPlayground, { localStorage });
  first.field('field-echoCancellation').dispatch('change', { target: { checked: false } });
  assert.deepEqual(JSON.parse(localStorage.getItem('nunchi-voice.mic')), { echoCancellation: false, noiseSuppression: true, autoGainControl: true });
  first.playground.destroy();
  const second = mountForTest(browser, mountPlayground, { localStorage });
  assert.equal(second.field('field-echoCancellation').checked, false);
  second.pressSession();
  second.typeKey(GOOGLE_KEY);
  await settle(5);
  assert.deepEqual(browser.microphoneRequests.at(-1), { audio: { echoCancellation: false, noiseSuppression: true, autoGainControl: true } });
  second.pressSession();
});

test('a microphone that cannot be opened is said in plain words in the page language, and nothing is sent anywhere', async () => {
  const korean = createTranslator('ko');
  const refusals = [
    ['NotAllowedError', 'google', 'ko', GOOGLE_KEY, `${korean('error.prefix')}: ${korean('error.microphoneDenied')}`],
    ['NotFoundError', 'openai', 'en', OPENAI_KEY, 'Error: No microphone was found. Connect one, then start again.'],
    ['NotReadableError', 'openai', 'en', OPENAI_KEY, 'Error: The microphone could not be opened. Another app may be using it.'],
  ];
  assert.notEqual(korean('error.microphoneDenied'), createTranslator('en')('error.microphoneDenied'), 'the korean sentence is its own');
  for (const [errorName, platformId, language, key, expectedNote] of refusals) {
    const page = mountForTest(browser, mountPlayground, { initial: { platformId }, language });
    const requestsBefore = browser.requests.length;
    const socketsBefore = browser.sockets.length;
    const peersBefore = browser.peers.length;
    browser.refuseMicrophoneOnce(errorName);
    page.pressSession();
    page.field('key-input').value = key;
    page.field('key-input').dispatch('keydown', { key: 'Enter' });
    await settle(5);
    assert.deepEqual(page.notes(), [expectedNote], errorName);
    assert.equal(page.sessionState(), 'failed', errorName);
    assert.equal(page.isRunning(), false, errorName);
    assert.equal(browser.requests.length, requestsBefore, 'the key goes nowhere before the microphone opens');
    assert.equal(browser.sockets.length, socketsBefore);
    assert.equal(browser.peers.length, peersBefore);
  }
});

test('a preset and the common settings follow from engine to engine, and every engine puts them in its own request', async () => {
  const page = mountForTest(browser, mountPlayground, { initial: { platformId: 'google' } });
  page.sessionStorage.setItem('nunchi-voice.key.google', GOOGLE_KEY);
  page.sessionStorage.setItem('nunchi-voice.key.openai', OPENAI_KEY);
  page.choose('preset', 'default.quick');
  page.field('field-instructions').dispatch('input', { target: { value: COMMON_PROMPT } });
  page.choose('field-language', 'ko');

  page.pressSession();
  await settle(5);
  const socket = browser.sockets.at(-1);
  socket.accept();
  const { setup } = socket.sent[0];
  assert.equal(setup.systemInstruction.parts[0].text, COMMON_PROMPT);
  assert.equal(setup.generationConfig.speechConfig.languageCode, 'ko');
  assert.equal(setup.realtimeInputConfig.automaticActivityDetection.silenceDurationMs, 400);
  assert.equal(setup.realtimeInputConfig.automaticActivityDetection.endOfSpeechSensitivity, 'END_SENSITIVITY_HIGH');
  page.pressSession();

  page.choose('platform', 'openai');
  assert.equal(page.field('field-instructions').value, COMMON_PROMPT, 'the prompt came along');
  page.pressSession();
  await settle(5);
  const realtime = lastBody('/v1/realtime/client_secrets').session;
  assert.equal(realtime.instructions, COMMON_PROMPT);
  assert.deepEqual(realtime.audio.input.turn_detection, { type: 'semantic_vad', eagerness: 'high', create_response: true, interrupt_response: true });
  assert.deepEqual(realtime.audio.input.transcription.languages ?? [realtime.audio.input.transcription.language], ['ko']);
  page.pressSession();

  page.choose('model', 'gpt-live-1.2');
  const unusedNote = page
    .part('settings')
    .querySelectorAll('.hint')
    .map((hint) => hint.textContent)
    .find((text) => text.includes('Language'));
  assert.ok(unusedNote, 'the settings say which common values this engine has no use for');
  page.pressSession();
  await settle(5);
  const live = lastBody('/v1/live/sessions').session;
  assert.equal(live.instructions, COMMON_PROMPT);
  assert.equal(live.speech_eagerness, 'high');
  assert.equal('language' in live, false);
  page.pressSession();

  page.choose('platform', 'google');
  assert.equal(page.field('field-language').value, 'ko', 'a value an engine had no use for is still there for the next one');
  const snapshot = page.playground.getSettings();
  assert.equal(snapshot.common.instructions, COMMON_PROMPT);
  assert.equal(JSON.stringify(snapshot).includes(GOOGLE_KEY) || JSON.stringify(snapshot).includes(OPENAI_KEY), false);
});

test('taking the playground off the page during a session ends the session and stops listening to the page', async () => {
  const page = mountForTest(browser, mountPlayground, { initial: { platformId: 'openai' } });
  const listeningBefore = browser.listeningCount('pagehide');
  page.sessionStorage.setItem('nunchi-voice.key.openai', OPENAI_KEY);
  page.pressSession();
  await settle(5);
  const peer = browser.peers.at(-1);
  peer.channel.accept();
  peer.channel.deliver({ type: 'session.created', session: {} });
  assert.equal(page.sessionState(), 'ready');
  page.playground.destroy();
  assert.equal(peer.closed, true);
  assert.equal(browser.microphones.at(-1).stopped, true);
  assert.equal(browser.listeningCount('pagehide'), listeningBefore - 1);
  assert.equal(page.host.descendants().length, 0, 'nothing is left in the host element');
  peer.channel.deliver({ type: 'error', error: { message: 'late message' } });
  browser.firePage('pagehide');
});

test('a start the page has to refuse closes the saved session that was open, in every panel', async () => {
  const page = mountForTest(browser, mountPlayground, { features: { keyInput: false }, initial: { platformId: 'openai' } });
  page.chooseDemo();
  page.pressSession();
  await until(() => page.sessionState() === 'ready', { what: 'the demo to connect' });
  page.say('Hello');
  await until(() => page.bubbles('bot') > 0, { what: 'the demo to answer' });
  page.pressSession();
  await until(() => !page.isRunning(), { what: 'the demo to end' });
  page.part('connection-switch').querySelectorAll('button')[0].dispatch('click');
  page.part('history-toggle').dispatch('click');
  await settle();
  page.part('history').querySelector('.record-open').dispatch('click');
  await settle();
  assert.match(page.notes()[0], /^Saved session: /);
  assert.ok(page.logTypes().length > 0, 'the saved events are listed');
  page.pressSession();
  assert.deepEqual(page.notes(), ['This page has no OpenAI key, so it cannot connect.']);
  assert.deepEqual(page.logTypes(), [], 'the events of the saved session leave with it');
  assert.equal(page.isRunning(), false);
  page.playground.destroy();
});

test('sound that is turned off stays off for the next session, on both kinds of playback', async () => {
  const page = mountForTest(browser, mountPlayground, { initial: { platformId: 'google' } });
  page.sessionStorage.setItem('nunchi-voice.key.google', GOOGLE_KEY);
  page.part('sound-toggle').dispatch('click');
  assert.equal(page.part('sound-toggle').dataset.muted, 'true');
  page.pressSession();
  await settle(5);
  const playerGain = browser.audioContexts.at(-1).gains[0];
  assert.equal(playerGain.gain.value, 0, 'the player starts muted');
  page.part('sound-toggle').dispatch('click');
  assert.ok(playerGain.gain.value > 0);
  page.pressSession();
});
