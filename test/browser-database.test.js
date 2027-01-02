import { mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { createBrowserDatabase } from '../src/storage/browser-database.js';
import { settle } from './helpers/fake-browser.js';
import { createFakeIndexedDB } from './helpers/fake-indexed-db.js';

const NAME = 'database-test';
const SAVED = { isSaved: true, isFull: false };
const openTab = (indexedDB, { version = 1, tableNames = ['notes'] } = {}) => createBrowserDatabase({ indexedDB, name: NAME, version, tableNames });
const putNote =
  (id, text = id) =>
  (tables) =>
    tables.put('notes', { id, text });
const idsIn = async (database, tableName = 'notes') => (await database.readAll(tableName)).map(({ id }) => id);

test('rows come back in the order of their ids, in the browser database and in memory alike', async () => {
  for (const indexedDB of [createFakeIndexedDB(), null]) {
    const database = openTab(indexedDB);
    for (const id of ['b', 'c', 'a']) assert.deepEqual(await database.write(putNote(id)), SAVED);
    assert.deepEqual(await idsIn(database), ['a', 'b', 'c']);
    assert.deepEqual(await database.read('notes', 'b'), { id: 'b', text: 'b' });
    assert.equal(await database.read('notes', 'gone'), null);
    await database.write((tables) => {
      tables.remove('notes', 'b');
      tables.put('notes', { id: 'a', text: 'changed' });
    });
    assert.deepEqual(await database.readAll('notes'), [
      { id: 'a', text: 'changed' },
      { id: 'c', text: 'c' },
    ]);
    await database.write((tables) => tables.clear('notes'));
    assert.deepEqual(await database.readAll('notes'), []);
    assert.equal(await database.isPersistent(), indexedDB !== null);
  }
});

test('a browser that refuses the database gets one in memory', async () => {
  const refusing = {
    open: () => {
      throw new Error('SecurityError');
    },
  };
  const database = openTab(refusing);
  assert.deepEqual(await database.write(putNote('one')), SAVED);
  assert.deepEqual(await idsIn(database), ['one']);
  assert.equal(await database.isPersistent(), false);
});

test('a write that fails is reported, not thrown, and leaves what was there', async () => {
  const indexedDB = createFakeIndexedDB();
  const database = openTab(indexedDB);
  await database.write(putNote('one'));
  indexedDB.refuseWrites(NAME);
  assert.deepEqual(await database.write(putNote('two')), { isSaved: false, isFull: false });
  assert.deepEqual(await idsIn(database), ['one']);
  assert.deepEqual(await database.readAll('unknown'), []);
  assert.equal(await database.read('unknown', 'one'), null);
});

test('an open tab lets a newer version in and keeps saving after it', async () => {
  const indexedDB = createFakeIndexedDB();
  const olderTab = openTab(indexedDB);
  await olderTab.write(putNote('older'));
  const newerTab = openTab(indexedDB, { version: 2, tableNames: ['notes', 'costs'] });
  assert.deepEqual(await newerTab.write((tables) => tables.put('costs', { id: 'newer' })), SAVED);
  assert.equal(await newerTab.isPersistent(), true);
  assert.deepEqual(await olderTab.write(putNote('older again')), SAVED);
  assert.equal(await olderTab.isPersistent(), true);
  assert.deepEqual(await idsIn(newerTab), ['older', 'older again']);
  assert.deepEqual(await idsIn(newerTab, 'costs'), ['newer']);
});

test('a tab that never lets go sends the newer one to memory instead of leaving it waiting', async () => {
  const indexedDB = createFakeIndexedDB();
  indexedDB.open(NAME, 1);
  const database = openTab(indexedDB, { version: 2 });
  assert.deepEqual(await database.write(putNote('one')), SAVED);
  assert.equal(await database.isPersistent(), false);
});

test('works started together share one connection, and closing gives it back', async () => {
  const indexedDB = createFakeIndexedDB();
  const database = openTab(indexedDB);
  await Promise.all(['a', 'b', 'c'].map((id) => database.write(putNote(id))));
  assert.equal(indexedDB.connectionsTo(NAME), 1);
  await database.close();
  assert.equal(indexedDB.connectionsTo(NAME), 0);
});

test('two pages open a database one after the other', async () => {
  const indexedDB = createFakeIndexedDB();
  const asked = [];
  const slowRequest = {};
  const leftPage = openTab({
    open: () => {
      asked.push('left page');
      return slowRequest;
    },
  });
  const nextPage = openTab({
    open: (...target) => {
      asked.push('next page');
      return indexedDB.open(...target);
    },
  });
  leftPage.open();
  const written = nextPage.write(putNote('one'));
  await settle();
  assert.deepEqual(asked, ['left page']);
  slowRequest.onerror();
  assert.deepEqual(await written, SAVED);
  assert.deepEqual(asked, ['left page', 'next page']);
});

test('a browser without locks, or one that refuses them, opens the database all the same', async () => {
  const refusing = { request: () => Promise.reject(new Error('SecurityError')) };
  for (const locks of [undefined, refusing]) {
    const mocked = mock.getter(Object.getPrototypeOf(navigator), 'locks', () => locks);
    const database = openTab(createFakeIndexedDB());
    assert.deepEqual(await database.write(putNote('one')), SAVED);
    assert.equal(await database.isPersistent(), true);
    mocked.mock.restore();
  }
});
