import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OTHER_MODELS, latestSession, summarizeUsage } from '../src/lib/usage-summary.js';
import { usageRow } from './helpers/usage-rows.js';

const NOW = new Date(2026, 11, 31, 14, 30);
const summarize = (rows, period = 'week') => summarizeUsage(rows, { period, now: NOW });
const round = (value) => Math.round(value * 1e6) / 1e6;

test('each period has its own columns, in the time zone of the computer', () => {
  const rows = [usageRow({ startedAt: '2026-12-31T00:05:00' })];
  const columns = (period, given = rows) => {
    const { unit, buckets } = summarize(given, period);
    return [unit, buckets.length, buckets[0].start.getTime(), buckets.at(-1).start.getTime()];
  };
  const at = (...parts) => new Date(...parts).getTime();
  assert.deepEqual(columns('today'), ['hour', 24, at(2026, 11, 31), at(2026, 11, 31, 23)]);
  assert.deepEqual(columns('week'), ['day', 7, at(2026, 11, 25), at(2026, 11, 31)]);
  assert.deepEqual(columns('month'), ['day', 30, at(2026, 11, 2), at(2026, 11, 31)]);
  assert.deepEqual(columns('all'), ['day', 1, at(2026, 11, 31), at(2026, 11, 31)]);
  assert.deepEqual(columns('all', [usageRow({ startedAt: '2026-10-01T09:00:00' })]), ['day', 92, at(2026, 9, 1), at(2026, 11, 31)]);
  assert.deepEqual(columns('all', [usageRow({ startedAt: '2026-09-30T09:00:00' })]), ['month', 4, at(2026, 8, 1), at(2026, 11, 1)]);
  assert.deepEqual(columns('all', []), ['day', 1, at(2026, 11, 31), at(2026, 11, 31)]);
});

test('a session counts on the date it started, and what is outside the period is left out', () => {
  const { buckets, rows, totals } = summarize([
    usageRow({ startedAt: '2026-12-24T23:59:00', dollars: 100 }),
    usageRow({ startedAt: '2026-12-25T00:00:00', dollars: 1 }),
    usageRow({ startedAt: '2026-12-31T00:00:00', dollars: 2 }),
    usageRow({ startedAt: '2026-12-31T23:59:00', dollars: 4 }),
  ]);
  assert.deepEqual(
    buckets.map(({ dollars }) => dollars),
    [1, null, null, null, null, null, 6],
  );
  assert.equal(totals.dollars, 7);
  assert.equal(rows.length, 3);
});

test('the time of a conversation is counted once, and the cost of a minute holds every model that was billed', () => {
  const startedAt = '2026-12-31T10:00:00';
  const { totals, table } = summarize([
    usageRow({ startedAt, model: 'gpt-realtime-2.1', dollars: 0.08, sessionSeconds: 60 }),
    usageRow({ startedAt, line: 1, part: 'transcription', model: 'gpt-transcribe', usage: { seconds: 30 }, dollars: 0.01, sessionSeconds: null }),
    usageRow({ startedAt, line: 2, model: 'gpt-realtime-2.1', pricesId: 'second', dollars: 0.03, sessionSeconds: 60 }),
  ]);
  assert.deepEqual([totals.seconds, totals.sessions, round(totals.dollars), round(totals.dollarsPerMinute)], [120, 1, 0.12, 0.06]);
  assert.deepEqual([totals.inputTokens, totals.outputTokens, totals.tokens], [2000, 400, 2400]);
  assert.deepEqual(
    table.map(({ part, model, seconds, sessions, dollarsPerMinute, tokens }) => [part, model, seconds, sessions, round(dollarsPerMinute), tokens]),
    [
      ['voice', 'gpt-realtime-2.1', 120, 1, 0.055, 2400],
      ['transcription', 'gpt-transcribe', 30, 1, 0.02, null],
    ],
  );
});

test('a model without a price keeps its amounts, and the sum says that it is more', () => {
  const unknown = { model: 'mine', dollars: null, missing: ['audioInputPerMillion'] };
  const { totals, table } = summarize([usageRow({ startedAt: '2026-12-31T09:00:00' }), usageRow({ startedAt: '2026-12-31T10:00:00', ...unknown })]);
  assert.deepEqual([totals.dollars, totals.isPartial, totals.tokens], [0.06, true, 2400]);
  assert.deepEqual(
    table.map(({ model, dollars, isPartial, dollarsPerMinute }) => [model, dollars, isPartial, dollarsPerMinute]),
    [
      ['gemini-4-live', 0.06, false, 0.06],
      ['mine', null, false, null],
    ],
  );
});

test('a model keeps its color in every period, and from the ninth on they share one', () => {
  const rows = Array.from({ length: 10 }, (unused, index) => usageRow({ startedAt: `2026-12-${String(index + 20)}T09:00:00`, model: `model-${index}` }));
  const colorsIn = (period) => Object.fromEntries(summarize(rows, period).table.map(({ model, color }) => [model, color]));
  assert.equal(colorsIn('week')['model-7'], 8);
  assert.equal(colorsIn('month')['model-7'], 8);
  assert.deepEqual([colorsIn('month')['model-8'], colorsIn('month')['model-9']], [OTHER_MODELS, OTHER_MODELS]);
  const { models } = summarize(rows, 'month');
  assert.deepEqual(
    models.map(({ color }) => color),
    [1, 2, 3, 4, 5, 6, 7, 8, OTHER_MODELS],
  );
  assert.equal(round(models.at(-1).dollars), 0.12);
});

test('the latest conversation is the one written last, with everything it was billed for', () => {
  const rows = [
    usageRow({ startedAt: '2026-12-31T08:00:00', updatedAt: '2026-12-31T09:00:00.000Z', model: 'gpt-realtime-2.1' }),
    usageRow({ startedAt: '2026-12-31T08:00:00', line: 1, updatedAt: '2026-12-31T09:00:00.000Z', part: 'transcription', sessionSeconds: null }),
    usageRow({ startedAt: '2026-12-31T08:30:00', updatedAt: '2026-12-31T08:40:00.000Z' }),
  ];
  const { model, dollars, seconds, updatedAt } = latestSession(rows);
  assert.deepEqual([model, dollars, seconds, updatedAt], ['gpt-realtime-2.1', 0.12, 60, '2026-12-31T09:00:00.000Z']);
  assert.equal(latestSession([]), null);
});
