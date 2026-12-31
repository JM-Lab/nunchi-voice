class FakeRequest {
  succeed(result) {
    this.result = result;
    queueMicrotask(() => this.onsuccess?.());
    return this;
  }

  fail(name) {
    this.error = Object.assign(new Error(name), { name });
    queueMicrotask(() => this.onerror?.());
    return this;
  }
}

class FakeConnection {
  constructor(database) {
    this.database = database;
    database.connections.add(this);
    this.objectStoreNames = { contains: (tableName) => database.tables.has(tableName) };
  }

  createObjectStore(tableName) {
    this.database.tables.set(tableName, new Map());
  }

  close() {
    this.database.connections.delete(this);
  }

  transaction() {
    if (!this.database.connections.has(this)) throw Object.assign(new Error('closed'), { name: 'InvalidStateError' });
    const { database } = this;
    const drafts = new Map([...database.tables].map(([tableName, rows]) => [tableName, new Map(rows)]));
    const transaction = {
      objectStore: (tableName) => {
        const rows = drafts.get(tableName);
        return {
          put: (row) => rows.set(row.id, structuredClone(row)),
          delete: (id) => rows.delete(id),
          clear: () => rows.clear(),
          get: (id) => new FakeRequest().succeed(structuredClone(rows.get(id))),
          getAll: () => new FakeRequest().succeed([...rows.keys()].sort().map((id) => structuredClone(rows.get(id)))),
        };
      },
      commit: () => {
        const isFull = JSON.stringify([...drafts].map(([, rows]) => [...rows.values()])).length > database.maxCharacters;
        if (database.refusesWrites || isFull) {
          transaction.error = Object.assign(new Error('refused'), { name: isFull ? 'QuotaExceededError' : 'UnknownError' });
          queueMicrotask(() => transaction.onabort?.());
          return;
        }
        database.tables = drafts;
        queueMicrotask(() => transaction.oncomplete?.());
      },
    };
    return transaction;
  }
}

export function createFakeIndexedDB() {
  const databases = new Map();

  function open(name, version) {
    if (!databases.has(name)) databases.set(name, { version: 0, tables: new Map(), connections: new Set(), refusesWrites: false, maxCharacters: Infinity });
    const database = databases.get(name);
    const wanted = version ?? (database.version || 1);
    const request = new FakeRequest();
    if (wanted < database.version) return request.fail('VersionError');
    queueMicrotask(() => {
      const needsUpgrade = wanted > database.version;
      if (needsUpgrade) for (const connection of [...database.connections]) connection.onversionchange?.();
      if (needsUpgrade && database.connections.size) return request.onblocked?.();
      request.result = new FakeConnection(database);
      database.version = wanted;
      if (needsUpgrade) request.onupgradeneeded?.();
      return request.succeed(request.result);
    });
    return request;
  }

  const rowsOf = (name, tableName) => [...(databases.get(name)?.tables.get(tableName)?.values() ?? [])];

  return {
    open,
    rowsOf,
    names: () => [...databases.keys()],
    connectionsTo: (name) => databases.get(name)?.connections.size ?? 0,
    refuseWrites: (name) => {
      databases.get(name).refusesWrites = true;
    },
    limitCharacters: (name, maxCharacters) => {
      databases.get(name).maxCharacters = maxCharacters;
    },
    dump: () => JSON.stringify([...databases].map(([name, { tables }]) => [name, [...tables].map(([tableName, rows]) => [tableName, [...rows.values()]])])),
  };
}

export function recordsIn(indexedDB, prefix = 'nunchi-voice') {
  const databaseName = `${prefix}-sessions`;
  const logs = new Map(indexedDB.rowsOf(databaseName, 'logs').map(({ id, events }) => [id, events]));
  return indexedDB
    .rowsOf(databaseName, 'records')
    .sort((first, second) => (first.id < second.id ? 1 : -1))
    .map((record) => ({ ...record, events: logs.get(record.id) }));
}
