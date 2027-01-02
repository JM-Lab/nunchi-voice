import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSessionRecorder } from '../src/lib/session-record.js';

const SETTINGS = { model: 'gemini-3.8-live', voice: 'Kore' };
const NO_LATENCY = { latencyByTurn: {} };

const COST_PARTS = [
  {
    part: 'voice',
    model: 'gemini-3.8-live',
    pricesId: 'lfewv',
    pricesDate: '2026-12-31',
    since: 0,
    price: { textInputPerMillion: 0.75, cachedTextInputPerMillion: 0.0375 },
    usage: { inputTextTokens: 2800, cachedTextTokens: 0, inputOtherTokens: 12 },
    dollars: 0.0021,
    missing: ['otherInputPerMillion'],
  },
];

function createRecorder() {
  return createSessionRecorder({
    startedAt: '2026-11-25T12:00:00.000Z',
    connectionMode: 'live',
    platformId: 'google',
    adapterId: 'gemini-live',
    settings: SETTINGS,
  });
}

test('a session becomes one record with its turns, delays, notes and totals', () => {
  const recorder = createRecorder();
  assert.equal(recorder.isEmpty(), true);
  recorder.recordEvent({ type: 'user.partial', turnId: 'user-1', delta: 'Is it ' }, NO_LATENCY);
  recorder.recordEvent({ type: 'user.partial', turnId: 'user-1', delta: 'open?' }, NO_LATENCY);
  recorder.recordEvent({ type: 'audio.out.start', turnId: 'bot-1' }, { latencyByTurn: { 'bot-1': 512.6 } });
  recorder.recordEvent({ type: 'bot.partial', turnId: 'bot-1', delta: 'It usually' }, NO_LATENCY);
  recorder.recordEvent({ type: 'interrupted', turnId: 'bot-1' }, NO_LATENCY);
  recorder.recordEvent({ type: 'bot.final', turnId: 'bot-1', text: null }, NO_LATENCY);
  recorder.recordEvent({ type: 'user.final', turnId: 'user-1', text: 'Is it open late?' }, NO_LATENCY);
  recorder.recordEvent({ type: 'user.final', turnId: 'typed-1', text: 'thanks', typed: true }, NO_LATENCY);
  recorder.recordEvent({ type: 'error', message: 'Connection closed (1011)' }, NO_LATENCY);
  assert.equal(recorder.isEmpty(), false);
  const record = recorder.finish({ summary: { sessionSeconds: 12.34, botTurns: 1, averageLatencyMs: 512.6 }, cost: 0.0021, costParts: COST_PARTS });
  assert.equal(record.id, '2026-11-25T12:00:00.000Z');
  assert.equal(record.durationMs, 12340);
  assert.equal(record.model, 'gemini-3.8-live');
  assert.deepEqual(record.turns, [
    { role: 'user', text: 'Is it open late?' },
    { role: 'bot', text: 'It usually', latencyMs: 513, interrupted: true },
    { role: 'user', text: 'thanks', typed: true },
  ]);
  assert.deepEqual(record.notes, ['Connection closed (1011)']);
  assert.equal(record.cost, 0.0021);
  assert.deepEqual(record.costParts, COST_PARTS, 'every number is kept, also under names with token in them');
  assert.deepEqual(record.settings, SETTINGS);
  assert.notEqual(record.settings, SETTINGS, 'the settings are a copy');
});

test('a reply with sound but no transcript leaves no empty bubble and still counts as a session', () => {
  const recorder = createRecorder();
  recorder.recordEvent({ type: 'audio.out.start', turnId: 'bot-1' }, NO_LATENCY);
  assert.equal(recorder.isEmpty(), false);
  assert.deepEqual(recorder.finish({ summary: { sessionSeconds: 1 }, cost: null }).turns, []);
});

