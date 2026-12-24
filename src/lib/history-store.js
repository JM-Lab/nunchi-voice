import { APP_NAME } from './meta.js';
import { isPlainObject } from './plain-object.js';

const MAX_HISTORY_CHARACTERS = 1_500_000;
export const MAX_HISTORY_RECORDS = 30;

function isEvent(event) {
  return isPlainObject(event)
    && (event.direction === 'client' || event.direction === 'server')
    && typeof event.at === 'number'
    && isPlainObject(event.message);
}

function isTurn(turn) {
  return isPlainObject(turn) && typeof turn.role === 'string' && typeof turn.text === 'string';
}

function isSessionRecord(record) {
  return isPlainObject(record)
    && typeof record.id === 'string'
    && !Number.isNaN(Date.parse(record.startedAt))
    && typeof record.durationMs === 'number'
    && Array.isArray(record.turns) && record.turns.every(isTurn)
    && Array.isArray(record.notes) && record.notes.every((note) => typeof note === 'string')
    && Array.isArray(record.events) && record.events.every(isEvent)
    && isPlainObject(record.summary);
}

export function createHistoryStore({ store, prefix = APP_NAME, maxRecords = MAX_HISTORY_RECORDS, maxCharacters = MAX_HISTORY_CHARACTERS }) {
  const storageKey = `${prefix}.history`;
  let records = readRecords();

  function readRecords() {
    try {
      const parsed = JSON.parse(store.getItem(storageKey) ?? '[]');
      return Array.isArray(parsed) ? parsed.filter(isSessionRecord) : [];
    } catch {
      return [];
    }
  }

  function tryWrite(serialized) {
    try {
      store.setItem(storageKey, serialized);
      return true;
    } catch {
      return false;
    }
  }

  function persist() {
    while (records.length) {
      const serialized = JSON.stringify(records);
      if (serialized.length <= maxCharacters && tryWrite(serialized)) return;
      records = records.slice(0, -1);
    }
    store.removeItem(storageKey);
  }

  function add(record) {
    const earlier = records.filter((kept) => kept.id !== record.id);
    records = [record, ...earlier].slice(0, maxRecords);
    persist();
    if (records.length > 0) return true;
    records = earlier;
    persist();
    return false;
  }

  function remove(recordId) {
    records = records.filter((kept) => kept.id !== recordId);
    persist();
  }

  function clear() {
    records = [];
    persist();
  }

  return { list: () => [...records], add, remove, clear };
}
