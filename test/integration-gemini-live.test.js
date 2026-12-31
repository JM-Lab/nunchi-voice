import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeBrowser, settle } from './helpers/fake-browser.js';
import { installFakeRecording, removeFakeRecording } from './helpers/fake-recording.js';
import { GOOGLE_KEY, METRIC, mountForTest, secretsIn } from './helpers/playground-harness.js';

const browser = installFakeBrowser();
const { mountPlayground } = await import('../src/nunchi-voice.js');
const ISSUED_TOKEN = 'auth_tokens/integration-issued-token-0123456789';
const SILENT_PCM = Buffer.from(new Int16Array(2400).buffer).toString('base64');
const ONE_SECOND_AT_48K = new Float32Array(48000).fill(0.25);

browser.route('/v1beta/auth_tokens', ({ options }) =>
  options.headers['x-goog-api-key'] === GOOGLE_KEY
    ? { status: 200, body: { name: ISSUED_TOKEN, expireTime: '2026-12-22T10:30:00Z' } }
    : { status: 400, body: { error: { code: 400, message: `API key not valid: ${options.headers['x-goog-api-key']}`, status: 'INVALID_ARGUMENT' } } },
);

function mountGemini(options = {}) {
  return mountForTest(browser, mountPlayground, { initial: { platformId: 'google' }, ...options });
}

async function startGemini(options = {}) {
  const page = mountGemini(options);
  page.pressSession();
  if (page.part('key-dialog').open) page.typeKey(GOOGLE_KEY);
  await settle(5);
  const socket = browser.sockets.at(-1);
  socket.accept();
  socket.deliver({ setupComplete: {} });
  await settle(5);
  return { page, socket, microphoneTap: browser.microphoneTaps.at(-1) };
}

function callerSpeaks(socket, text) {
  socket.deliver({ voiceActivity: { type: 'ACTIVITY_START', audioOffset: '0.500s' } });
  socket.deliver({ serverContent: { inputTranscription: { text } } });
  socket.deliver({ voiceActivity: { type: 'ACTIVITY_END', audioOffset: '1.700s' } });
}

function modelAnswers(socket, text) {
  socket.deliver({ serverContent: { modelTurn: { parts: [{ inlineData: { mimeType: 'audio/pcm;rate=24000', data: SILENT_PCM } }] } } });
  socket.deliver({ serverContent: { outputTranscription: { text } } });
}

function modelFinishes(socket) {
  socket.deliver({ serverContent: { turnComplete: true } });
  socket.deliver({
    usageMetadata: {
      promptTokensDetails: [
        { modality: 'AUDIO', tokenCount: 400 },
        { modality: 'TEXT', tokenCount: 60 },
      ],
      responseTokensDetails: [{ modality: 'AUDIO', tokenCount: 900 }],
    },
  });
}

const sentKinds = (socket) =>
  socket.sent.map((message) =>
    Object.keys(message)[0] === 'realtimeInput' ? `realtimeInput.${Object.keys(message.realtimeInput)[0]}` : Object.keys(message)[0],
  );

test('a typed key buys a one-use token, the socket opens with it, and a spoken turn runs end to end', async () => {
  const { page, socket, microphoneTap } = await startGemini();
  const tokenRequest = browser.requests.at(-1);
  assert.equal(tokenRequest.url, 'https://generativelanguage.googleapis.com/v1beta/auth_tokens');
  assert.equal(tokenRequest.headers['x-goog-api-key'], GOOGLE_KEY);
  assert.equal(JSON.parse(tokenRequest.body).uses, 1);
  assert.ok(socket.url.endsWith(`BidiGenerateContentConstrained?access_token=${encodeURIComponent(ISSUED_TOKEN)}`));
  assert.equal(socket.url.includes(GOOGLE_KEY), false, 'the key never rides on the socket address');
  assert.equal(socket.sent[0].setup.model, 'models/gemini-4-live');
  assert.deepEqual(socket.sent[0].setup.sessionResumption, {});
  assert.equal(page.sessionState(), 'ready');

  microphoneTap.hear(ONE_SECOND_AT_48K);
  const [, firstChunk] = socket.sent;
  assert.equal(firstChunk.realtimeInput.audio.mimeType, 'audio/pcm;rate=16000');
  assert.equal(Buffer.from(firstChunk.realtimeInput.audio.data, 'base64').length, 32000, 'one second of 16 kHz 16-bit sound');

  callerSpeaks(socket, 'What is the weather?');
  modelAnswers(socket, 'Sunny and ');
  modelAnswers(socket, 'warm.');
  assert.deepEqual(page.bubbleTexts('user'), ['What is the weather?']);
  assert.deepEqual(page.bubbleTexts('bot'), ['Sunny and warm.']);
  modelFinishes(socket);
  assert.equal(page.metric(METRIC.botTurns), '1');
  assert.match(page.metric(METRIC.lastLatency), /s$/);
  assert.match(page.metric(METRIC.cost), /^\$0\.0/);
  assert.equal(browser.audioContexts.at(-1).sources.length, 2, 'both sound chunks are queued to play');

  page.pressSession();
  assert.equal(page.sessionState(), 'closed');
  assert.equal(socket.closed, true);
  assert.equal(browser.microphones.at(-1).stopped, true);
  const [record] = await page.storedRecords();
  assert.equal(record.adapterId, 'gemini-live');
  assert.deepEqual(
    record.turns.map((turn) => [turn.role, turn.text]),
    [
      ['user', 'What is the weather?'],
      ['bot', 'Sunny and warm.'],
    ],
  );
  const kept = await page.everythingKept();
  assert.deepEqual(secretsIn(kept), []);
  assert.equal(kept.includes(ISSUED_TOKEN), false);
  assert.equal(kept.includes(SILENT_PCM), false, 'sound is not kept in the record or the log');
});

