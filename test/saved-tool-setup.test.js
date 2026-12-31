import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSavedToolSetup } from '../src/storage/saved-tool-setup.js';
import { createValueStore } from '../src/storage/value-store.js';
import { createMemoryStorage } from './helpers/fake-browser.js';

const openToolSetup = (storage) => createSavedToolSetup({ values: createValueStore({ storage, prefix: 'nunchi-voice' }) });

test('the tool setup of the page comes back on the next visit', () => {
  const storage = createMemoryStorage();
  assert.equal(openToolSetup(storage).read(), null);
  const toolSetup = { servers: [], local: { sample: { enabled: true, approval: 'hint', tools: {} } }, callTimeoutMs: null };
  openToolSetup(storage).save(toolSetup);
  assert.deepEqual(openToolSetup(storage).read(), toolSetup);
});

test('storage that is broken or full leaves the page working with nothing saved', () => {
  const storage = createMemoryStorage();
  storage.setItem('nunchi-voice.saved-tools', '{broken');
  assert.equal(openToolSetup(storage).read(), null);
  const full = openToolSetup({
    ...createMemoryStorage(),
    setItem: () => {
      throw new Error('QuotaExceededError');
    },
  });
  assert.equal(full.read(), null);
  assert.doesNotThrow(() => full.save({}));
});

const serverSetup = (url, approval = 'hint') => ({ url, alias: 'shop', enabled: true, approval, tools: {} });
const sampleSetup = (enabled) => ({ sample: { enabled, approval: 'auto', tools: {} } });

function openTwoTabs(shownSetup, toolSetup = shownSetup) {
  const storage = createMemoryStorage();
  if (toolSetup) openToolSetup(storage).save(toolSetup);
  const tabs = [openToolSetup(storage), openToolSetup(storage)];
  for (const tab of tabs) tab.startFrom(shownSetup);
  return { tabs, stored: () => openToolSetup(storage).read() };
}

test('a tab saves only what changed in it, and leaves the choices of another tab', () => {
  const shop = serverSetup('https://shop.example/mcp');
  const { tabs, stored } = openTwoTabs({ servers: [shop], local: sampleSetup(true), callTimeoutMs: null });
  const strictShop = serverSetup(shop.url, 'ask');
  const added = serverSetup('https://notes.example/mcp');
  tabs[0].save({ servers: [strictShop, added], local: sampleSetup(true), callTimeoutMs: 5000 });
  tabs[1].save({ servers: [shop], local: sampleSetup(false), callTimeoutMs: null });
  assert.deepEqual(stored(), { servers: [strictShop, added], local: sampleSetup(false), callTimeoutMs: 5000 });
});

test('a server removed in one tab stays removed when another tab saves something else', () => {
  const [shop, notes] = [serverSetup('https://shop.example/mcp'), serverSetup('https://notes.example/mcp')];
  const { tabs, stored } = openTwoTabs({ servers: [shop, notes], local: sampleSetup(true), callTimeoutMs: null });
  tabs[0].save({ servers: [notes], local: sampleSetup(true), callTimeoutMs: null });
  tabs[1].save({ servers: [shop, notes], local: sampleSetup(false), callTimeoutMs: null });
  assert.deepEqual(stored(), { servers: [notes], local: sampleSetup(false), callTimeoutMs: null });
});

test('two tabs opened before anything was saved keep the choices of each other', () => {
  const { tabs, stored } = openTwoTabs({ servers: [], local: sampleSetup(false), callTimeoutMs: null }, null);
  const shop = serverSetup('https://shop.example/mcp');
  tabs[0].save({ servers: [], local: sampleSetup(true), callTimeoutMs: 5000 });
  tabs[1].save({ servers: [shop], local: sampleSetup(false), callTimeoutMs: null });
  assert.deepEqual(stored(), { servers: [shop], local: sampleSetup(true), callTimeoutMs: 5000 });
});
