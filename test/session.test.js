import { test } from 'node:test';
import assert from 'node:assert/strict';
import { geminiLiveAdapter } from '../src/adapters/gemini-live.js';
import { createMockTransportFor } from '../src/adapters/mock/index.js';
import { openaiLiveAdapter } from '../src/adapters/openai-live.js';
import { openaiRealtimeAdapter } from '../src/adapters/openai-realtime.js';
import { MODEL_PRICES, OPENAI_REALTIME_DATA } from '../src/data/engines.js';
import { mockContentFor } from '../src/i18n/mock-content.js';
import { createPriceBook } from '../src/lib/cost.js';
import { defaultSettings } from '../src/lib/fields.js';
import { createMetrics } from '../src/lib/metrics.js';
import { createSession } from '../src/lib/session.js';
import { createManualClock } from './helpers/manual-clock.js';

const MOCK_CONTENT = mockContentFor('en');
const WHOLE_DIALOGUE_MS = 60_000;

function runMockSession(adapter, content = MOCK_CONTENT) {
  const clock = createManualClock();
  const transport = createMockTransportFor(adapter, content, clock);
  const settings = defaultSettings(adapter.fields);
  const session = createSession({ adapter, settings, transport, prices: MODEL_PRICES[settings.model], clock });
  const metrics = createMetrics();
  const events = [];
  const raws = [];
  const costs = [];
  const audioChunks = [];
  session.on('audio', (chunk) => audioChunks.push(chunk));
  session.on('event', (event) => {
    events.push(event);
    metrics.record(event);
  });
  session.on('raw', (entry) => raws.push(entry));
  session.on('cost', (cost) => costs.push(cost));
  session.start();
  return { clock, session, metrics, events, raws, costs, audioChunks };
}

function botTexts(events) {
  return events.filter((event) => event.type === 'bot.final').map((event) => event.text);
}

test('the realtime mock plays the whole dialogue with one interruption and a truncate', () => {
  const { clock, metrics, events, raws, costs } = runMockSession(openaiRealtimeAdapter);
  clock.advance(WHOLE_DIALOGUE_MS);
  const summary = metrics.summary();
  assert.equal(raws[0].message.type, 'http.request');
  assert.equal(summary.connectMs, 380);
  assert.equal(summary.botTurns, MOCK_CONTENT.dialogue.length);
  assert.equal(summary.interruptions, 1);
  assert.equal(summary.latencyByTurn.resp_mock_1, 640);
  const truncate = raws.find((entry) => entry.message.type === 'conversation.item.truncate');
  assert.ok(truncate, 'the client truncates the interrupted answer');
  assert.equal(truncate.direction, 'client');
  assert.ok(truncate.message.audio_end_ms > 0);
  assert.deepEqual(
    botTexts(events).filter((text) => text !== null),
    [MOCK_CONTENT.dialogue[0].bot, MOCK_CONTENT.dialogue[2].bot, MOCK_CONTENT.dialogue[3].bot],
  );
  assert.ok(costs.at(-1) > 0);
});

test('the gpt-live mock closes every turn by itself and reports context usage', () => {
  const { clock, metrics, events, raws } = runMockSession(openaiLiveAdapter);
  clock.advance(WHOLE_DIALOGUE_MS);
  const summary = metrics.summary();
  assert.equal(summary.connectMs, 520);
  assert.equal(summary.botTurns, MOCK_CONTENT.dialogue.length);
  assert.equal(summary.interruptions, 1);
  assert.equal(summary.contextRatio, 0.16);
  assert.equal(raws.filter((entry) => entry.direction === 'client').length, 1, 'gpt-live sends no truncate');
  assert.equal(events.filter((event) => event.type === 'bot.final').length, MOCK_CONTENT.dialogue.length);
  assert.deepEqual(summary.latencyByTurn, {}, 'gpt-live never reports the end of speech, so a spoken turn has no reply delay');
});

test('a typed question alone has a cost in the demo of every engine', () => {
  for (const adapter of [geminiLiveAdapter, openaiRealtimeAdapter, openaiLiveAdapter]) {
    const typedOnly = runMockSession(adapter, { ...MOCK_CONTENT, dialogue: [] });
    typedOnly.clock.advance(1000);
    typedOnly.session.sendText('hello');
    typedOnly.clock.advance(20_000);
    assert.ok(typedOnly.costs.at(-1) > 0, adapter.id);
  }
});

