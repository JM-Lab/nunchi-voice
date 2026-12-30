import { APP_NAME } from './meta.js';
import { isPlainObject } from './plain-object.js';

const MAX_HISTORY_CHARACTERS = 1_500_000;
export const MAX_HISTORY_RECORDS = 30;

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

export function createHistoryStore({ store, prefix = APP_NAME, maxRecords = MAX_HISTORY_RECORDS, maxCharacters = MAX_HISTORY_CHARACTERS }) {
  const storageKey = `${prefix}.history`;

  function list() {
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

  function keepNewest(records) {
    for (let keptCount = records.length; keptCount > 0; keptCount -= 1) {
      const serialized = JSON.stringify(records.slice(0, keptCount));
      if (serialized.length <= maxCharacters && tryWrite(serialized)) return true;
    }
    store.removeItem(storageKey);
    return false;
  }

  function listWithout(recordId) {
    return list().filter((kept) => kept.id !== recordId);
  }

  function add(record) {
    const earlier = listWithout(record.id);
    if (keepNewest([record, ...earlier].slice(0, maxRecords))) return true;
    keepNewest(earlier);
    return false;
  }

  function rewrite(change) {
    const stored = list();
    const changed = stored.map((record) => change(record));
    if (JSON.stringify(changed) !== JSON.stringify(stored)) keepNewest(changed);
  }

  return {
    list,
    add,
    rewrite,
    remove: (recordId) => {
      keepNewest(listWithout(recordId));
    },
    clear: () => store.removeItem(storageKey),
  };
}
