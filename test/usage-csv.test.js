import { test } from 'node:test';
import assert from 'node:assert/strict';
import { usageCsv } from '../src/lib/usage-csv.js';
import { usageRow } from './helpers/usage-rows.js';

const cellsOf = (csv, lineNumber) => csv.split('\r\n')[lineNumber].split(',');

test('the CSV has one line for each row, with the amounts, the rates and the version of the prices', () => {
  const csv = usageCsv([usageRow({ startedAt: '2026-12-31T09:00:00Z' }), usageRow({ startedAt: '2026-12-31T10:00:00Z', price: null, dollars: null })]);
  const header = cellsOf(csv, 0);
  const valueIn = (lineNumber, name) => cellsOf(csv, lineNumber)[header.indexOf(name)];
  assert.equal(csv.split('\r\n').length, 4);
  assert.deepEqual(
    ['model', 'dollars', 'sessionSeconds', 'pricesId', 'usage.inputAudioTokens', 'price.audioInputPerMillion', 'usage.seconds'].map((name) => valueIn(1, name)),
    ['gemini-4-live', '0.06', '60', 'first', '1000', '3', ''],
  );
  assert.deepEqual([valueIn(2, 'dollars'), valueIn(2, 'price.audioInputPerMillion')], ['', '']);
  assert.equal(cellsOf(csv, 1).length, header.length);
});

test('a value with a comma, a quote or a line break stays one cell', () => {
  const csv = usageCsv([usageRow({ startedAt: '2026-12-31T09:00:00Z', model: 'my, "own"\nmodel', missing: ['first', 'second'] })]);
  assert.ok(csv.includes(',"my, ""own""\nmodel",'));
  assert.ok(csv.includes(',first second,'));
});
