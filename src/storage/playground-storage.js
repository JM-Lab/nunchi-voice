import { createBrowserDatabase } from './browser-database.js';
import { LOGS, RECORDS, createHistoryStore } from './history-store.js';
import { createKeyStore } from './key-store.js';
import { createPreferences } from './preferences.js';
import { usableStorage } from './usable-storage.js';
import { createValueStore } from './value-store.js';

const DATABASE_VERSION = 1;

function databaseFactory({ indexedDB, localStorage }) {
  if (indexedDB !== undefined) return indexedDB;
  if (localStorage) return null;
  try {
    return globalThis.indexedDB;
  } catch {
    return null;
  }
}

export function openPlaygroundStorage({ prefix, hostStorage = {} }) {
  const lastingValues = createValueStore({ storage: usableStorage(() => hostStorage.localStorage ?? globalThis.localStorage), prefix });
  const tabValues = createValueStore({ storage: usableStorage(() => hostStorage.sessionStorage ?? globalThis.sessionStorage), prefix });
  const database = createBrowserDatabase({
    indexedDB: databaseFactory(hostStorage),
    name: `${prefix}-sessions`,
    version: DATABASE_VERSION,
    tableNames: [RECORDS, LOGS],
  });
  return {
    preferences: createPreferences({ values: lastingValues }),
    keys: createKeyStore({ tabValues, lastingValues }),
    history: createHistoryStore({ database, earlierValues: lastingValues }),
  };
}
