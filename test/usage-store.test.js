import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createBrowserDatabase } from '../src/storage/browser-database.js';
import { USAGE, createUsageStore } from '../src/storage/usage-store.js';
import { settle, until } from './helpers/fake-browser.js';
import { createFakeIndexedDB } from './helpers/fake-indexed-db.js';

const NAME = 'ledger-test';
const SESSION = { startedAt: '2026-12-31T09:00:00.000Z', platformId: 'openai', adapterId: 'openai-realtime' };
const voiceLine = (values = {}) => ({
  part: 'voice',
  model: 'gpt-realtime-2.1',
  pricesId: 'first',
  pricesDate: '2026-12-31',
  since: 0,
  price: { audioInputPerMillion: 32 },
  usage: { inputAudioTokens: 100 },
  dollars: 0.0032,
  missing: [],
  ...values,
});
const openTab = (indexedDB) =>
  createUsageStore({
    database: createBrowserDatabase({ indexedDB, name: NAME, version: 1, tableNames: [USAGE] }),
    channelName: NAME,
    now: () => new Date('2026-12-31T09:01:00.000Z'),
  });

test('a session is written again and again but counted once, with the time and the model beside each amount', async () => {
  const store = openTab(createFakeIndexedDB());
  const ledger = store.openSession(SESSION);
  ledger.save({ parts: [voiceLine()], sessionSeconds: 10 });
  ledger.save({ parts: [voiceLine({ usage: { inputAudioTokens: 250 }, dollars: 0.008 })], sessionSeconds: 25 });
  const [row, ...others] = await store.list();
  assert.deepEqual(others, []);
  const { id, sessionId, ...rest } = row;
  assert.ok(sessionId.startsWith(`${SESSION.startedAt}.`));
  assert.equal(id, `${sessionId}.0`);
  assert.deepEqual(rest, {
    ...SESSION,
    ...voiceLine({ usage: { inputAudioTokens: 250 }, dollars: 0.008 }),
    line: 0,
    updatedAt: '2026-12-31T09:01:00.000Z',
    sessionSeconds: 25,
  });
  await store.close();
});

test('the time of a session is counted once: split where the prices changed, and not again for the other models', async () => {
  const store = openTab(null);
  const parts = [voiceLine(), voiceLine({ part: 'transcription', model: 'gpt-transcribe' }), voiceLine({ pricesId: 'second', since: 20_000 })];
  store.openSession(SESSION).save({ parts, sessionSeconds: 61.5 });
  const rows = await store.list();
  assert.deepEqual(
    rows.map(({ part, pricesId, line, sessionSeconds }) => [part, pricesId, line, sessionSeconds]),
    [
      ['voice', 'first', 0, 20],
      ['transcription', 'first', 1, null],
      ['voice', 'second', 2, 41.5],
    ],
  );
});

test('sessions started at the same moment stay apart, and one that used nothing leaves nothing', async () => {
  const store = openTab(createFakeIndexedDB());
  const lanes = ['left', 'right'].map((laneId) => store.openSession({ ...SESSION, laneId }));
  for (const lane of lanes) lane.save({ parts: [voiceLine()], sessionSeconds: 5 });
  store.openSession(SESSION).save({ parts: [], sessionSeconds: 2 });
  const rows = await store.list();
  assert.deepEqual(rows.map(({ laneId }) => laneId).sort(), ['left', 'right']);
  await store.close();
});

test('another tab is told of every write, until it stops listening', async () => {
  const indexedDB = createFakeIndexedDB();
  const [talking, watching] = [openTab(indexedDB), openTab(indexedDB)];
  let changes = 0;
  const stopListening = watching.onChange(() => {
    changes += 1;
  });
  const ledger = talking.openSession(SESSION);
  ledger.save({ parts: [voiceLine()], sessionSeconds: 5 });
  await until(() => changes === 1, { what: 'the first notice' });
  assert.equal((await watching.list()).length, 1);
  ledger.save({ parts: [voiceLine()], sessionSeconds: 6 });
  await until(() => changes === 2, { what: 'the second notice' });
  stopListening();
  await Promise.all([talking.close(), watching.close()]);
});

test('deleting takes every session away, tells the other tabs, and a running session writes itself again', async () => {
  const indexedDB = createFakeIndexedDB();
  const [talking, watching] = [openTab(indexedDB), openTab(indexedDB)];
  const ledger = talking.openSession(SESSION);
  ledger.save({ parts: [voiceLine()], sessionSeconds: 5 });
  assert.equal((await talking.list()).length, 1);
  let changes = 0;
  const stopListening = talking.onChange(() => {
    changes += 1;
  });
  await watching.clear();
  await until(() => changes === 1, { what: 'the notice' });
  assert.deepEqual(await talking.list(), []);
  ledger.save({ parts: [voiceLine()], sessionSeconds: 8 });
  assert.deepEqual(
    (await watching.list()).map(({ sessionSeconds }) => sessionSeconds),
    [8],
  );
  stopListening();
  assert.deepEqual([await watching.isPersistent(), await openTab(null).isPersistent()], [true, false]);
  await Promise.all([talking.close(), watching.close()]);
});

test('the database is closed only after the last write is through', async () => {
  const steps = [];
  const database = {
    isPersistent: async () => true,
    write: async () => {
      await settle(5);
      steps.push('written');
      return { isSaved: false };
    },
    close: async () => steps.push('closed'),
  };
  const store = createUsageStore({ database, channelName: NAME });
  store.openSession(SESSION).save({ parts: [voiceLine()], sessionSeconds: 5 });
  await store.close();
  assert.deepEqual(steps, ['written', 'closed']);
});

test('closing keeps the last write, and a store that cannot write throws nothing', async () => {
  const indexedDB = createFakeIndexedDB();
  const store = openTab(indexedDB);
  const ledger = store.openSession(SESSION);
  ledger.save({ parts: [voiceLine()], sessionSeconds: 5 });
  await store.close();
  assert.equal(indexedDB.rowsOf(NAME, USAGE).length, 1);
  assert.equal(indexedDB.connectionsTo(NAME), 0);
  indexedDB.refuseWrites(NAME);
  ledger.save({ parts: [voiceLine({ dollars: 1 })], sessionSeconds: 9 });
  await store.close();
  assert.equal(indexedDB.rowsOf(NAME, USAGE)[0].dollars, 0.0032);
});
