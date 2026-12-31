import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openPlaygroundStorage } from '../src/storage/playground-storage.js';
import { createMemoryStorage } from './helpers/fake-browser.js';
import { createFakeIndexedDB, recordsIn } from './helpers/fake-indexed-db.js';

const RECORD = {
  id: '2026-12-31T00:00:00.000Z',
  startedAt: '2026-12-31T00:00:00.000Z',
  durationMs: 1000,
  turns: [{ role: 'user', text: 'hello' }],
  notes: [],
  events: [],
  summary: {},
};

function useBrowserStorage(context, storages) {
  for (const [name, value] of Object.entries(storages)) {
    const original = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { value, configurable: true });
    context.after(() => (original ? Object.defineProperty(globalThis, name, original) : delete globalThis[name]));
  }
  return storages;
}

const browserStorages = () => ({ localStorage: createMemoryStorage(), sessionStorage: createMemoryStorage(), indexedDB: createFakeIndexedDB() });

test('choices, keys and records each go to the storage of the browser that fits them, under one prefix', async (context) => {
  const { localStorage, sessionStorage, indexedDB } = useBrowserStorage(context, browserStorages());
  const { preferences, keys, history } = openPlaygroundStorage({ prefix: 'lab' });
  preferences.write('theme', 'dark');
  keys.write('openai', 'sk-test');
  await history.add(RECORD);
  assert.deepEqual(localStorage.keys(), ['lab.theme']);
  assert.deepEqual(sessionStorage.keys(), ['lab.key.openai']);
  assert.deepEqual(indexedDB.names(), ['lab-sessions']);
  assert.deepEqual(recordsIn(indexedDB, 'lab'), [RECORD]);
});

test('a host that brings its own local storage gets no conversations written to the browser unless it says where', async (context) => {
  const { indexedDB } = useBrowserStorage(context, browserStorages());
  const inMemory = openPlaygroundStorage({ prefix: 'lab', hostStorage: { localStorage: createMemoryStorage() } });
  await inMemory.history.add(RECORD);
  assert.deepEqual(await inMemory.history.list(), [RECORD]);
  assert.deepEqual(indexedDB.names(), []);
  const chosen = openPlaygroundStorage({ prefix: 'lab', hostStorage: { localStorage: createMemoryStorage(), indexedDB } });
  await chosen.history.add(RECORD);
  assert.deepEqual(indexedDB.names(), ['lab-sessions']);
});

test('the database is opened by the first use of the history and closed with it', async (context) => {
  const { indexedDB } = useBrowserStorage(context, browserStorages());
  const { history } = openPlaygroundStorage({ prefix: 'lab' });
  await history.close();
  assert.deepEqual(indexedDB.names(), [], 'a history nobody used opens nothing');
  history.add(RECORD);
  await history.close();
  assert.equal(recordsIn(indexedDB, 'lab').length, 1, 'closing waits for what was being saved');
  assert.equal(indexedDB.connectionsTo('lab-sessions'), 0);
});