test('tokens the server counts without naming their kind leave the cost open, on the screen, in the list and in the opened record', async () => {
  const { page, socket } = await startGemini();
  callerSpeaks(socket, 'Hello?');
  modelAnswers(socket, 'Hi.');
  socket.deliver({ usageMetadata: { promptTokenCount: 3889, promptTokensDetails: [{ modality: 'TEXT', tokenCount: 943 }] } });
  const leftOut = 'Left out because its price is not known: 2,946 input tokens of an unknown kind.';
  const costNote = () => page.part('metrics').querySelector('.hint').textContent;
  assert.equal(page.metric(METRIC.cost), '$0.0007 or more');
  assert.equal(costNote(), leftOut);
  page.pressSession();
  const [record] = await page.storedRecords();
  assert.deepEqual(
    record.costParts.map(({ usage, missing }) => [usage.inputOtherTokens, missing]),
    [[2946, ['otherInputPerMillion']]],
  );
  assert.deepEqual(page.fromHost.ended[0].costParts, record.costParts);

  page.pressSession();
  await settle(5);
  assert.equal(page.metric(METRIC.cost), '-', 'a new session starts from nothing');
  page.pressSession();
  page.part('history-toggle').dispatch('click');
  await settle();
  const saved = page.part('history').querySelector('.record-open');
  assert.match(saved.textContent, /\$0\.0007 or more/);
  saved.dispatch('click');
  await settle();
  assert.equal(page.metric(METRIC.cost), '$0.0007 or more');
  assert.equal(costNote(), leftOut);
});

test('typed text goes as realtime text, and muting the microphone tells the server the stream paused', async () => {
  const { page, socket, microphoneTap } = await startGemini();
  page.say('Hello there');
  assert.deepEqual(socket.sent.at(-1), { realtimeInput: { text: 'Hello there' } });
  assert.deepEqual(page.bubbleTexts('user'), ['Hello there']);
  page.part('mic-toggle').dispatch('click');
  assert.deepEqual(socket.sent.at(-1), { realtimeInput: { audioStreamEnd: true } });
  assert.equal(browser.microphones.at(-1).enabled, false);
  const sentBefore = socket.sent.length;
  microphoneTap.hear(ONE_SECOND_AT_48K);
  assert.equal(socket.sent.length, sentBefore, 'a muted microphone sends nothing');
  page.part('mic-toggle').dispatch('click');
  microphoneTap.hear(ONE_SECOND_AT_48K);
  assert.equal(sentKinds(socket).at(-1), 'realtimeInput.audio');
  page.pressSession();
});

test('speech over an answer cuts it and marks it interrupted', async () => {
  const { page, socket } = await startGemini();
  callerSpeaks(socket, 'Tell me a story');
  modelAnswers(socket, 'Once upon a time');
  socket.deliver({ voiceActivity: { type: 'ACTIVITY_START', audioOffset: '4.000s' } });
  socket.deliver({ serverContent: { interrupted: true } });
  assert.ok(page.tags().includes('interrupted'));
  assert.equal(page.metric(METRIC.interruptions), '1');
  assert.ok(
    browser.audioContexts.at(-1).sources.every((source) => source.stopped),
    'queued sound stops at once',
  );
  socket.deliver({ serverContent: { inputTranscription: { text: 'Stop' } } });
  assert.deepEqual(page.bubbleTexts('user'), ['Tell me a story', 'Stop']);
  page.pressSession();
});

