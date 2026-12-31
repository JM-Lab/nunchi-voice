import { isPlainObject } from '../lib/plain-object.js';

const FLAG_ON = 'on';
const FLAG_OFF = 'off';

export function createPreferences({ values }) {
  function read(name, allowedValues) {
    const value = values.read(name);
    return allowedValues.includes(value) ? value : null;
  }

  function readObject(name) {
    const stored = values.readJson(name);
    return isPlainObject(stored) ? stored : {};
  }

  return {
    read,
    readObject,
    readFlag: (name) => values.read(name) === FLAG_ON,
    write: values.write,
    writeFlag: (name, on) => values.write(name, on ? FLAG_ON : FLAG_OFF),
  };
}
