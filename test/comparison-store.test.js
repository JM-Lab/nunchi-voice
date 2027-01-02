import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addTurn, newComparison } from '../src/lib/comparison.js';
import { createBrowserDatabase } from '../src/storage/browser-database.js';
import { CLIPS, COMPARISONS, createComparisonStore } from '../src/storage/comparison-store.js';
import { createFakeIndexedDB } from './helpers/fake-indexed-db.js';

const NAME = 'comparison-store-test';
const SPOKEN = { id: 'turn', kind: 'voice', text: 'Hello', clipId: 'clip', clipMs: 900 };
const CLIP = { id: 'clip', bytes: new Uint8Array([1, 2, 3]).buffer, mimeType: 'audio/webm' };

const openStore = (indexedDB) =>
  createComparisonStore({ database: createBrowserDatabase({ indexedDB, name: NAME, version: 1, tableNames: [COMPARISONS, CLIPS] }) });
const save = (store, comparison) => store.save(comparison.id, () => comparison);
const named = (id, at) => newComparison({ id, name: id, at });
const namesIn = async (store) => (await store.list()).map((comparison) => comparison.name);

test('comparisons and clips come back after a reload, the latest changed one first', async () => {
  const indexedDB = createFakeIndexedDB();
  const store = openStore(indexedDB);
  await save(store, named('older', 1));
  await save(store, named('newer', 2));
  await store.saveClip(CLIP);
  const reloaded = openStore(indexedDB);
  assert.deepEqual(await namesIn(reloaded), ['newer', 'older']);
  assert.deepEqual([...new Uint8Array((await reloaded.readClip('clip')).bytes)], [1, 2, 3]);
  assert.equal(await reloaded.readClip('gone'), null);
  assert.equal(await reloaded.isKept(), true);
});

test('deleting a comparison deletes its clips, and a copy keeps its own', async () => {
  const indexedDB = createFakeIndexedDB();
  const store = openStore(indexedDB);
  const original = addTurn(named('original', 1), SPOKEN);
  await save(store, original);
  await store.saveClip(CLIP);
  await store.copyClips(
    new Map([
      ['clip', 'clip-copy'],
      ['gone', 'gone-copy'],
    ]),
  );
  await store.remove(original);
  assert.deepEqual(await store.list(), []);
  assert.deepEqual(
    indexedDB.rowsOf(NAME, CLIPS).map((clip) => clip.id),
    ['clip-copy'],
  );
});

test('without a database everything works for the visit and says that it is not kept', async () => {
  const store = openStore(null);
  await save(store, addTurn(named('only', 1), SPOKEN));
  await store.saveClip(CLIP);
  assert.deepEqual(await namesIn(store), ['only']);
  assert.equal((await store.readClip('clip')).mimeType, 'audio/webm');
  assert.equal(await store.isKept(), false);
  await store.remove((await store.list())[0]);
  assert.deepEqual(await store.list(), []);
});

test('a refused write keeps the newer version for the visit', async () => {
  const indexedDB = createFakeIndexedDB();
  const store = openStore(indexedDB);
  await save(store, named('test', 1));
  indexedDB.refuseWrites(NAME);
  await save(store, { ...named('test', 1), name: 'Renamed', updatedAt: 2 });
  await store.saveClip(CLIP);
  assert.deepEqual(await namesIn(store), ['Renamed']);
  assert.equal((await store.readClip('clip')).mimeType, 'audio/webm');
  assert.equal(await store.isKept(), false);
});
