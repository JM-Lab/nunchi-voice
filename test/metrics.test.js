import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMetrics } from '../src/lib/metrics.js';

function summaryOf(events) {
  const metrics = createMetrics();
  for (const event of events) metrics.record(event);
  return metrics.summary();
}

test('a new session has nothing measured yet', () => {
  assert.deepEqual(createMetrics().summary(), {
    connectMs: null,
    botTurns: 0,
    interruptions: 0,
    latencyByTurn: {},
    lastLatencyMs: null,
    averageLatencyMs: null,
    averageFirstTranscriptMs: null,
    sessionSeconds: 0,
    contextRatio: null,
    toolCalls: 0,
    averageToolMs: null,
  });
});

test('tool calls are counted when they are made, and their time is averaged over the answered ones', () => {
  const summary = summaryOf([
    { type: 'tool.call', callId: 'c1', at: 100 },
    { type: 'tool.call', callId: 'c2', at: 120 },
    { type: 'tool.call', callId: 'c3', at: 130 },
    { type: 'tool.result', callId: 'c1', durationMs: 200, at: 300 },
    { type: 'tool.result', callId: 'c2', durationMs: 400, at: 520 },
  ]);
  assert.equal(summary.toolCalls, 3);
  assert.equal(summary.averageToolMs, 300);
});

test('connect time is the first ready state and later ready states do not move it', () => {
  const summary = summaryOf([
    { type: 'state', state: 'connecting', at: 0 },
    { type: 'state', state: 'ready', at: 420 },
    { type: 'state', state: 'ready', at: 900 },
  ]);
  assert.equal(summary.connectMs, 420);
  assert.equal(summary.sessionSeconds, 0.9);
});

test('reply delay runs from the end of speech to the first sound, per turn, last and on average', () => {
  const summary = summaryOf([
    { type: 'vad.stop', at: 1000 },
    { type: 'audio.out.start', turnId: 'bot-1', at: 1600 },
    { type: 'vad.stop', at: 5000 },
    { type: 'audio.out.start', turnId: 'bot-2', at: 5400 },
  ]);
  assert.deepEqual(summary.latencyByTurn, { 'bot-1': 600, 'bot-2': 400 });
  assert.equal(summary.lastLatencyMs, 400);
  assert.equal(summary.averageLatencyMs, 500);
  assert.equal(summary.botTurns, 2);
});

test('a typed message starts the delay clock and a reply with nothing before it has no delay', () => {
  const summary = summaryOf([
    { type: 'audio.out.start', turnId: 'greeting', at: 300 },
    { type: 'user.final', turnId: 'typed-1', text: 'hello', typed: true, at: 2000 },
    { type: 'audio.out.start', turnId: 'bot-1', at: 2550 },
    { type: 'user.final', turnId: 'user-9', text: 'spoken', at: 4000 },
    { type: 'audio.out.start', turnId: 'bot-2', at: 4100 },
  ]);
  assert.deepEqual(summary.latencyByTurn, { 'bot-1': 550 });
  assert.equal(summary.botTurns, 3);
});

test('time to the first transcript counts only speech starts the server reported itself', () => {
  const summary = summaryOf([
    { type: 'vad.start', at: 1000 },
    { type: 'user.partial', at: 1700 },
    { type: 'user.partial', at: 1900 },
    { type: 'vad.start', inferred: true, at: 5000 },
    { type: 'user.partial', at: 5100 },
    { type: 'vad.start', at: 8000 },
    { type: 'user.partial', at: 8300 },
  ]);
  assert.equal(summary.averageFirstTranscriptMs, 500);
});

test('reply delay counts only ends of speech the server reported itself', () => {
  const summary = summaryOf([
    { type: 'vad.stop', inferred: true, at: 1000 },
    { type: 'audio.out.start', turnId: 'bot-1', at: 1002 },
    { type: 'vad.stop', at: 5000 },
    { type: 'audio.out.start', turnId: 'bot-2', at: 5600 },
    { type: 'user.final', typed: true, at: 9000 },
    { type: 'vad.stop', inferred: true, at: 9100 },
    { type: 'audio.out.start', turnId: 'bot-3', at: 9700 },
  ]);
  assert.deepEqual(summary.latencyByTurn, { 'bot-2': 600, 'bot-3': 700 }, 'a guessed end of speech neither starts the clock nor moves it');
});

test('interruptions and the latest context share are counted and the returned summary is a snapshot', () => {
  const metrics = createMetrics();
  const first = metrics.record({ type: 'interrupted', turnId: 'bot-1', at: 100 });
  metrics.record({ type: 'usage', usage: { contextRatio: 0.2 }, at: 200 });
  metrics.record({ type: 'usage', usage: { seconds: 3 }, at: 300 });
  metrics.record({ type: 'vad.stop', at: 400 });
  metrics.record({ type: 'audio.out.start', turnId: 'bot-2', at: 500 });
  assert.equal(first.interruptions, 1);
  assert.deepEqual(first.latencyByTurn, {});
  assert.equal(metrics.summary().contextRatio, 0.2);
  assert.deepEqual(metrics.summary().latencyByTurn, { 'bot-2': 100 });
});
