import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createValueStore } from '../src/storage/value-store.js';
import { createMemoryStorage } from './helpers/fake-browser.js';

test('text is kept as it is and anything else as json, under names that carry the prefix', () => {
  const storage = createMemoryStorage();
  const values = createValueStore({ storage, prefix: 'values-test' });
  assert.equal(values.write('theme', 'dark'), true);
  assert.equal(values.write('mic', { echo: false }), true);
  assert.deepEqual(storage.keys(), ['values-test.theme', 'values-test.mic']);
  assert.equal(values.read('theme'), 'dark');
  assert.deepEqual(values.readJson('mic'), { echo: false });
  values.remove('mic');
  assert.equal(values.read('mic'), null);
});

test('nothing stored, or something that is not json, is read as null', () => {
  const storage = createMemoryStorage();
  storage.setItem('values-test.mic', '{not json');
  const values = createValueStore({ storage, prefix: 'values-test' });
  assert.equal(values.readJson('mic'), null);
  assert.equal(values.readJson('missing'), null);
});

test('a full storage is reported, not thrown', () => {
  const full = {
    ...createMemoryStorage(),
    setItem: () => {
      throw new Error('QuotaExceededError');
    },
  };
  assert.equal(createValueStore({ storage: full, prefix: 'values-test' }).write('theme', 'dark'), false);
});
