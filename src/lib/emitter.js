export function createEmitter() {
  const listeners = new Map();

  function on(eventName, listener) {
    if (!listeners.has(eventName)) listeners.set(eventName, new Set());
    listeners.get(eventName).add(listener);
    return () => listeners.get(eventName).delete(listener);
  }

  function emit(eventName, payload) {
    for (const listener of listeners.get(eventName) ?? []) listener(payload);
  }

  return { on, emit };
}
