import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createBrowserDatabase } from '../src/storage/browser-database.js';
import { LOGS, MAX_HISTORY_RECORDS, RECORDS, createHistoryStore } from '../src/storage/history-store.js';
import { createMemoryTables } from '../src/storage/memory-tables.js';
import { createValueStore } from '../src/storage/value-store.js';
import { createMemoryStorage, until } from './helpers/fake-browser.js';
import { createFakeIndexedDB } from './helpers/fake-indexed-db.js';

const PREFIX = 'nunchi-voice';
const DATABASE = `${PREFIX}-sessions`;
const EARLIER_KEY = `${PREFIX}.history`;

const record = (id, extra = {}) => ({
  id,
  startedAt: '2026-11-25T12:00:00.000Z',
  durationMs: 1000,
  turns: [],
  notes: [],
  events: [],
  summary: { botTurns: 0 },
  ...extra,
});

const listed = (id, extra = {}) => {
  const { events, ...rest } = record(id, { eventCount: 0, ...extra });
  assert.ok(events);
  return rest;
};

function openHistory({ indexedDB = createFakeIndexedDB(), storage = createMemoryStorage(), prefix = PREFIX, ...options } = {}) {
  const database = createBrowserDatabase({ indexedDB, name: `${prefix}-sessions`, version: 1, tableNames: [RECORDS, LOGS] });
  return createHistoryStore({ database, channelName: `${prefix}-sessions`, earlierValues: createValueStore({ storage, prefix }), ...options });
}

const idsIn = async (history) => (await history.list()).map(({ id }) => id);

function storageWith(records) {
  const storage = createMemoryStorage();
  storage.setItem(EARLIER_KEY, typeof records === 'string' ? records : JSON.stringify(records));
  return storage;
}

test('records are listed newest first, whole, and survive a new visit', async () => {
  const indexedDB = createFakeIndexedDB();
  const history = openHistory({ indexedDB });
  assert.deepEqual(await history.list(), []);
  const events = [{ direction: 'server', at: 10, message: { type: 'setupComplete' } }];
  assert.equal(await history.add(record('a', { events })), true);
  assert.equal(await history.add(record('b')), true);
  const later = openHistory({ indexedDB });
  assert.deepEqual(await later.list(), [listed('b'), listed('a', { eventCount: 1 })]);
  assert.deepEqual(await later.read('a'), { ...record('a', { events }), eventCount: 1 });
  assert.equal(await later.read('unknown'), null);
  assert.equal('events' in indexedDB.rowsOf(DATABASE, RECORDS)[0], false, 'the events have a table of their own');
});

test('cost lines come back as they were saved, and a record whose lines cannot be read is not listed', async () => {
  const history = openHistory();
  const costParts = [{ part: 'voice', model: 'one', usage: { seconds: 3 }, price: null, dollars: null, missing: ['activePerMinute'] }];
  await history.add(record('a', { costParts }));
  await history.add(record('b', { costParts: 'broken' }));
  await history.add(record('c', { costParts: [{ usage: {} }] }));
  assert.deepEqual(await history.list(), [listed('a', { costParts })]);
});

test('only the latest records are kept, with their events, and the default cap is five hundred', async () => {
  assert.equal(MAX_HISTORY_RECORDS, 500);
  const indexedDB = createFakeIndexedDB();
  const history = openHistory({ indexedDB, maxRecords: 3 });
  for (const id of ['a', 'b', 'c', 'd', 'e']) await history.add(record(id));
  assert.deepEqual(await idsIn(history), ['e', 'd', 'c']);
  assert.deepEqual(
    indexedDB.rowsOf(DATABASE, LOGS).map(({ id }) => id),
    ['c', 'd', 'e'],
  );
});

test('a full database makes room by dropping the oldest records, but never empties the history for one that cannot fit', async () => {
  const indexedDB = createFakeIndexedDB();
  const history = openHistory({ indexedDB });
  const notes = ['x'.repeat(100)];
  for (const id of ['1', '2', '3', '4', '5', '6', '7']) await history.add(record(id, { notes }));
  indexedDB.limitCharacters(DATABASE, indexedDB.dump().length);
  assert.equal(await history.add(record('8', { notes: ['x'.repeat(300)] })), true);
  assert.deepEqual(await idsIn(history), ['8', '7', '6', '5', '4', '3']);
  assert.equal(await history.add(record('9', { notes: ['x'.repeat(10000)] })), false);
  assert.deepEqual(await idsIn(history), ['8'], 'a record that cannot fit takes no more than five others with it');
});

