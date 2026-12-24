import { APP_NAME } from './meta.js';

export function createKeyStore({ sessionStore, localStore, prefix = APP_NAME }) {
  const storageKey = (platformId) => `${prefix}.key.${platformId}`;

  function read(platformId) {
    return localStore.getItem(storageKey(platformId)) ?? sessionStore.getItem(storageKey(platformId)) ?? '';
  }

  function isRemembered(platformId) {
    return localStore.getItem(storageKey(platformId)) !== null;
  }

  function clear(platformId) {
    localStore.removeItem(storageKey(platformId));
    sessionStore.removeItem(storageKey(platformId));
  }

  function write(platformId, value, remember) {
    if (!value) {
      clear(platformId);
      return true;
    }
    const [chosenStore, otherStore] = remember ? [localStore, sessionStore] : [sessionStore, localStore];
    try {
      chosenStore.setItem(storageKey(platformId), value);
    } catch {
      return false;
    }
    otherStore.removeItem(storageKey(platformId));
    return true;
  }

  return { read, write, clear, isRemembered };
}
