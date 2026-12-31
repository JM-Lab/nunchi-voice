import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTranslator } from '../src/i18n/index.js';
import { durationText, renderHistoryPanel } from '../src/ui/history-panel.js';
import { findByText, installFakeDom, texts } from './helpers/fake-dom.js';

const dom = installFakeDom();
const translate = createTranslator('en');

const RECORDS = [
  {
    id: 'b',
    startedAt: '2026-11-25T12:30:00.000Z',
    durationMs: 72_400,
    connectionMode: 'live',
    adapterId: 'gemini-live',
    model: 'gemini-3.8-live',
    turns: [
      { role: 'user', text: 'Is it open late?' },
      { role: 'bot', text: 'Until ten.' },
    ],
    notes: [],
    summary: { botTurns: 4, averageLatencyMs: 482 },
    cost: 0.0039,
    costParts: [{ missing: [] }],
  },
  {
    id: 'a',
    startedAt: '2026-11-25T12:00:00.000Z',
    durationMs: 2_300,
    connectionMode: 'mock',
    adapterId: 'openai-live',
    model: 'gpt-live-1.1',
    turns: [],
    notes: ['HTTP 401: bad key'],
    summary: { botTurns: 1, averageLatencyMs: null },
    cost: null,
  },
];

function render(overrides = {}) {
  const calls = [];
  const record =
    (name) =>
    (...args) =>
      calls.push([name, ...args.filter((arg) => !arg?.preventDefault).map((arg) => arg.id)]);
  const container = dom.container('aside');
  renderHistoryPanel(container, {
    translate,
    records: RECORDS,
    maxRecords: 500,
    sessionActive: false,
    formatDate: (isoDate) => `date ${isoDate.slice(11, 16)}`,
    engineLabel: (adapterId) => `engine ${adapterId}`,
    onOpen: record('open'),
    onCopy: record('copy'),
    onDelete: record('delete'),
    onClear: record('clear'),
    onClose: record('close'),
    ...overrides,
  });
  return { container, calls };
}

test('each saved session shows when, which engine, how it went and its first words', () => {
  const { container } = render();
  assert.match(texts(container, '.hint')[0], /The latest 30 are listed here\. Past 500, the oldest are deleted\. Audio is not saved\.$/);
  const [live, demo] = container.querySelectorAll('.record');
  assert.equal(live.querySelector('.record-title').textContent, 'date 12:30Live API');
  assert.deepEqual(texts(live, '.record-detail'), ['engine gemini-live · gemini-3.8-live', '1m 12s · 4 replies · 0.48s average delay · $0.0039']);
  assert.equal(live.querySelector('.record-preview').textContent, 'Is it open late?');
  assert.equal(demo.querySelector('.record-title').textContent, 'date 12:00Demo');
  assert.equal(texts(demo, '.record-detail')[1], '2s · 1 reply');
  assert.equal(demo.querySelector('.record-preview').textContent, 'HTTP 401: bad key');
});

test('a record can be opened, copied or deleted, and the whole list cleared or closed', () => {
  const { container, calls } = render();
  const live = container.querySelector('.record');
  live.querySelector('.record-open').dispatch('click');
  findByText(live, 'button', 'Copy as JSON').dispatch('click');
  findByText(live, 'button', 'Delete').dispatch('click');
  findByText(container, 'button', 'Delete all').dispatch('click');
  findByText(container, 'button', 'Close').dispatch('click');
  assert.deepEqual(calls, [['open', 'b'], ['copy', 'b'], ['delete', 'b'], ['clear'], ['close']]);
});

test('while a session runs the records cannot be opened and the panel says why', () => {
  const { container } = render({ sessionActive: true });
  assert.ok(container.querySelectorAll('.record-open').every((button) => button.disabled));
  assert.ok(texts(container, '.hint').includes('Stop the running session to open a saved one.'));
});

test('an empty history says so and offers nothing to clear', () => {
  const { container } = render({ records: [] });
  assert.deepEqual(texts(container, '.empty'), ['No saved sessions yet.']);
  assert.equal(findByText(container, 'button', 'Delete all'), null);
  assert.equal(container.querySelectorAll('.record').length, 0);
});

test('durations read as seconds, or minutes and seconds', () => {
  assert.equal(durationText(400, translate), '0s');
  assert.equal(durationText(59_400, translate), '59s');
  assert.equal(durationText(60_000, translate), '1m 0s');
  assert.equal(durationText(125_600, translate), '2m 6s');
});

test('a note kept as a text key is read in the language of the page', () => {
  const lost = { ...RECORDS[1], id: 'lost', notes: ['error.connectionLost'] };
  const { container } = render({ records: [lost] });
  assert.equal(container.querySelector('.record-preview').textContent, 'The connection was lost. Start again for a new session.');
});

test('a record with nothing said shows its first note, or no preview at all', () => {
  const quiet = { ...RECORDS[1], id: 'quiet', notes: [], summary: { botTurns: 0, averageLatencyMs: null } };
  const { container } = render({ records: [RECORDS[1], quiet] });
  const [failed, silent] = container.querySelectorAll('.record');
  assert.equal(failed.querySelector('.record-preview').textContent, 'HTTP 401: bad key');
  assert.equal(silent.querySelector('.record-preview'), null);
});

test('a cost that leaves something out says so in the list', () => {
  const [record] = RECORDS;
  const { container } = render({
    records: [
      { ...record, costParts: [{ missing: ['otherInputPerMillion'] }] },
      { ...record, costParts: undefined },
    ],
  });
  const [partial, earlier] = texts(container, '.record-detail').filter((detail) => detail.includes('$'));
  assert.ok(partial.endsWith('$0.0039 or more'));
  assert.ok(earlier.endsWith('$0.0039'), 'a record from before the cost lines opens as it was');
});
