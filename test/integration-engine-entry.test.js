import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSessionAudio, openMicrophone } from '../src/audio.js';
import {
  createDemoTransport,
  createLiveTransport,
  createMetrics,
  createSession,
  defaultSettings,
  findAdapter,
  liveAudioDelivery,
  loadDemoVoice,
  MODEL_PRICES,
} from '../src/engine.js';
import { mockContentFor } from '../src/i18n/mock-content.js';
import { installFakeBrowser, settle, until } from './helpers/fake-browser.js';

const browser = installFakeBrowser();
const API_KEY = 'engine-entry-test-key-0123456789';
const MIC_SETTINGS = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
const SILENT_PCM = Buffer.from(new Int16Array(2400).buffer).toString('base64');
const ENDED_STATES = ['failed', 'closed'];

browser.route('/mock-voice/', () => ({ status: 200, body: 'fake m4a bytes' }));
browser.route('/v1beta/auth_tokens', () => ({ status: 200, body: { name: 'auth_tokens/engine-entry-token-0123456789' } }));
browser.route('/v1/realtime/client_secrets', () => ({ status: 200, body: { value: 'ek_engine_entry_secret_0123456789' } }));
browser.route('/v1/realtime/calls', () => ({ status: 201, body: 'v=0 fake answer' }));

function startLiveSession(adapterId) {
  const adapter = findAdapter(adapterId);
  const settings = defaultSettings(adapter.fields);
  const audio = createSessionAudio();
  audio.beginLive();
  if (liveAudioDelivery(adapter) === 'pcm') audio.beginPcmPlayback();
  const transport = createLiveTransport(adapter, {
    getCredential: () => ({ apiKey: API_KEY }),
    openMicrophone: () => openMicrophone(MIC_SETTINGS),
    audioContext: audio.liveContext(),
    onRemoteStream: (stream) => audio.attachRemoteStream(stream),
  });
  const session = createSession({ adapter, settings, transport, prices: MODEL_PRICES[settings.model] });
  const metrics = createMetrics();
  const seen = { events: [], costs: [] };
  session.on('audio', ({ pcmBase64 }) => audio.enqueuePcm(pcmBase64));
  session.on('cost', (cost) => seen.costs.push(cost));
  session.on('event', (event) => {
    metrics.record(event);
    seen.events.push(event);
    if (event.type === 'interrupted') audio.flush();
    if (event.type === 'state' && ENDED_STATES.includes(event.state)) audio.end();
  });
  session.start();
  return { session, seen, metrics };
}

const states = (seen) => seen.events.filter((event) => event.type === 'state').map((event) => event.state);
const finals = (seen, type) => seen.events.filter((event) => event.type === type).map((event) => event.text);

test('the engine and audio entries alone hold a spoken gemini turn, with no screen', async () => {
  const contextsBefore = browser.audioContexts.length;
  const { session, seen, metrics } = startLiveSession('gemini-live');
  await settle(5);
  const socket = browser.sockets.at(-1);
  socket.accept();
  socket.deliver({ setupComplete: {} });
  await settle(5);
  assert.deepEqual(states(seen), ['connecting', 'connected', 'ready']);
  const [liveContext, playerContext] = browser.audioContexts.slice(contextsBefore);
  assert.deepEqual(
    liveContext.workletModules.map((url) => url.split('/').at(-1)),
    ['pcm-capture-worklet.js'],
    'the worklet loads from next to the engine file',
  );
  browser.microphoneTaps.at(-1).hear(new Float32Array(48000).fill(0.2));
  assert.equal(Object.keys(socket.sent.at(-1).realtimeInput)[0], 'audio');

  socket.deliver({ serverContent: { inputTranscription: { text: 'Hello' } } });
  socket.deliver({ serverContent: { modelTurn: { parts: [{ inlineData: { mimeType: 'audio/pcm;rate=24000', data: SILENT_PCM } }] } } });
  socket.deliver({ serverContent: { outputTranscription: { text: 'Hi there.' } } });
  socket.deliver({ serverContent: { turnComplete: true } });
  socket.deliver({
    usageMetadata: { promptTokensDetails: [{ modality: 'AUDIO', tokenCount: 100 }], responseTokensDetails: [{ modality: 'AUDIO', tokenCount: 200 }] },
  });
  assert.deepEqual(finals(seen, 'user.final'), ['Hello']);
  assert.deepEqual(finals(seen, 'bot.final'), ['Hi there.']);
  assert.equal(playerContext.sources.length, 1, 'the answer is queued on the player');
  assert.ok(seen.costs.at(-1) > 0);
  assert.equal(metrics.summary().botTurns, 1);

  session.close();
  assert.equal(states(seen).at(-1), 'closed');
  assert.equal(socket.closed, true);
  assert.equal(browser.microphones.at(-1).stopped, true);
  assert.equal(liveContext.closed && playerContext.closed, true, 'the sound is let go with the session');
  assert.equal(JSON.stringify(seen).includes(API_KEY), false);
});