test('typed text gets a spoken reply on realtime and on gpt-live', () => {
  const realtime = runMockSession(openaiRealtimeAdapter);
  realtime.clock.advance(500);
  assert.equal(realtime.session.sendText('hello'), true);
  realtime.clock.advance(8000);
  assert.ok(realtime.raws.some((entry) => entry.message.type === 'conversation.item.create'));
  assert.ok(realtime.events.some((event) => event.type === 'bot.final' && event.text === MOCK_CONTENT.typedReply));
  const live = runMockSession(openaiLiveAdapter);
  live.clock.advance(WHOLE_DIALOGUE_MS);
  assert.equal(live.session.sendText('hello'), true);
  assert.equal(live.session.sendText('   '), false, 'blank text is not sent');
  assert.ok(live.raws.some((entry) => entry.direction === 'client' && entry.message.type === 'session.thinking.append'));
  assert.ok(live.events.some((event) => event.type === 'user.final' && event.typed && event.text === 'hello'));
  live.clock.advance(20_000);
  assert.equal(live.events.findLast((event) => event.type === 'bot.final').text, MOCK_CONTENT.typedReply);
  assert.ok(live.metrics.summary().latencyByTurn['bot-5'] > 0, 'the reply delay counts from the typed message');
});

function sessionOnFakeTransport(adapter, options = {}) {
  const clock = createManualClock();
  const sent = [];
  const fixture = { clock, sent, handlers: null, closeCount: 0, micMuted: null, events: [], costs: [] };
  const transport = {
    open: (request, sessionHandlers) => {
      fixture.handlers = sessionHandlers;
    },
    send: (message) => sent.push(message),
    close: () => {
      fixture.closeCount += 1;
    },
    setMicrophoneMuted: (muted) => {
      fixture.micMuted = muted;
    },
    capabilities: { serverTruncates: true },
  };
  const settings = defaultSettings(adapter.fields);
  fixture.settings = settings;
  fixture.session = createSession({ adapter, settings, transport, prices: MODEL_PRICES[settings.model], clock, ...options });
  fixture.session.on('event', (event) => fixture.events.push(event));
  fixture.session.on('cost', (cost) => fixture.costs.push(cost));
  fixture.session.start();
  fixture.states = () => fixture.events.filter((event) => event.type === 'state').map((event) => event.state);
  return fixture;
}

test('ending a gpt-live session says goodbye, waits for the final event and keeps its usage', () => {
  const fixture = sessionOnFakeTransport(openaiLiveAdapter);
  fixture.handlers.onMessage({ type: 'session.started', session: { id: 'live_1' } });
  fixture.session.close();
  assert.deepEqual(fixture.sent, [{ type: 'session.close' }]);
  assert.deepEqual(fixture.states(), ['connecting', 'connected', 'ready', 'closing']);
  assert.equal(fixture.micMuted, true, 'the microphone is muted while the session finishes');
  assert.equal(fixture.closeCount, 0, 'the connection stays open for the final event');
  assert.equal(fixture.session.sendText('too late'), false);
  fixture.handlers.onMessage({ type: 'session.closed', reason: 'close_requested', usage: { seconds: 75 } });
  assert.equal(fixture.states().at(-1), 'closed');
  assert.equal(fixture.closeCount, 1);
  assert.equal(fixture.costs.at(-1), (75 * 0.05) / 60, 'the final usage sets the cost');
  assert.equal(
    fixture.events.some((event) => event.type === 'disconnected'),
    false,
  );
  fixture.clock.advance(10_000);
  fixture.session.close();
  assert.equal(fixture.states().filter((state) => state === 'closed').length, 1, 'it ends once');
});

test('a goodbye that is never answered ends after the wait, and a second stop ends it at once', () => {
  const waiting = sessionOnFakeTransport(openaiLiveAdapter);
  waiting.handlers.onMessage({ type: 'session.started', session: { id: 'live_1' } });
  waiting.session.close();
  waiting.clock.advance(2999);
  assert.equal(waiting.states().at(-1), 'closing');
  waiting.clock.advance(1);
  assert.equal(waiting.states().at(-1), 'closed');
  assert.equal(waiting.closeCount, 1);

  const impatient = sessionOnFakeTransport(openaiLiveAdapter);
  impatient.handlers.onMessage({ type: 'session.started', session: { id: 'live_2' } });
  impatient.session.close();
  impatient.session.close();
  assert.equal(impatient.states().at(-1), 'closed');
  assert.deepEqual(impatient.sent, [{ type: 'session.close' }], 'goodbye is said once');
  assert.equal(impatient.clock.pendingCount(), 0, 'the wait is cancelled');
});