test('saving the same session again replaces it instead of adding a copy', async () => {
  const history = openHistory();
  await history.add(record('a', { cost: 1 }));
  await history.add(record('a', { cost: 2 }));
  assert.deepEqual(
    (await history.list()).map(({ id, cost }) => [id, cost]),
    [['a', 2]],
  );
});

test('a list asked for right after a record was added has it, without waiting in between', async () => {
  const history = openHistory();
  history.add(record('a'));
  const listed = idsIn(history);
  history.remove('a');
  assert.deepEqual(await listed, ['a']);
  assert.deepEqual(await idsIn(history), []);
});

test('one record or all of them can be deleted, with their events', async () => {
  const indexedDB = createFakeIndexedDB();
  const history = openHistory({ indexedDB });
  for (const id of ['a', 'b', 'c']) await history.add(record(id));
  await history.remove('b');
  assert.deepEqual(await idsIn(history), ['c', 'a']);
  assert.equal(indexedDB.rowsOf(DATABASE, LOGS).length, 2);
  await history.clear();
  assert.deepEqual(await history.list(), []);
  assert.equal(indexedDB.rowsOf(DATABASE, LOGS).length, 0);
});

test('a prefix keeps two playgrounds on one site apart', async () => {
  const indexedDB = createFakeIndexedDB();
  await openHistory({ indexedDB, prefix: 'first' }).add(record('a'));
  assert.deepEqual(await openHistory({ indexedDB, prefix: 'second' }).list(), []);
});

test('two tabs keep the sessions of each other', async () => {
  const indexedDB = createFakeIndexedDB();
  const [firstTab, secondTab] = [openHistory({ indexedDB }), openHistory({ indexedDB })];
  await firstTab.add(record('1'));
  await secondTab.add(record('2'));
  await firstTab.add(record('3'));
  assert.deepEqual(await idsIn(secondTab), ['3', '2', '1']);
  await secondTab.remove('1');
  assert.deepEqual(await idsIn(firstTab), ['3', '2']);
  await firstTab.clear();
  await secondTab.add(record('4'));
  assert.deepEqual(await idsIn(firstTab), ['4'], 'a cleared history does not come back');
});

test('records an earlier version left in local storage move over once, and are gone from there', async () => {
  const indexedDB = createFakeIndexedDB();
  const storage = storageWith([record('b'), record('a')]);
  await openHistory({ indexedDB, storage }).open();
  assert.equal(storage.getItem(EARLIER_KEY), null);
  const history = openHistory({ indexedDB, storage });
  assert.deepEqual(await idsIn(history), ['b', 'a']);
  await history.clear();
  assert.deepEqual(await openHistory({ indexedDB, storage }).list(), []);
});

test('records that could not be moved stay where they were', async () => {
  const indexedDB = createFakeIndexedDB();
  const storage = storageWith([record('a')]);
  await openHistory({ indexedDB }).open();
  indexedDB.refuseWrites(DATABASE);
  await openHistory({ indexedDB, storage }).open();
  assert.deepEqual(
    JSON.parse(storage.getItem(EARLIER_KEY)).map(({ id }) => id),
    ['a'],
  );
});

test('with memory only, earlier records are shown and stay, and one that is deleted does not come back', async () => {
  const storage = storageWith([record('c'), record('b'), record('a')]);
  const openVisit = () => openHistory({ indexedDB: null, storage });
  const history = openVisit();
  assert.deepEqual(await idsIn(history), ['c', 'b', 'a']);
  await history.remove('b');
  assert.deepEqual(await idsIn(openVisit()), ['c', 'a']);
  await history.clear();
  assert.deepEqual(await openVisit().list(), []);
  assert.equal(storage.getItem(EARLIER_KEY), null);
});

test('earlier records lose their secret values, moved or not', async () => {
  const turns = [
    { role: 'tool', text: '', name: 'sign_in', args: '{"user":"kim","password":"hunter2-secret"}', output: 'ok' },
    { role: 'bot', text: 'I used hunter2-secret.' },
  ];
  const events = [{ direction: 'client', at: 1, message: { item: { arguments: '{"password":"hunter2-secret"}' } } }];
  for (const indexedDB of [createFakeIndexedDB(), null]) {
    const storage = storageWith([record('old', { turns, events })]);
    const kept = JSON.stringify(await openHistory({ indexedDB, storage }).read('old'));
    assert.match(kept, /kim/);
    assert.equal(`${kept}${storage.dump()}`.includes('hunter2-secret'), false);
  }
});

