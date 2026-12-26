import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSavedToolSetup } from '../src/saved-tool-setup.js';
import { createMemoryStorage } from './helpers/fake-browser.js';

test('the tool setup of the page comes back on the next visit', () => {
  const storage = createMemoryStorage();
  assert.equal(createSavedToolSetup(() => storage).read(), null);
  const toolSetup = { servers: [], local: { sample: { enabled: true, approval: 'hint', tools: {} } }, callTimeoutMs: null };
  createSavedToolSetup(() => storage).save(toolSetup);
  assert.deepEqual(createSavedToolSetup(() => storage).read(), toolSetup);
});

test('storage that is broken, full or blocked leaves the page working with nothing saved', () => {
  const storage = createMemoryStorage();
  storage.setItem('nunchi-voice.saved-tools', '{broken');
  assert.equal(createSavedToolSetup(() => storage).read(), null);
  const blocked = createSavedToolSetup(() => {
    throw new Error('storage is blocked');
  });
  assert.equal(blocked.read(), null);
  assert.doesNotThrow(() => blocked.save({}));
});