test('an immediate close says goodbye without waiting, and nothing is said before the session is up', () => {
  const leaving = sessionOnFakeTransport(openaiLiveAdapter);
  leaving.handlers.onMessage({ type: 'session.started', session: { id: 'live_1' } });
  leaving.session.close({ immediate: true });
  assert.deepEqual(leaving.sent, [{ type: 'session.close' }]);
  assert.deepEqual(leaving.states().slice(-2), ['ready', 'closed']);

  const connecting = sessionOnFakeTransport(openaiLiveAdapter);
  connecting.session.close();
  assert.deepEqual(connecting.sent, []);
  assert.deepEqual(connecting.states(), ['connecting', 'closed']);

  const failed = sessionOnFakeTransport(openaiLiveAdapter);
  failed.handlers.onMessage({ type: 'session.started', session: { id: 'live_3' } });
  failed.handlers.onError('Connection failed');
  failed.session.close();
  assert.deepEqual(failed.sent, [], 'a failed connection cannot carry a goodbye');
  assert.deepEqual(failed.states().slice(-2), ['failed', 'closed']);
});

test('a connection that drops during the goodbye just ends the session', () => {
  const fixture = sessionOnFakeTransport(openaiLiveAdapter);
  fixture.handlers.onMessage({ type: 'session.started', session: { id: 'live_1' } });
  fixture.session.close();
  fixture.handlers.onError('Connection closed');
  assert.equal(fixture.states().at(-1), 'closed');
  assert.equal(
    fixture.events.some((event) => event.type === 'error'),
    false,
  );
  assert.equal(fixture.clock.pendingCount(), 0);
});

test('a session the server ends says why and stops, with no error', () => {
  const fixture = sessionOnFakeTransport(openaiLiveAdapter);
  fixture.handlers.onMessage({ type: 'session.started', session: { id: 'live_1' } });
  fixture.handlers.onMessage({ type: 'session.closed', reason: 'expired', usage: { seconds: 1800 } });
  assert.deepEqual(
    fixture.events.slice(-3).map((event) => [event.type, event.reason ?? event.state ?? null]),
    [
      ['usage', null],
      ['disconnected', 'expired'],
      ['state', 'closed'],
    ],
  );
  assert.equal(fixture.closeCount, 1);
  fixture.handlers.onError('Connection closed');
  fixture.handlers.onMessage({ type: 'session.output_transcript.delta', delta: 'late' });
  assert.equal(fixture.events.at(-1).state, 'closed', 'nothing is reported after the end');
});

test('a task the model hands to the client is answered at once and noted for the person', () => {
  const fixture = sessionOnFakeTransport(openaiLiveAdapter);
  fixture.handlers.onMessage({ type: 'session.started', session: { id: 'live_1' } });
  fixture.handlers.onMessage({ type: 'session.delegation.created', delegation: { id: 'item_7', type: 'delegation', target: 'client' } });
  assert.equal(fixture.sent.length, 1);
  assert.equal(fixture.sent[0].type, 'session.commentary.append');
  assert.equal(fixture.sent[0].delegation_id, 'item_7');
  assert.deepEqual(fixture.events.at(-1).message, 'notice.noBackend');
  fixture.session.close();
  fixture.handlers.onMessage({ type: 'session.delegation.created', delegation: { id: 'item_8', type: 'delegation', target: 'client' } });
  assert.equal(fixture.sent.filter((message) => message.type === 'session.commentary.append').length, 1, 'no replies once the session is ending');
});