test('broken or foreign saved data is read as an empty history', async () => {
  for (const broken of ['{not json', '{"a":1}']) assert.deepEqual(await openHistory({ storage: storageWith(broken) }).list(), [], broken);
});

test('records with a broken shape are skipped so the drawer can still open', async () => {
  const goodEvent = { direction: 'server', at: 10, message: { type: 'setupComplete' } };
  const broken = [
    record('bad-date', { startedAt: 'yesterday' }),
    record('bad-turns', { turns: [{ role: 'user', text: 42 }] }),
    record('no-summary', { summary: null }),
  ];
  const brokenEvents = [null, { direction: 'server', at: 10 }, { ...goodEvent, direction: 'sideways' }];
  const storage = storageWith([record('kept', { events: [goodEvent, ...brokenEvents] }), ...broken, { id: 7 }, 'text', null]);
  const moved = openHistory({ storage });
  assert.deepEqual(await idsIn(moved), ['kept']);
  assert.deepEqual((await moved.read('kept')).events, [goodEvent]);
  const history = openHistory();
  for (const row of [record('kept', { events: [goodEvent, ...brokenEvents] }), ...broken]) await history.add(row);
  assert.deepEqual(await idsIn(history), ['kept'], 'the same goes for what is in the database');
  assert.deepEqual((await history.read('kept')).events, [goodEvent]);
  assert.equal(await history.read('bad-date'), null);
});

test('sessions are found by what their events hold, in the name or in the content', async () => {
  const history = openHistory();
  const event = (message) => [{ direction: 'server', at: 1, message }];
  await history.add(record('a', { events: event({ type: 'response.done', reason: 'Rate limit' }) }));
  await history.add(record('b', { events: event({ setupComplete: {} }) }));
  await history.add(record('c', { notes: ['rate limit'] }));
  assert.deepEqual(await history.idsWithEventText('rate LIMIT'), ['a']);
  assert.deepEqual(await history.idsWithEventText('setupcomplete'), ['b']);
  assert.deepEqual(await history.idsWithEventText('nowhere'), []);
});

test('another tab hears of every change of the history', async () => {
  const indexedDB = createFakeIndexedDB();
  const [talking, watching] = [openHistory({ indexedDB }), openHistory({ indexedDB })];
  let changes = 0;
  const stopListening = watching.onChange(() => {
    changes += 1;
  });
  await talking.add(record('a'));
  await until(() => changes === 1, { what: 'the added record' });
  await talking.remove('a');
  await until(() => changes === 2, { what: 'the removed record' });
  await talking.clear();
  await until(() => changes === 3, { what: 'the cleared history' });
  stopListening();
});

test('a session that is saved again and again never drops more than five others for room', async () => {
  const kept = createMemoryTables([RECORDS, LOGS]);
  let isDiskFull = false;
  const database = {
    ...kept,
    isPersistent: async () => true,
    write: async (change) => {
      let isPut = false;
      change({ put: () => (isPut = true), remove: () => {}, clear: () => {} });
      if (isPut && isDiskFull) return { isSaved: false, isFull: true };
      kept.write(change);
      return { isSaved: true, isFull: false };
    },
  };
  const history = createHistoryStore({
    database,
    channelName: 'full-sessions',
    earlierValues: createValueStore({ storage: createMemoryStorage(), prefix: 'full' }),
  });
  for (let i = 10; i < 30; i++) await history.add(record(`session-${i}`));
  isDiskFull = true;
  for (let i = 0; i < 8; i++) await history.add(record('session-29', { notes: [`save ${i}`] }));
  assert.equal((await history.list()).length, 15);
});

test('a browser that refuses channels between tabs still keeps the history', async (context) => {
  const { BroadcastChannel: realChannel } = globalThis;
  context.after(() => Object.assign(globalThis, { BroadcastChannel: realChannel }));
  globalThis.BroadcastChannel = class {
    constructor() {
      throw new DOMException('refused', 'SecurityError');
    }
  };
  const history = openHistory();
  const stopListening = history.onChange(() => {});
  await history.add(record('a'));
  assert.deepEqual(await idsIn(history), ['a']);
  stopListening();
});
