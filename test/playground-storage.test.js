import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newComparison } from '../src/lib/comparison.js';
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
  assert.deepEqual(recordsIn(indexedDB, 'lab'), [{ ...RECORD, eventCount: 0 }]);
});

test('a host that brings its own local storage gets no conversations written to the browser unless it says where', async (context) => {
  const { indexedDB } = useBrowserStorage(context, browserStorages());
  const inMemory = openPlaygroundStorage({ prefix: 'lab', hostStorage: { localStorage: createMemoryStorage() } });
  await inMemory.history.add(RECORD);
  assert.deepEqual(await inMemory.history.read(RECORD.id), { ...RECORD, eventCount: 0 });
  assert.deepEqual(indexedDB.names(), []);
  const chosen = openPlaygroundStorage({ prefix: 'lab', hostStorage: { localStorage: createMemoryStorage(), indexedDB } });
  await chosen.history.add(RECORD);
  assert.deepEqual(indexedDB.names(), ['lab-sessions']);
});

test('usage goes to a database of its own, and stays in memory for a host that brings its own local storage', async (context) => {
  const { indexedDB } = useBrowserStorage(context, browserStorages());
  const spend = async (hostStorage) => {
    const { usage } = openPlaygroundStorage({ prefix: 'lab', hostStorage });
    usage.openSession({ startedAt: RECORD.startedAt }).save({ parts: [{ part: 'voice', since: 0, usage: { seconds: 5 } }], sessionSeconds: 5 });
    await usage.close();
  };
  await spend({ localStorage: createMemoryStorage() });
  assert.deepEqual(indexedDB.names(), []);
  await spend({});
  assert.deepEqual(indexedDB.names(), ['lab-usage']);
  assert.equal(indexedDB.rowsOf('lab-usage', 'usage').length, 1);
});

test('comparisons get a database of their own, opened by the first use and closed with it', async (context) => {
  const { indexedDB } = useBrowserStorage(context, browserStorages());
  const { comparisons } = openPlaygroundStorage({ prefix: 'lab' });
  await comparisons.close();
  assert.deepEqual(indexedDB.names(), []);
  comparisons.save('test', () => newComparison({ id: 'test', name: 'Test', at: 1 }));
  await comparisons.close();
  assert.deepEqual(indexedDB.names(), ['lab-comparisons']);
  assert.equal(indexedDB.rowsOf('lab-comparisons', 'comparisons').length, 1, 'closing waits for what was being saved');
  assert.equal(indexedDB.connectionsTo('lab-comparisons'), 0);
});

test('a host that keeps no history gets comparisons for the visit only', async (context) => {
  const { indexedDB } = useBrowserStorage(context, browserStorages());
  const { comparisons } = openPlaygroundStorage({ prefix: 'lab', keepsComparisons: false });
  await comparisons.save('test', () => newComparison({ id: 'test', name: 'Test', at: 1 }));
  assert.equal((await comparisons.list()).length, 1);
  assert.equal(await comparisons.isKept(), false);
  assert.deepEqual(indexedDB.names(), []);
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
