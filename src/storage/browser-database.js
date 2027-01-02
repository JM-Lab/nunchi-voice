import { createMemoryTables } from './memory-tables.js';

function openDatabase({ indexedDB, name, version, tableNames }) {
  return new Promise((resolve, reject) => {
    const request = version ? indexedDB.open(name, version) : indexedDB.open(name);
    let isGivenUp = false;
    request.onupgradeneeded = () => {
      const missing = tableNames.filter((tableName) => !request.result.objectStoreNames.contains(tableName));
      for (const tableName of missing) request.result.createObjectStore(tableName, { keyPath: 'id' });
    };
    request.onsuccess = () => {
      if (isGivenUp) request.result.close();
      resolve(request.result);
    };
    request.onerror = () => reject(request.error);
    request.onblocked = () => {
      isGivenUp = true;
      reject(new Error('Another tab holds an earlier version of the database.'));
    };
  });
}

async function openNewest(target) {
  try {
    return await openDatabase(target);
  } catch (error) {
    if (error?.name !== 'VersionError') throw error;
    return openDatabase({ ...target, version: null });
  }
}

// Chrome keeps the unfinished opening of a page you just left ahead of yours, until you ask for a lock that page holds.
async function openInTurn(target) {
  let opening = null;
  const open = () => (opening ??= openNewest(target));
  try {
    return await globalThis.navigator.locks.request(`${target.name}-opening`, open);
  } catch {
    return open();
  }
}

function resultOf(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function databaseTables(database, tableNames) {
  const tableToRead = (tableName) => database.transaction(tableName).objectStore(tableName);
  return {
    read: async (tableName, id) => resultOf(tableToRead(tableName).get(id)),
    readAll: async (tableName) => resultOf(tableToRead(tableName).getAll()),
    write: (change) =>
      new Promise((resolve, reject) => {
        const transaction = database.transaction(tableNames, 'readwrite');
        transaction.oncomplete = () => resolve();
        transaction.onabort = () => reject(transaction.error);
        change({
          put: (tableName, row) => transaction.objectStore(tableName).put(row),
          remove: (tableName, id) => transaction.objectStore(tableName).delete(id),
          clear: (tableName) => transaction.objectStore(tableName).clear(),
        });
        transaction.commit?.();
      }),
  };
}

export function createBrowserDatabase({ indexedDB, name, version, tableNames }) {
  const memory = createMemoryTables(tableNames);
  let usesMemory = !indexedDB;
  let opening = null;

  async function connect() {
    const database = await openInTurn({ indexedDB, name, version, tableNames });
    const letGo = () => {
      database.close();
      opening = null;
    };
    database.onversionchange = letGo;
    database.onclose = letGo;
    return database;
  }

  async function currentTables() {
    if (usesMemory) return memory;
    try {
      opening ??= connect();
      return databaseTables(await opening, tableNames);
    } catch {
      usesMemory = true;
      return memory;
    }
  }

  async function read(tableName, id) {
    try {
      return (await (await currentTables()).read(tableName, id)) ?? null;
    } catch {
      return null;
    }
  }

  async function readAll(tableName) {
    try {
      return await (await currentTables()).readAll(tableName);
    } catch {
      return [];
    }
  }

  async function write(change) {
    try {
      await (await currentTables()).write(change);
      return { isSaved: true, isFull: false };
    } catch (error) {
      return { isSaved: false, isFull: error?.name === 'QuotaExceededError' };
    }
  }

  async function open() {
    await currentTables();
  }

  async function isPersistent() {
    await open();
    return !usesMemory;
  }

  async function close() {
    const closing = opening;
    opening = null;
    (await closing?.catch(() => null))?.close();
  }

  return { open, read, readAll, write, isPersistent, close };
}