test('a tool call is kept between the turns with its arguments, a shortened result and the time it took', () => {
  const recorder = createRecorder();
  recorder.recordEvent({ type: 'user.final', turnId: 'user-1', text: 'Read it' }, NO_LATENCY);
  recorder.recordEvent({ type: 'tool.call', callId: 'c1', name: 'files__read', args: { path: 'a.txt' } }, NO_LATENCY);
  recorder.recordEvent({ type: 'tool.call', callId: 'c2', name: 'files__list', args: {} }, NO_LATENCY);
  recorder.recordEvent(
    { type: 'tool.result', callId: 'c1', name: 'files__read', output: { text: 'x'.repeat(5000) }, isError: false, state: 'done', durationMs: 81.4 },
    NO_LATENCY,
  );
  recorder.recordEvent({ type: 'bot.final', turnId: 'bot-1', text: 'Done.' }, NO_LATENCY);
  const { turns } = recorder.finish({ summary: { sessionSeconds: 3 }, cost: null });
  assert.deepEqual(
    turns.map((turn) => turn.role),
    ['user', 'tool', 'tool', 'bot'],
  );
  assert.equal(turns[1].output.length, 2000);
  assert.deepEqual(
    { ...turns[1], output: null },
    { role: 'tool', text: '', name: 'files__read', args: '{"path":"a.txt"}', output: null, isError: false, state: 'done', durationMs: 81 },
  );
  assert.equal('output' in turns[2], false, 'a call nobody answered stays without a result');
});

test('how a tool call was allowed is kept with it: by voice with the words, or with a button', () => {
  const recorder = createRecorder();
  recorder.recordEvent({ type: 'tool.call', callId: 'c1', name: 'cancel', args: {} }, NO_LATENCY);
  recorder.recordEvent({ type: 'tool.call', callId: 'c2', name: 'cancel', args: {} }, NO_LATENCY);
  recorder.recordApproval('c1', { by: 'voice', decision: 'once', words: 'Yes, my password: hunter22' });
  recorder.recordApproval('c2', { by: 'button', decision: 'session' });
  recorder.recordApproval('gone', { by: 'button', decision: 'once' });
  const { turns } = recorder.finish({ summary: { sessionSeconds: 3 }, cost: null });
  assert.deepEqual(
    turns.map((turn) => turn.approval),
    [
      { by: 'voice', decision: 'once', words: 'Yes, my password: [REDACTED]' },
      { by: 'button', decision: 'session' },
    ],
  );
});

test('raw events are kept without audio or empty messages, long strings are cut and only the latest are kept', () => {
  const recorder = createRecorder();
  recorder.recordRaw({ direction: 'client', message: { setup: { model: 'models/gemini-3.8-live' } }, at: 12.4 });
  recorder.recordRaw({ direction: 'server', message: { serverContent: { modelTurn: {} } }, at: 20, audio: true });
  recorder.recordRaw({ direction: 'server', message: {}, at: 21 });
  recorder.recordRaw({ direction: 'server', message: { sdp: 'v'.repeat(5000), parts: ['x'.repeat(5000)] }, at: 30 });
  const early = recorder.finish({ summary: { sessionSeconds: 1 }, cost: null });
  assert.deepEqual(early.events[0], { direction: 'client', at: 12, message: { setup: { model: 'models/gemini-3.8-live' } } });
  assert.equal(early.events.length, 2);
  assert.match(early.events[1].message.sdp, /^v{4000}\.\.\. \(5000 chars\)$/);
  assert.match(early.events[1].message.parts[0], /\(5000 chars\)$/);
  assert.equal(early.droppedEvents, 0);
  for (let i = 0; i < 3100; i++) recorder.recordRaw({ direction: 'server', message: { index: i }, at: 100 + i });
  const late = recorder.finish({ summary: { sessionSeconds: 1 }, cost: null });
  assert.equal(late.events.length, 3000);
  assert.equal(late.droppedEvents, 102);
  assert.deepEqual(late.events.at(-1).message, { index: 3099 });
});
