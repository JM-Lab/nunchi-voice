import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_HISTORY_RECORDS, createHistoryStore } from '../src/lib/history-store.js';
import { withoutRecordSecrets } from '../src/lib/record-secrets.js';

const STORAGE_KEY = 'nunchi-voice.history';

function createMemoryStorage({ quotaCharacters = Infinity } = {}) {
  const values = new Map();
  return {
    getItem: (name) => (values.has(name) ? values.get(name) : null),
    setItem: (name, value) => {
      if (String(value).length > quotaCharacters) throw new Error('QuotaExceededError');
      values.set(name, String(value));
    },
    removeItem: (name) => values.delete(name),
  };
}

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

test('records are listed newest first and survive a new store on the same storage', () => {
  const storage = createMemoryStorage();
  const history = createHistoryStore({ store: storage });
  assert.deepEqual(history.list(), []);
  assert.equal(history.add(record('a')), true);
  assert.equal(history.add(record('b')), true);
  assert.deepEqual(
    history.list().map((kept) => kept.id),
    ['b', 'a'],
  );
  assert.deepEqual(
    createHistoryStore({ store: storage })
      .list()
      .map((kept) => kept.id),
    ['b', 'a'],
  );
  history.list().pop();
  assert.equal(history.list().length, 2, 'the list is a copy');
});

test('only the latest records are kept and the default cap is thirty', () => {
  assert.equal(MAX_HISTORY_RECORDS, 30);
  const storage = createMemoryStorage();
  const history = createHistoryStore({ store: storage, maxRecords: 3 });
  for (const id of ['a', 'b', 'c', 'd', 'e']) history.add(record(id));
  assert.deepEqual(
    history.list().map((kept) => kept.id),
    ['e', 'd', 'c'],
  );
  assert.equal(JSON.parse(storage.getItem(STORAGE_KEY)).length, 3);
});

test('saving the same session again replaces it instead of adding a copy', () => {
  const history = createHistoryStore({ store: createMemoryStorage() });
  history.add(record('a', { cost: 1 }));
  history.add(record('b'));
  history.add(record('a', { cost: 2 }));
  assert.deepEqual(
    history.list().map((kept) => [kept.id, kept.cost]),
    [
      ['a', 2],
      ['b', undefined],
    ],
  );
});

test('the oldest records are dropped until the rest fits the size limit', () => {
  const history = createHistoryStore({ store: createMemoryStorage(), maxCharacters: 700 });
  for (const id of ['a', 'b', 'c']) history.add(record(id, { text: 'x'.repeat(120) }));
  assert.deepEqual(
    history.list().map((kept) => kept.id),
    ['c', 'b'],
  );
});

test('a full browser storage drops old records instead of failing, and a record too big for it leaves the earlier ones', () => {
  const storage = createMemoryStorage({ quotaCharacters: 500 });
  const history = createHistoryStore({ store: storage });
  assert.equal(history.add(record('a', { text: 'x'.repeat(150) })), true);
  assert.equal(history.add(record('b', { text: 'x'.repeat(150) })), true);
  assert.deepEqual(
    history.list().map((kept) => kept.id),
    ['b'],
  );
  assert.equal(history.add(record('c', { text: 'x'.repeat(1000) })), false);
  assert.deepEqual(
    history.list().map((kept) => kept.id),
    ['b'],
    'the earlier record survives a record that cannot fit',
  );
  assert.deepEqual(
    createHistoryStore({ store: storage })
      .list()
      .map((kept) => kept.id),
    ['b'],
  );
});

test('one record or all of them can be deleted', () => {
  const storage = createMemoryStorage();
  const history = createHistoryStore({ store: storage });
  for (const id of ['a', 'b', 'c']) history.add(record(id));
  history.remove('b');
  assert.deepEqual(
    history.list().map((kept) => kept.id),
    ['c', 'a'],
  );
  history.clear();
  assert.deepEqual(history.list(), []);
  assert.equal(storage.getItem(STORAGE_KEY), null);
});

