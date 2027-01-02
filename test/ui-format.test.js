import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTranslator } from '../src/i18n/index.js';
import { durationText, timeText, tokensText } from '../src/ui/format.js';

const translate = createTranslator('en');

test('durations read as seconds, or minutes and seconds', () => {
  assert.equal(durationText(400, translate), '0s');
  assert.equal(durationText(59_400, translate), '59s');
  assert.equal(durationText(60_000, translate), '1m 0s');
  assert.equal(durationText(125_600, translate), '2m 6s');
});

test('a long time reads in hours and minutes, and an unknown amount has no text', () => {
  assert.equal(timeText(3599, translate), '59m 59s');
  assert.equal(timeText(3600, translate), '1h 0m');
  assert.equal(timeText(7325, translate), '2h 2m');
  assert.deepEqual([timeText(null, translate), tokensText(null), tokensText(12_345)], [null, null, '12,345']);
});
