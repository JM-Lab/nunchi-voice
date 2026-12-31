import { isPlainObject } from '../lib/plain-object.js';
import { withoutRecordSecrets } from '../lib/record-secrets.js';

export const MAX_HISTORY_RECORDS = 30;
export const RECORDS = 'records';
export const LOGS = 'logs';
const EARLIER_HISTORY = 'history';
const MAX_DROPPED_FOR_ROOM = 5;

function isEvent(event) {
  return isPlainObject(event) && (event.direction === 'client' || event.direction === 'server') && typeof event.at === 'number' && isPlainObject(event.message);
}

function isTurn(turn) {
  return isPlainObject(turn) && typeof turn.role === 'string' && typeof turn.text === 'string';
}

function isSessionRecord(record) {
  return (
    isPlainObject(record) &&
    typeof record.id === 'string' &&
    !Number.isNaN(Date.parse(record.startedAt)) &&
    typeof record.durationMs === 'number' &&
    Array.isArray(record.turns) &&
    record.turns.every(isTurn) &&
    Array.isArray(record.notes) &&
    record.notes.every((note) => typeof note === 'string') &&
    Array.isArray(record.events) &&
    record.events.every(isEvent) &&
    isPlainObject(record.summary)
  );
}

function putRecord(tables, { events, ...record }) {
  tables.put(RECORDS, record);
  tables.put(LOGS, { id: record.id, events });
}

function removeRecord(tables, recordId) {
  tables.remove(RECORDS, recordId);
  tables.remove(LOGS, recordId);
}

export function createHistoryStore({ database, earlierValues, maxRecords = MAX_HISTORY_RECORDS }) {
  let lastWork = null;

  function earlierRecords() {
    const stored = earlierValues.readJson(EARLIER_HISTORY);
    return Array.isArray(stored) ? stored.filter(isSessionRecord) : [];
  }

  function keepEarlier(records) {
    if (records.length) earlierValues.write(EARLIER_HISTORY, records);
    else earlierValues.remove(EARLIER_HISTORY);
  }

  async function takeEarlierRecords() {
    const isLasting = await database.isPersistent();
    if (earlierValues.read(EARLIER_HISTORY) === null) return;
    const records = earlierRecords().map((record) => withoutRecordSecrets(record));
    const { isSaved } = await database.write((tables) => records.forEach((record) => putRecord(tables, record)));
    keepEarlier(isSaved && isLasting ? [] : records);
  }

  function inOrder(work) {
    lastWork = (lastWork ?? takeEarlierRecords()).then(work);
    return lastWork;
  }

  async function dropPastLimit() {
    const records = await database.readAll(RECORDS);
    const dropped = records.slice(0, Math.max(0, records.length - maxRecords));
    if (dropped.length) await database.write((tables) => dropped.forEach(({ id }) => removeRecord(tables, id)));
  }

  async function add(record) {
    const save = () => database.write((tables) => putRecord(tables, record));
    let result = await save();
    for (let i = 0; result.isFull && i < MAX_DROPPED_FOR_ROOM; i++) {
      const [oldest] = await database.readAll(RECORDS);
      if (!oldest) break;
      await database.write((tables) => removeRecord(tables, oldest.id));
      result = await save();
    }
    await dropPastLimit();
    return result.isSaved;
  }

  async function list() {
    const [records, logs] = [await database.readAll(RECORDS), await database.readAll(LOGS)];
    const eventsById = new Map(logs.map(({ id, events }) => [id, events]));
    return records
      .map((record) => ({ ...record, events: eventsById.get(record.id) }))
      .filter(isSessionRecord)
      .reverse();
  }

  async function remove(recordId) {
    keepEarlier(earlierRecords().filter(({ id }) => id !== recordId));
    await database.write((tables) => removeRecord(tables, recordId));
  }

  async function clear() {
    keepEarlier([]);
    await database.write((tables) => [RECORDS, LOGS].forEach(tables.clear));
  }

  return {
    open: () => inOrder(() => {}),
    list: () => inOrder(list),
    add: (record) => inOrder(() => add(record)),
    remove: (recordId) => inOrder(() => remove(recordId)),
    clear: () => inOrder(clear),
    close: async () => {
      if (lastWork) await inOrder(database.close);
    },
  };
}
