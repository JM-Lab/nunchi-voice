const PROBE_KEY = 'nunchi-voice.probe';

function createMemoryStorage() {
  const values = new Map();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => {
      values.set(key, String(value));
    },
    removeItem: (key) => {
      values.delete(key);
    },
  };
}

export function usableStorage(readStore) {
  try {
    const store = readStore();
    store.getItem(PROBE_KEY);
    return store;
  } catch {
    return createMemoryStorage();
  }
}