test('with a price book the cost holds the model that writes down the speech, also after it was changed', () => {
  const heard = {
    type: 'conversation.item.input_audio_transcription.completed',
    item_id: 'item_1',
    transcript: 'hi',
    usage: { type: 'duration', seconds: 60 },
  };
  const fixture = sessionOnFakeTransport(openaiRealtimeAdapter, { priceBook: createPriceBook() });
  fixture.handlers.onMessage(heard);
  fixture.session.applySettings({ ...fixture.settings, transcriptionModel: 'whisper-1' });
  fixture.handlers.onMessage(heard);
  fixture.session.applySettings({ ...fixture.settings, transcriptionModel: 'someone-elses-model' });
  fixture.handlers.onMessage(heard);
  assert.deepEqual(
    fixture.costs.map((dollars) => dollars.toFixed(4)),
    ['0.0045', '0.0105', '0.0105'],
  );
  const { dollars, parts, isPartial } = fixture.session.cost();
  assert.equal(dollars, fixture.costs.at(-1), 'the report holds what the event told');
  assert.equal(isPartial, true);
  assert.deepEqual(
    parts.map(({ model, usage, missing }) => [model, usage.seconds, missing]),
    [
      ['gpt-transcribe', 60, []],
      ['whisper-1', 60, []],
      ['someone-elses-model', 60, ['activePerMinute']],
    ],
  );
  const voiceOnly = sessionOnFakeTransport(openaiRealtimeAdapter);
  voiceOnly.handlers.onMessage(heard);
  assert.deepEqual(voiceOnly.costs, [null], 'the price of the voice model says nothing about another model');
});

test('with a price book the cost holds the model behind a gpt-live voice, the default one or the one that was chosen', () => {
  const completed = {
    type: 'response.event',
    delegation_id: 'd1',
    event: { type: 'response.completed', response: { id: 'r1', usage: { input_tokens: 1_000_000, output_tokens: 1_000_000 } } },
  };
  const tools = [{ name: 'look', description: 'Look.', inputSchema: { type: 'object' } }];
  const costWith = (delegationModel) => {
    const settings = { ...defaultSettings(openaiLiveAdapter.fields), delegationModel };
    const fixture = sessionOnFakeTransport(openaiLiveAdapter, {
      priceBook: createPriceBook({ prices: { mine: { textInputPerMillion: 2, textOutputPerMillion: 3 } } }),
      settings,
      tools,
    });
    fixture.handlers.onMessage(completed);
    fixture.handlers.onMessage({ type: 'session.usage.updated', usage: { seconds: 60 } });
    return fixture.costs.map((dollars) => dollars?.toFixed(4) ?? null);
  };
  assert.deepEqual(costWith(''), ['0.6000', '0.6500']);
  assert.deepEqual(costWith(' mine '), ['5.0000', '5.0500']);
  assert.deepEqual(costWith('unknown'), [null, '0.0500']);
});

test('the realtime demo reports the usage of each transcription model the way that model is priced', () => {
  for (const transcriptionModel of OPENAI_REALTIME_DATA.transcriptionModels) {
    const clock = createManualClock();
    const settings = { ...defaultSettings(openaiRealtimeAdapter.fields), transcriptionModel };
    const transport = createMockTransportFor(openaiRealtimeAdapter, mockContentFor('en'), clock);
    const session = createSession({ adapter: openaiRealtimeAdapter, settings, transport, priceBook: createPriceBook(), clock });
    session.start();
    clock.advance(WHOLE_DIALOGUE_MS);
    const { parts, isPartial } = session.cost();
    assert.equal(isPartial, false, transcriptionModel);
    assert.ok(parts.find(({ part }) => part === 'transcription').dollars > 0, transcriptionModel);
    session.close();
  }
});

test('prices that change while a session runs count only what comes after', () => {
  const priceBook = createPriceBook({ prices: { 'gpt-live-1.2': { activePerMinute: 6 } }, pricesDate: '2027-01-01' });
  const clock = createManualClock();
  const settings = defaultSettings(openaiLiveAdapter.fields);
  const transport = createMockTransportFor(openaiLiveAdapter, mockContentFor('en'), clock);
  const session = createSession({ adapter: openaiLiveAdapter, settings, transport, priceBook, clock });
  const voiceLines = () => session.cost().parts.filter(({ part }) => part === 'voice');
  session.start();
  clock.advance(20_000);
  const [before] = voiceLines();
  assert.ok(before.usage.seconds > 0);
  priceBook.set({ prices: { 'gpt-live-1.2': { activePerMinute: 6 } }, pricesDate: '2027-01-02' });
  priceBook.set({ prices: { 'gpt-live-1.2': { activePerMinute: 60 } }, pricesDate: '2027-02-01' });
  clock.advance(WHOLE_DIALOGUE_MS);
  session.close();
  const [first, second, ...others] = voiceLines();
  assert.deepEqual(first, before);
  assert.deepEqual([second.pricesDate, second.price], ['2027-02-01', { activePerMinute: 60 }]);
  assert.ok(second.usage.seconds > 0);
  assert.equal(second.dollars, second.usage.seconds);
  assert.deepEqual(others, []);
});

