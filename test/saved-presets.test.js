import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSavedPresets } from '../src/storage/saved-presets.js';
import { usableStorage } from '../src/storage/usable-storage.js';
import { createValueStore } from '../src/storage/value-store.js';
import { createMemoryStorage } from './helpers/fake-browser.js';

const SAVED_PRESETS_KEY = 'nunchi-voice.saved-presets';
const PIRATE = { name: 'Pirate', common: { instructions: 'Speak like a pirate.' }, engines: { 'gemini-live': { voice: 'Kore' } } };
const openPresets = (storage) => createSavedPresets({ values: createValueStore({ storage, prefix: 'nunchi-voice' }) });
const stored = (storage) => JSON.parse(storage.getItem(SAVED_PRESETS_KEY));

test('a saved preset is kept under its name, for every engine, and comes back on the next visit', () => {
  const storage = createMemoryStorage();
  const presets = openPresets(storage);
  assert.deepEqual(presets.list(), []);
  assert.deepEqual(presets.save({ ...PIRATE, platformId: 'google' }), [{ id: 'saved.Pirate', ...PIRATE }]);
  assert.deepEqual(stored(storage), [{ id: 'saved.Pirate', ...PIRATE }], 'only the name and the two kinds of settings are kept');
  assert.deepEqual(openPresets(storage).list(), [{ id: 'saved.Pirate', ...PIRATE }]);
});

test('saving under a name that exists replaces that preset and moves it to the end', () => {
  const storage = createMemoryStorage();
  const presets = openPresets(storage);
  presets.save(PIRATE);
  presets.save({ name: 'Calm', common: {}, engines: {} });
  const names = presets.save({ ...PIRATE, common: { instructions: 'Speak like a captain.' } }).map((preset) => preset.name);
  assert.deepEqual(names, ['Calm', 'Pirate']);
  assert.equal(presets.list()[1].common.instructions, 'Speak like a captain.');
  assert.deepEqual(
    stored(storage).map((preset) => preset.name),
    ['Calm', 'Pirate'],
  );
});

test('removing a preset takes only that one out, and a name nobody saved changes nothing', () => {
  const storage = createMemoryStorage();
  const presets = openPresets(storage);
  presets.save(PIRATE);
  presets.save({ name: 'Calm', common: {}, engines: {} });
  assert.deepEqual(
    presets.remove('saved.nobody').map((preset) => preset.name),
    ['Pirate', 'Calm'],
  );
  assert.deepEqual(
    presets.remove('saved.Pirate').map((preset) => preset.name),
    ['Calm'],
  );
  assert.deepEqual(
    stored(storage).map((preset) => preset.name),
    ['Calm'],
  );
});

test('saved presets that are not a readable list are ignored, and saving starts a clean list', () => {
  for (const broken of ['{not json', '{"id":"saved.one","name":"one"}', 'null']) {
    const storage = createMemoryStorage();
    storage.setItem(SAVED_PRESETS_KEY, broken);
    const presets = openPresets(storage);
    assert.deepEqual(presets.list(), [], broken);
    presets.save(PIRATE);
    assert.deepEqual(
      stored(storage).map((preset) => preset.name),
      ['Pirate'],
      broken,
    );
  }
});

test('a storage that cannot be written still keeps a preset for this visit', () => {
  const values = createMemoryStorage();
  const readOnly = {
    getItem: values.getItem,
    setItem: () => {
      throw new Error('QuotaExceededError');
    },
  };
  const presets = openPresets(readOnly);
  assert.deepEqual(
    presets.save(PIRATE).map((preset) => preset.name),
    ['Pirate'],
  );
  assert.equal(values.getItem(SAVED_PRESETS_KEY), null, 'nothing could be written');
  assert.deepEqual(presets.remove('saved.Pirate'), []);
});

test('a browser that refuses to hand out its storage at all still gets a working page', () => {
  const refused = usableStorage(() => {
    throw new Error('SecurityError');
  });
  const presets = openPresets(refused);
  assert.deepEqual(presets.list(), []);
  assert.deepEqual(
    presets.save(PIRATE).map((preset) => preset.name),
    ['Pirate'],
  );
});

test('two tabs keep the presets of each other', () => {
  const storage = createMemoryStorage();
  const [firstTab, secondTab] = [openPresets(storage), openPresets(storage)];
  firstTab.save(PIRATE);
  const namesOf = (presets) => presets.map(({ name }) => name);
  assert.deepEqual(namesOf(secondTab.save({ name: 'Calm', common: {}, engines: {} })), ['Pirate', 'Calm']);
  assert.deepEqual(namesOf(firstTab.remove('saved.Pirate')), ['Calm']);
  assert.deepEqual(namesOf(secondTab.list()), ['Calm']);
});