test('broken or foreign saved data is read as an empty history', () => {
  const storage = createMemoryStorage();
  storage.setItem(STORAGE_KEY, '{not json');
  assert.deepEqual(createHistoryStore({ store: storage }).list(), []);
  storage.setItem(STORAGE_KEY, '{"a":1}');
  assert.deepEqual(createHistoryStore({ store: storage }).list(), []);
});

test('records with a broken shape are skipped so the drawer can still open', () => {
  const storage = createMemoryStorage();
  storage.setItem(
    STORAGE_KEY,
    JSON.stringify([
      record('kept'),
      record('bad-date', { startedAt: 'yesterday' }),
      record('bad-turns', { turns: [{ role: 'user', text: 42 }] }),
      record('no-summary', { summary: null }),
      { id: 7 },
      'text',
      null,
    ]),
  );
  assert.deepEqual(
    createHistoryStore({ store: storage })
      .list()
      .map((kept) => kept.id),
    ['kept'],
  );
});

test('a prefix keeps two playgrounds on one site apart', () => {
  const storage = createMemoryStorage();
  createHistoryStore({ store: storage, prefix: 'first' }).add(record('a'));
  assert.equal(createHistoryStore({ store: storage, prefix: 'second' }).list().length, 0);
  assert.ok(storage.getItem('first.history'));
});

test('a stored record whose events are broken is dropped instead of breaking the page', () => {
  const storage = createMemoryStorage();
  const goodEvent = { direction: 'server', at: 10, message: { type: 'setupComplete' } };
  storage.setItem(
    STORAGE_KEY,
    JSON.stringify([
      record('good', { events: [goodEvent] }),
      record('null-event', { events: [null] }),
      record('no-message', { events: [{ direction: 'server', at: 10 }] }),
      record('bad-direction', { events: [{ ...goodEvent, direction: 'sideways' }] }),
    ]),
  );
  assert.deepEqual(
    createHistoryStore({ store: storage })
      .list()
      .map((kept) => kept.id),
    ['good'],
  );
});

test('two tabs keep the sessions of each other', () => {
  const store = createMemoryStorage();
  const [firstTab, secondTab] = [createHistoryStore({ store }), createHistoryStore({ store })];
  firstTab.add(record('one'));
  secondTab.add(record('two'));
  firstTab.add(record('three'));
  const idsIn = (tab) => tab.list().map(({ id }) => id);
  assert.deepEqual(idsIn(secondTab), ['three', 'two', 'one']);
  secondTab.remove('one');
  assert.deepEqual(idsIn(firstTab), ['three', 'two']);
  firstTab.clear();
  secondTab.add(record('four'));
  assert.deepEqual(idsIn(firstTab), ['four'], 'a cleared history does not come back');
});

test('records kept by an earlier version lose their secret values', () => {
  const storage = createMemoryStorage();
  const history = createHistoryStore({ store: storage });
  const turns = [
    { role: 'tool', text: '', name: 'sign_in', args: '{"user":"kim","password":"hunter2-secret"}', output: 'ok' },
    { role: 'bot', text: 'I used hunter2-secret.' },
  ];
  const events = [{ direction: 'client', at: 1, message: { item: { arguments: '{"password":"hunter2-secret"}' } } }];
  history.add(record('old', { turns, events }));
  history.add(record('plain', { turns: [{ role: 'user', text: 'hello' }] }));

  history.rewrite(withoutRecordSecrets);

  const kept = storage.getItem(STORAGE_KEY);
  assert.equal(kept.includes('hunter2-secret'), false);
  assert.match(kept, /"user\\":\\"kim/);
  assert.equal(history.list().length, 2);
  history.rewrite(withoutRecordSecrets);
  assert.equal(storage.getItem(STORAGE_KEY), kept);
});