test('the realtime demo follows a transcription model that changes while it runs', () => {
  for (const [first, second] of [
    ['gpt-transcribe', 'gpt-4o-transcribe'],
    ['gpt-4o-transcribe', 'gpt-transcribe'],
  ]) {
    const clock = createManualClock();
    const settings = { ...defaultSettings(openaiRealtimeAdapter.fields), transcriptionModel: first };
    const transport = createMockTransportFor(openaiRealtimeAdapter, mockContentFor('en'), clock);
    const session = createSession({ adapter: openaiRealtimeAdapter, settings, transport, priceBook: createPriceBook(), clock });
    session.start();
    clock.advance(8000);
    session.applySettings({ ...settings, transcriptionModel: second });
    clock.advance(WHOLE_DIALOGUE_MS);
    const { parts, isPartial } = session.cost();
    assert.deepEqual(
      parts.filter(({ part }) => part === 'transcription').map(({ model }) => model),
      [first, second],
    );
    assert.equal(isPartial, false);
    session.close();
  }
});

test('engines with no goodbye end at once', () => {
  for (const adapter of [openaiRealtimeAdapter, geminiLiveAdapter]) {
    const fixture = sessionOnFakeTransport(adapter);
    fixture.handlers.onMessage(adapter === geminiLiveAdapter ? { setupComplete: {} } : { type: 'session.created' });
    fixture.session.close();
    assert.deepEqual(fixture.states().slice(-2), ['ready', 'closed'], adapter.id);
    assert.deepEqual(fixture.sent, []);
  }
});

test('settings that cannot change live are refused instead of sent', () => {
  const realtime = runMockSession(openaiRealtimeAdapter);
  const settings = defaultSettings(openaiRealtimeAdapter.fields);
  assert.deepEqual(realtime.session.applySettings({ ...settings, voice: 'cedar' }), { applied: false, restartKeys: ['voice'] });
  assert.deepEqual(realtime.session.applySettings({ ...settings, silenceDurationMs: 800 }), { applied: true, restartKeys: [] });
  assert.equal(realtime.raws.at(-1).message.type, 'session.update');
  const live = runMockSession(openaiLiveAdapter);
  const liveSettings = defaultSettings(openaiLiveAdapter.fields);
  assert.deepEqual(live.session.applySettings({ ...liveSettings, instructions: 'x' }), { applied: false, restartKeys: ['instructions'] });
});

test('closing stops every scheduled mock event', () => {
  const { clock, session, events } = runMockSession(openaiRealtimeAdapter);
  clock.advance(1000);
  session.close();
  const countAtClose = events.length;
  assert.equal(clock.pendingCount(), 0);
  clock.advance(WHOLE_DIALOGUE_MS);
  assert.equal(events.length, countAtClose);
  assert.equal(events.at(-1).state, 'closed');
});

test('audio reaches the player from realtime events and from the gpt-live media track', () => {
  const realtime = runMockSession(openaiRealtimeAdapter);
  realtime.clock.advance(WHOLE_DIALOGUE_MS);
  const audioDeltas = realtime.raws.filter((entry) => entry.message.type === 'response.output_audio.delta');
  assert.equal(realtime.audioChunks.length, audioDeltas.length);
  assert.equal(realtime.audioChunks[0].pcmBase64, audioDeltas[0].message.delta);
  const live = runMockSession(openaiLiveAdapter);
  live.clock.advance(WHOLE_DIALOGUE_MS);
  const outputDeltas = live.raws.filter((entry) => entry.message.type === 'session.output_transcript.delta');
  assert.equal(live.audioChunks.length, outputDeltas.length);
  assert.ok(!live.raws.some((entry) => 'mediaTrackAudio' in entry.message), 'track audio is not an event');
});