test('text typed over an answer cuts it, and no empty bubble is left', async () => {
  const { page, socket } = await startGemini();
  callerSpeaks(socket, 'Tell me a story');
  modelAnswers(socket, 'Once upon a time');
  page.say('Just say pong');
  socket.deliver({ serverContent: { interrupted: true } });
  socket.deliver({ serverContent: { turnComplete: true } });
  modelAnswers(socket, 'Pong.');
  modelFinishes(socket);
  assert.deepEqual(page.bubbleTexts('bot'), ['Once upon a time', 'Pong.']);
  assert.deepEqual(page.bubbleTexts('user'), ['Tell me a story', 'Just say pong']);
  assert.equal(page.metric(METRIC.interruptions), '1');
  page.pressSession();
});

test('an answer that goes on under speech keeps its sound and is not marked', async () => {
  const { page, socket } = await startGemini();
  callerSpeaks(socket, 'Tell me a story');
  modelAnswers(socket, 'Once upon a time');
  socket.deliver({ voiceActivity: { type: 'ACTIVITY_START', audioOffset: '4.000s' } });
  assert.equal(page.tags().includes('interrupted'), false);
  assert.equal(page.metric(METRIC.interruptions), '0');
  assert.ok(browser.audioContexts.at(-1).sources.every((source) => !source.stopped));
  page.pressSession();
});

test('a thinking model shows that it is still working until its answer starts', async () => {
  const { page, socket } = await startGemini({ initial: { platformId: 'google', model: 'gemini-3.8-live-extended-thinking' } });
  assert.equal(socket.sent[0].setup.model, 'models/gemini-3.8-live-extended-thinking');
  callerSpeaks(socket, 'Plan a trip');
  socket.deliver({ serverContent: { turnComplete: true, interactionStatus: 'IN_PROGRESS' } });
  const workingNote = 'The model is still thinking. Its answer will follow.';
  assert.deepEqual(page.notes(), [workingNote]);
  modelAnswers(socket, 'Here is a plan.');
  assert.deepEqual(page.notes(), [], 'the note goes when the answer starts');
  socket.deliver({ serverContent: { turnComplete: true, interactionStatus: 'IDLE' } });
  assert.deepEqual(page.bubbleTexts('bot'), ['Here is a plan.']);
  page.pressSession();
});

test('a connection the server is about to drop is picked up on a new socket, and the conversation goes on', async () => {
  const { page, socket } = await startGemini();
  callerSpeaks(socket, 'Remember the number seven');
  modelAnswers(socket, 'Seven, got it.');
  modelFinishes(socket);
  socket.deliver({ sessionResumptionUpdate: { resumable: true, newHandle: 'handle-after-turn-1' } });
  const requestsBefore = browser.requests.length;
  socket.deliver({ goAway: { timeLeft: '50s' } });
  await settle(5);
  assert.equal(page.sessionState(), 'reconnecting');
  assert.equal(page.part('session-state').textContent, 'Reconnecting');
  assert.equal(socket.closed, true);
  const resumed = browser.sockets.at(-1);
  assert.notEqual(resumed, socket);
  assert.equal(browser.requests.length, requestsBefore, 'a fresh token is reused');
  resumed.accept();
  assert.deepEqual(resumed.sent[0].setup.sessionResumption, { handle: 'handle-after-turn-1' });
  resumed.deliver({ setupComplete: {} });
  assert.equal(page.sessionState(), 'ready');
  callerSpeaks(resumed, 'What was the number?');
  modelAnswers(resumed, 'Seven.');
  modelFinishes(resumed);
  assert.deepEqual(page.bubbleTexts('bot'), ['Seven, got it.', 'Seven.']);
  assert.equal(browser.microphoneTaps.length > 0 && browser.microphones.at(-1).stopped, false, 'the microphone stays open across the reconnect');
  page.pressSession();
  assert.equal((await page.storedRecords()).length, 1, 'one session, one record');
  assert.equal((await page.storedRecords())[0].turns.length, 4);
});

