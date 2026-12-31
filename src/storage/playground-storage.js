import { createBrowserDatabase } from './browser-database.js';
import { LOGS, RECORDS, createHistoryStore } from './history-store.js';
import { createKeyStore } from './key-store.js';
import { createPreferences } from './preferences.js';
import { usableStorage } from './usable-storage.js';
import { USAGE, createUsageStore } from './usage-store.js';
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
  const indexedDB = databaseFactory(hostStorage);
  const openDatabase = (name, tableNames) => createBrowserDatabase({ indexedDB, name: `${prefix}-${name}`, version: DATABASE_VERSION, tableNames });
  return {
    preferences: createPreferences({ values: lastingValues }),
    keys: createKeyStore({ tabValues, lastingValues }),
    history: createHistoryStore({ database: openDatabase('sessions', [RECORDS, LOGS]), channelName: `${prefix}-sessions`, earlierValues: lastingValues }),
    usage: createUsageStore({ database: openDatabase('usage', [USAGE]), channelName: `${prefix}-usage` }),
  };
}