test('a transport error shows as an error and a failed state, and the server handles truncation when it says so', () => {
  const clock = createManualClock();
  let handlers = null;
  let closeCount = 0;
  const sent = [];
  const transport = {
    open: (request, sessionHandlers) => {
      handlers = sessionHandlers;
    },
    send: (message) => sent.push(message),
    close: () => {
      closeCount += 1;
    },
    capabilities: { serverTruncates: true },
  };
  const session = createSession({ adapter: openaiRealtimeAdapter, settings: defaultSettings(openaiRealtimeAdapter.fields), transport, clock });
  const events = [];
  session.on('event', (event) => events.push(event));
  session.start();
  handlers.onMessage({ type: 'output_audio_buffer.started', response_id: 'resp_1' });
  handlers.onMessage({ type: 'input_audio_buffer.speech_started', item_id: 'item_2' });
  handlers.onMessage({ type: 'output_audio_buffer.cleared', response_id: 'resp_1' });
  assert.ok(events.some((event) => event.type === 'interrupted'));
  assert.deepEqual(sent, [], 'no truncate is sent when the server truncates');
  handlers.onError('HTTP 401: bad key');
  assert.deepEqual(
    events.slice(-2).map((event) => [event.type, event.message ?? event.state]),
    [
      ['error', 'HTTP 401: bad key'],
      ['state', 'failed'],
    ],
  );
  assert.equal(closeCount, 1, 'a failed session lets go of the microphone and the connection');
});

test('a resuming connection is a state, and a server closing for inactivity ends the session without an error', () => {
  const clock = createManualClock();
  let handlers = null;
  let closeCount = 0;
  const transport = {
    open: (request, sessionHandlers) => {
      handlers = sessionHandlers;
    },
    send: () => {},
    close: () => {
      closeCount += 1;
    },
    capabilities: { serverTruncates: true },
  };
  const session = createSession({ adapter: geminiLiveAdapter, settings: defaultSettings(geminiLiveAdapter.fields), transport, clock });
  const events = [];
  session.on('event', (event) => events.push(event));
  session.start();
  handlers.onMessage({ setupComplete: {} });
  handlers.onReconnecting('goAway');
  assert.deepEqual(events.at(-1).state, 'reconnecting');
  handlers.onMessage({ setupComplete: {} });
  assert.equal(events.at(-1).state, 'ready');
  handlers.onDisconnect({ reason: 'idle', code: 1008 });
  assert.deepEqual(
    events.slice(-2).map((event) => [event.type, event.reason ?? event.state]),
    [
      ['disconnected', 'idle'],
      ['state', 'closed'],
    ],
  );
  assert.equal(
    events.some((event) => event.type === 'error'),
    false,
  );
  assert.equal(closeCount, 1);
  const count = events.length;
  session.close();
  assert.equal(events.length, count, 'stopping afterwards does not end the session twice');
});

test('the gemini mock plays the whole dialogue, interrupts once and answers typed text', () => {
  const { clock, session, metrics, events, raws, costs, audioChunks } = runMockSession(geminiLiveAdapter);
  clock.advance(WHOLE_DIALOGUE_MS);
  const summary = metrics.summary();
  assert.ok('setup' in raws[0].message);
  assert.equal(summary.connectMs, 480);
  assert.equal(summary.botTurns, MOCK_CONTENT.dialogue.length);
  assert.equal(summary.interruptions, 1);
  assert.deepEqual(
    events.filter((event) => event.type === 'user.final').map((event) => event.text),
    MOCK_CONTENT.dialogue.map((turn) => turn.user),
  );
  assert.deepEqual(
    botTexts(events).filter((text, index) => index !== 1),
    [MOCK_CONTENT.dialogue[0].bot, MOCK_CONTENT.dialogue[2].bot, MOCK_CONTENT.dialogue[3].bot],
  );
  assert.ok(audioChunks.length > 0);
  assert.ok(raws.filter((entry) => entry.audio).every((entry) => entry.message.serverContent?.modelTurn));
  assert.ok(costs.at(-1) > 0);
  assert.equal(session.sendText('hello'), true);
  clock.advance(8000);
  assert.ok(events.some((event) => event.type === 'bot.final' && event.text === MOCK_CONTENT.typedReply));
});

