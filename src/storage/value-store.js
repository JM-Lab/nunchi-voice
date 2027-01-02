export function createValueStore({ storage, prefix }) {
  const keyFor = (name) => `${prefix}.${name}`;
  const read = (name) => storage.getItem(keyFor(name));

  function readJson(name) {
    try {
      return JSON.parse(read(name));
    } catch {
      return null;
    }
  }

  function write(name, value) {
    try {
      storage.setItem(keyFor(name), typeof value === 'string' ? value : JSON.stringify(value));
      return true;
    } catch {
      return false;
    }
  }

  return { read, readJson, write, remove: (name) => storage.removeItem(keyFor(name)) };
}
