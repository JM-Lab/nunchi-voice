export function createMemoryTables(tableNames) {
  const tables = new Map(tableNames.map((tableName) => [tableName, new Map()]));
  const byId = (first, second) => (first.id < second.id ? -1 : 1);

  return {
    read: async (tableName, id) => tables.get(tableName).get(id),
    readAll: async (tableName) => [...tables.get(tableName).values()].sort(byId),
    write: async (change) => {
      change({
        put: (tableName, row) => tables.get(tableName).set(row.id, structuredClone(row)),
        remove: (tableName, id) => tables.get(tableName).delete(id),
        clear: (tableName) => tables.get(tableName).clear(),
      });
    },
  };
}