test('a secret inside a server event is masked in the raw log, and ordinary values are kept', () => {
  let handlers = null;
  const transport = {
    open: (request, given) => {
      handlers = given;
    },
    send: () => {},
    close: () => {},
  };
  const session = createSession({
    adapter: openaiRealtimeAdapter,
    settings: defaultSettings(openaiRealtimeAdapter.fields),
    transport,
    clock: createManualClock(),
  });
  const raws = [];
  session.on('raw', (entry) => raws.push(entry));
  session.start();
  handlers.onMessage({
    type: 'session.created',
    session: { client_secret: { value: 'ek_1234567890abcdef', expires_at: 1 }, instructions: 'Be brief.' },
    item: { value: 'ordinary text' },
  });
  const logged = raws.find((entry) => entry.message.type === 'session.created').message;
  assert.equal(logged.session.client_secret, '[REDACTED]', 'not even a part of a secret is kept');
  assert.equal(logged.session.instructions, 'Be brief.');
  assert.equal(logged.item.value, 'ordinary text');
});

test('speech over an answer is no interruption until the server cuts it', () => {
  const fixture = sessionOnFakeTransport(openaiRealtimeAdapter);
  fixture.handlers.onMessage({ type: 'session.created', session: {} });
  fixture.handlers.onMessage({ type: 'output_audio_buffer.started', response_id: 'resp_1' });
  fixture.handlers.onMessage({ type: 'input_audio_buffer.speech_started', item_id: 'item_1' });
  fixture.handlers.onMessage({ type: 'response.output_audio_transcript.delta', response_id: 'resp_1', delta: 'still talking' });
  const interruptions = () => fixture.events.filter((event) => event.type === 'interrupted').length;
  assert.equal(interruptions(), 0);
  fixture.handlers.onMessage({ type: 'input_audio_buffer.speech_started', item_id: 'item_2' });
  fixture.handlers.onMessage({ type: 'output_audio_buffer.cleared', response_id: 'resp_1' });
  assert.equal(interruptions(), 1);
});

test('after a session has ended, nothing the connection still delivers reaches the listeners', () => {
  const fixture = sessionOnFakeTransport(geminiLiveAdapter);
  const heard = [];
  fixture.session.on('audio', (chunk) => heard.push(chunk));
  fixture.handlers.onMessage({ setupComplete: {} });
  fixture.handlers.onAudio('AAAA');
  assert.equal(heard.length, 1);
  fixture.session.close();
  const eventsAtEnd = fixture.events.length;
  fixture.handlers.onAudio('AAAA');
  fixture.handlers.onMessage({ serverContent: { outputTranscription: { text: 'late' } } });
  fixture.handlers.onRaw('server', { type: 'late.raw' });
  fixture.handlers.onMicrophoneStart(100);
  fixture.handlers.onReconnecting('goAway');
  fixture.handlers.onDisconnect({ reason: 'idle', code: 1008 });
  fixture.handlers.onError('late error');
  assert.equal(heard.length, 1);
  assert.equal(fixture.events.length, eventsAtEnd);
  assert.equal(fixture.closeCount, 1, 'the connection is closed once');
});

test('a failed session stops its clock, takes no more text and still closes when asked', () => {
  const fixture = sessionOnFakeTransport(openaiLiveAdapter);
  fixture.handlers.onMessage({ type: 'session.started', session: {} });
  fixture.handlers.onMessage({ type: 'session.input_transcript.delta', delta: 'hello', start_ms: 0, end_ms: 400 });
  fixture.handlers.onError('Connection failed');
  assert.equal(fixture.states().at(-1), 'failed');
  assert.equal(fixture.closeCount, 1);
  const eventsAtFailure = fixture.events.length;
  const sentAtFailure = fixture.sent.length;
  fixture.clock.advance(10_000);
  fixture.handlers.onError('Connection closed');
  assert.equal(fixture.events.length, eventsAtFailure, 'no turn is finished by a clock that should have stopped, and one failure is one error');
  assert.equal(fixture.session.sendText('anyone there?'), false);
  assert.equal(fixture.sent.length, sentAtFailure);
  fixture.session.close();
  assert.deepEqual(fixture.states().slice(-2), ['failed', 'closed']);
  assert.deepEqual(fixture.sent.slice(sentAtFailure), [], 'no goodbye is sent over a connection that failed');
});

test('a connection that fails while the session is saying goodbye just ends it', () => {
  const fixture = sessionOnFakeTransport(openaiLiveAdapter);
  fixture.handlers.onMessage({ type: 'session.started', session: {} });
  fixture.session.close();
  fixture.handlers.onError('Connection closed');
  assert.deepEqual(fixture.states().slice(-2), ['closing', 'closed']);
  assert.equal(
    fixture.events.some((event) => event.type === 'error'),
    false,
    'a drop during the goodbye is not an error',
  );
});
