const FLAG_ON = 'on';
const FLAG_OFF = 'off';

export function createPreferences({ store, prefix }) {
  const keyFor = (name) => `${prefix}.${name}`;

  function read(name, allowedValues) {
    const value = store.getItem(keyFor(name));
    return allowedValues.includes(value) ? value : null;
  }

  function readFlag(name) {
    return store.getItem(keyFor(name)) === FLAG_ON;
  }

  function readObject(name) {
    try {
      const parsed = JSON.parse(store.getItem(keyFor(name)) ?? '{}');
      return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch {
      return {};
    }
  }

  function write(name, value) {
    try {
      store.setItem(keyFor(name), typeof value === 'string' ? value : JSON.stringify(value));
    } catch {
      return false;
    }
    return true;
  }

  return { read, readFlag, readObject, write, writeFlag: (name, on) => write(name, on ? FLAG_ON : FLAG_OFF) };
}
