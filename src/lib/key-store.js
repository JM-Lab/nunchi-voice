import { APP_NAME } from './meta.js';

export function createKeyStore({ sessionStore, localStore, prefix = APP_NAME }) {
  const storageKey = (platformId) => `${prefix}.key.${platformId}`;

  function read(platformId) {
    return sessionStore.getItem(storageKey(platformId)) ?? '';
  }

  function clear(platformId) {
    sessionStore.removeItem(storageKey(platformId));
  }

  function write(platformId, value) {
    if (!value) {
      clear(platformId);
      return true;
    }
    try {
      sessionStore.setItem(storageKey(platformId), value);
    } catch {
      return false;
    }
    return true;
  }

  return { read, write, clear, forgetLasting: (platformId) => localStore.removeItem(storageKey(platformId)) };
}
