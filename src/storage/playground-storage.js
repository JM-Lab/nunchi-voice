import { createBrowserDatabase } from './browser-database.js';
import { CLIPS, COMPARISONS, createComparisonStore } from './comparison-store.js';
import { LOGS, RECORDS, createHistoryStore } from './history-store.js';
import { createKeptSetupLink } from './kept-setup-link.js';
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

export function openPlaygroundStorage({ prefix, hostStorage = {}, keepsComparisons = true }) {
  const lastingValues = createValueStore({ storage: usableStorage(() => hostStorage.localStorage ?? globalThis.localStorage), prefix });
  const tabValues = createValueStore({ storage: usableStorage(() => hostStorage.sessionStorage ?? globalThis.sessionStorage), prefix });
  const indexedDB = databaseFactory(hostStorage);
  const openDatabase = (name, tableNames, factory = indexedDB) =>
    createBrowserDatabase({ indexedDB: factory, name: `${prefix}-${name}`, version: DATABASE_VERSION, tableNames });
  return {
    preferences: createPreferences({ values: lastingValues }),
    keys: createKeyStore({ tabValues, lastingValues }),
    setupLink: createKeptSetupLink({ values: tabValues }),
    history: createHistoryStore({ database: openDatabase('sessions', [RECORDS, LOGS]), channelName: `${prefix}-sessions`, earlierValues: lastingValues }),
    usage: createUsageStore({ database: openDatabase('usage', [USAGE]), channelName: `${prefix}-usage` }),
    comparisons: createComparisonStore({ database: openDatabase('comparisons', [COMPARISONS, CLIPS], keepsComparisons ? indexedDB : null) }),
  };
}