test('a reconnect in the middle of speaking into the message box does not let the model hear the rest', async (context) => {
  const navigatorBefore = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const { recognitions } = installFakeRecording();
  Object.defineProperty(globalThis, 'navigator', navigatorBefore);
  context.after(removeFakeRecording);
  const { page, socket, microphoneTap } = await startGemini();
  socket.deliver({ sessionResumptionUpdate: { resumable: true, newHandle: 'handle-while-dictating' } });
  page.part('dictate').dispatch('click');
  await settle(5);
  recognitions.at(-1).hear('Are you');
  socket.deliver({ goAway: { timeLeft: '50s' } });
  await settle(5);
  assert.equal(page.sessionState(), 'reconnecting');
  const resumed = browser.sockets.at(-1);
  resumed.accept();
  resumed.deliver({ setupComplete: {} });
  const soundsSent = () => resumed.sent.map(({ realtimeInput }) => realtimeInput?.audio?.data).filter(Boolean);
  const isSilent = (pcmBase64) => Buffer.from(pcmBase64, 'base64').every((byte) => byte === 0);
  microphoneTap.hear(ONE_SECOND_AT_48K);
  assert.ok(soundsSent().length > 0, 'silence keeps the connection from being closed as unused');
  assert.ok(soundsSent().every(isSilent));
  recognitions.at(-1).hear('Are you open?', true);
  page.part('dictate').dispatch('click');
  await settle(5);
  assert.equal(page.part('conversation').querySelector('form').querySelector('input').value, 'Are you open?');
  microphoneTap.hear(ONE_SECOND_AT_48K);
  assert.equal(isSilent(soundsSent().at(-1)), false, 'the model hears again once the person is done');
  page.pressSession();
});

test('opening another screen while speaking into the message box lets the model hear again', async (context) => {
  const navigatorBefore = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const { recognitions } = installFakeRecording();
  Object.defineProperty(globalThis, 'navigator', navigatorBefore);
  context.after(removeFakeRecording);
  const { page, socket, microphoneTap } = await startGemini();
  const isLastSoundSilent = () => {
    microphoneTap.hear(ONE_SECOND_AT_48K);
    const lastSound = socket.sent.map(({ realtimeInput }) => realtimeInput?.audio?.data).findLast(Boolean);
    return Buffer.from(lastSound, 'base64').every((byte) => byte === 0);
  };
  page.part('dictate').dispatch('click');
  await settle(5);
  recognitions.at(-1).hear('Are you');
  assert.equal(isLastSoundSilent(), true);
  page
    .part('screen-switch')
    .querySelectorAll('button')
    .find(({ dataset }) => dataset.screen === 'usage')
    .dispatch('click');
  await settle(5);
  assert.equal(isLastSoundSilent(), false);
  assert.equal(page.isRunning(), true);
  page.playground.destroy();
});

test('a connection closed for silence says so and ends the session, without an error', async () => {
  const { page, socket } = await startGemini();
  callerSpeaks(socket, 'Hello');
  socket.drop(1008, 'Session closed due to inactivity.');
  assert.deepEqual(page.notes(), ['Nothing was sent for 2 minutes, so the connection was closed. Start again for a new session.']);
  assert.equal(page.sessionState(), 'closed');
  assert.equal(page.isRunning(), false);
  assert.equal(page.sessionButton(), 'Start');
  assert.equal(browser.microphones.at(-1).stopped, true);
  assert.equal((await page.storedRecords()).length, 1);
});

test('a connection that drops with nothing to resume from is an error that ends the session', async () => {
  const { page, socket } = await startGemini();
  socket.drop(1011, 'Internal error encountered.');
  assert.deepEqual(page.notes(), ['Error: WebSocket 1011: Internal error encountered.']);
  assert.equal(page.sessionState(), 'failed');
  assert.equal(page.isRunning(), false);
  assert.equal(browser.microphones.at(-1).stopped, true);
});

test('a refused key is one readable error with the key taken out', async () => {
  const page = mountGemini();
  page.pressSession();
  page.typeKey('AIzaWrongKeyForThisTest000000000');
  await settle(5);
  assert.deepEqual(page.notes(), ['Error: HTTP 400: API key not valid: [REDACTED]']);
  assert.equal(page.sessionState(), 'failed');
  assert.equal((await page.everythingKept()).includes('AIzaWrongKeyForThisTest000000000'), false);
  assert.equal(browser.microphones.at(-1).stopped, true);
});

test('a token from the host skips the key and the token request', async () => {
  const before = browser.requests.length;
  const { page, socket } = await startGemini({ credentials: { google: async () => ({ token: ISSUED_TOKEN }) } });
  assert.equal(browser.requests.length, before);
  assert.ok(socket.url.includes(encodeURIComponent(ISSUED_TOKEN)));
  assert.equal(page.field('key-button'), null);
  assert.equal((await page.everythingKept()).includes(ISSUED_TOKEN), false);
  page.pressSession();
});

test('a server message that is an error shows its text', async () => {
  const { page, socket } = await startGemini();
  socket.deliver({ error: { message: 'Quota exceeded for this model.' } });
  assert.deepEqual(page.notes(), ['Error: Quota exceeded for this model.']);
  page.pressSession();
});
