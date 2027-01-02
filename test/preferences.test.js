import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPreferences } from '../src/storage/preferences.js';
import { createValueStore } from '../src/storage/value-store.js';
import { createMemoryStorage } from './helpers/fake-browser.js';

const openPreferences = (storage) => createPreferences({ values: createValueStore({ storage, prefix: 'prefs-test' }) });

test('a choice is read back only when it is one of the allowed values', () => {
  const store = createMemoryStorage();
  const preferences = openPreferences(store);
  assert.equal(preferences.read('theme', ['light', 'dark']), null);
  assert.equal(preferences.write('theme', 'dark'), true);
  assert.equal(store.getItem('prefs-test.theme'), 'dark', 'names carry the prefix');
  assert.equal(preferences.read('theme', ['light', 'dark']), 'dark');
  store.setItem('prefs-test.theme', 'purple');
  assert.equal(preferences.read('theme', ['light', 'dark']), null, 'a value written by something else is not trusted');
});

test('a flag is on only after it was written on', () => {
  const preferences = openPreferences(createMemoryStorage());
  assert.equal(preferences.readFlag('captions'), false);
  preferences.writeFlag('captions', true);
  assert.equal(preferences.readFlag('captions'), true);
  preferences.writeFlag('captions', false);
  assert.equal(preferences.readFlag('captions'), false);
});

test('an object comes back as an object whatever was stored', () => {
  const store = createMemoryStorage();
  const preferences = openPreferences(store);
  assert.deepEqual(preferences.readObject('mic'), {});
  preferences.write('mic', { echoCancellation: false });
  assert.deepEqual(preferences.readObject('mic'), { echoCancellation: false });
  for (const broken of ['{not json', '[1, 2]', 'null', '"text"', '42']) {
    store.setItem('prefs-test.mic', broken);
    assert.deepEqual(preferences.readObject('mic'), {}, broken);
  }
});

test('a storage that refuses to write is reported, not thrown', () => {
  const full = {
    getItem: () => null,
    setItem: () => {
      throw new Error('QuotaExceededError');
    },
  };
  const preferences = openPreferences(full);
  assert.equal(preferences.write('theme', 'dark'), false);
  assert.equal(preferences.writeFlag('captions', true), false);
});