test('the same wiring plays an openai answer from the remote stream', async () => {
  const contextsBefore = browser.audioContexts.length;
  const { session, seen } = startLiveSession('openai-realtime');
  await settle(5);
  const peer = browser.peers.at(-1);
  peer.channel.accept();
  peer.sendRemoteTrack();
  peer.channel.deliver({ type: 'session.created', session: {} });
  assert.deepEqual(states(seen), ['connecting', 'connected', 'ready']);
  const [liveContext] = browser.audioContexts.slice(contextsBefore);
  assert.equal(browser.audioContexts.length, contextsBefore + 1, 'a stream engine needs no pcm player');
  assert.deepEqual(
    liveContext.streamSources.map((source) => source.stream.id),
    ['remote-audio'],
    'the remote stream is on the meter and plays',
  );
  assert.equal(session.sendText('Hello'), true);
  assert.deepEqual(peer.channel.sentTypes(), ['conversation.item.create', 'response.create']);
  session.close();
  assert.equal(peer.closed, true);
});

test('a pcm transport that is given no audio context makes one for the microphone and closes it again', async () => {
  const adapter = findAdapter('gemini-live');
  const contextsBefore = browser.audioContexts.length;
  const errors = [];
  const transport = createLiveTransport(adapter, { getCredential: () => ({ apiKey: API_KEY }), openMicrophone: () => openMicrophone(MIC_SETTINGS) });
  const session = createSession({ adapter, settings: defaultSettings(adapter.fields), transport });
  session.on('event', (event) => {
    if (event.type === 'error') errors.push(event.message);
  });
  session.start();
  await settle(5);
  const socket = browser.sockets.at(-1);
  socket.accept();
  socket.deliver({ setupComplete: {} });
  await settle(5);
  assert.deepEqual(errors, []);
  const [ownContext] = browser.audioContexts.slice(contextsBefore);
  assert.equal(browser.audioContexts.length, contextsBefore + 1);
  browser.microphoneTaps.at(-1).hear(new Float32Array(48000).fill(0.2));
  assert.equal(Object.keys(socket.sent.at(-1).realtimeInput)[0], 'audio');
  session.close();
  assert.equal(ownContext.closed, true);
});

test('the demo voice loads from next to the bundle and plays through a demo transport', async () => {
  const voice = await loadDemoVoice('ko', { assetBaseUrl: 'https://cdn.example.test/voice/' });
  const content = mockContentFor('ko');
  assert.equal(voice.size, content.dialogue.length + 3);
  assert.ok(voice.get(content.dialogue[0].bot) instanceof Float32Array);
  assert.ok(browser.requests.at(-1).url.startsWith('https://cdn.example.test/voice/mock-voice/ko/'));
  const fallback = await loadDemoVoice('fr', { assetBaseUrl: 'https://cdn.example.test/voice/' });
  assert.ok(browser.requests.at(-1).url.includes('/mock-voice/en/'), 'a language with no recording plays the english one');
  assert.equal(fallback.size, mockContentFor('en').dialogue.length + 3);

  const adapter = findAdapter('gemini-live');
  const session = createSession({ adapter, settings: defaultSettings(adapter.fields), transport: createDemoTransport(adapter.id, { language: 'ko', voice }) });
  const heard = [];
  const answers = [];
  let ready = false;
  session.on('audio', ({ pcmBase64 }) => heard.push(pcmBase64));
  session.on('event', (event) => {
    if (event.type === 'state' && event.state === 'ready') ready = true;
    if (event.type === 'bot.final') answers.push(event.text);
  });
  session.start();
  await until(() => ready, { what: 'the demo to connect' });
  session.sendText('Hello');
  await until(() => answers.length > 0, { what: 'the typed answer' });
  session.close();
  assert.equal(answers[0], content.typedReply);
  const heardBytes = heard.reduce((total, chunk) => total + Buffer.from(chunk, 'base64').length, 0);
  assert.equal(heardBytes, voice.get(content.typedReply).length * 2, 'what plays is the recorded clip, as 16-bit sound');
});
