import { isPlainObject } from '../lib/plain-object.js';
import { withoutRecordSecrets } from '../lib/record-secrets.js';
import { createChangeNotice } from './change-notice.js';

export const MAX_HISTORY_RECORDS = 500;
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

function isCostPart(line) {
  return isPlainObject(line) && isPlainObject(line.usage) && Array.isArray(line.missing);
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
    (record.costParts === undefined || (Array.isArray(record.costParts) && record.costParts.every(isCostPart))) &&
    isPlainObject(record.summary)
  );
}

function putRecord(tables, { events, ...record }) {
  tables.put(RECORDS, { ...record, eventCount: events.length });
  tables.put(LOGS, { id: record.id, events });
}

function removeRecord(tables, recordId) {
  tables.remove(RECORDS, recordId);
  tables.remove(LOGS, recordId);
}

export function createHistoryStore({ database, channelName, earlierValues, maxRecords = MAX_HISTORY_RECORDS }) {
  const notice = createChangeNotice(channelName);
  let lastWork = null;
  let roomFor = { recordId: null, dropsLeft: 0 };

  function earlierRecords() {
    const stored = earlierValues.readJson(EARLIER_HISTORY);
    return Array.isArray(stored) ? stored.filter((record) => isSessionRecord(record) && Array.isArray(record.events)) : [];
  }

  function keepEarlier(records) {
    if (records.length) earlierValues.write(EARLIER_HISTORY, records);
    else earlierValues.remove(EARLIER_HISTORY);
  }

  async function takeEarlierRecords() {
    const isLasting = await database.isPersistent();
    if (earlierValues.read(EARLIER_HISTORY) === null) return;
    const records = earlierRecords().map((record) => withoutRecordSecrets({ ...record, events: record.events.filter(isEvent) }));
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
    if (roomFor.recordId !== record.id) roomFor = { recordId: record.id, dropsLeft: MAX_DROPPED_FOR_ROOM };
    let result = await save();
    while (result.isFull && roomFor.dropsLeft > 0) {
      const oldest = (await database.readAll(RECORDS)).find(({ id }) => id !== record.id);
      if (!oldest) break;
      await database.write((tables) => removeRecord(tables, oldest.id));
      roomFor.dropsLeft -= 1;
      result = await save();
    }
    await dropPastLimit();
    notice.tell();
    return result.isSaved;
  }

  async function list() {
    return (await database.readAll(RECORDS)).filter(isSessionRecord).reverse();
  }

  async function eventsOf(recordId) {
    const log = await database.read(LOGS, recordId);
    return Array.isArray(log?.events) ? log.events.filter(isEvent) : [];
  }

  async function read(recordId) {
    const record = await database.read(RECORDS, recordId);
    return isSessionRecord(record) ? { ...record, events: await eventsOf(recordId) } : null;
  }

  async function idsWithEventText(text) {
    const wanted = text.toLowerCase();
    const found = [];
    for (const { id } of await list()) {
      const events = await eventsOf(id);
      if (events.some(({ message }) => JSON.stringify(message).toLowerCase().includes(wanted))) found.push(id);
    }
    return found;
  }

  async function remove(recordId) {
    keepEarlier(earlierRecords().filter(({ id }) => id !== recordId));
    await database.write((tables) => removeRecord(tables, recordId));
    notice.tell();
  }

  async function clear() {
    keepEarlier([]);
    await database.write((tables) => [RECORDS, LOGS].forEach(tables.clear));
    notice.tell();
  }

  return {
    open: () => inOrder(() => {}),
    list: () => inOrder(list),
    read: (recordId) => inOrder(() => read(recordId)),
    idsWithEventText: async (text) => {
      await inOrder(() => {});
      return idsWithEventText(text);
    },
    add: (record) => inOrder(() => add(record)),
    remove: (recordId) => inOrder(() => remove(recordId)),
    clear: () => inOrder(clear),
    onChange: notice.onChange,
    close: async () => {
      if (lastWork) await inOrder(database.close);
    },
  };
}
