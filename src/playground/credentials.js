import { isPlainObject } from '../lib/plain-object.js';
import { acceptsTypedKey } from '../transports/credential.js';

export function createCredentials({ sources, keyInput, keyStore }) {
  const hostSources = isPlainObject(sources) ? sources : {};
  const fromHost = (platformId) => (Object.hasOwn(hostSources, platformId) ? (hostSources[platformId] ?? null) : null);
  const typedKey = (platformId) => (keyInput ? keyStore.read(platformId) : '');

  function keyState(platformId) {
    if (fromHost(platformId) !== null) return { kind: 'injected', canEdit: false };
    const storedKey = typedKey(platformId);
    if (storedKey) return { kind: 'stored', lastFour: storedKey.slice(-4), canEdit: true };
    return { kind: 'missing', canEdit: keyInput };
  }

  async function resolve({ platformId, adapter, settings, tools = [], signal }) {
    const injected = fromHost(platformId);
    if (injected === null) return { apiKey: typedKey(platformId) };
    if (typeof injected !== 'function') return injected;
    try {
      return await injected({ platformId, adapterId: adapter.id, model: settings.model, sessionRequest: adapter.openRequest(settings, { tools }), signal });
    } catch (error) {
      if (!signal.aborted) globalThis.reportError?.(error);
      throw new Error('error.hostCredentials', { cause: error });
    }
  }

  return {
    keyState,
    resolve,
    has: (platformId) => keyState(platformId).kind !== 'missing',
    needsServer: (platformId, adapter) => !acceptsTypedKey(adapter) && fromHost(platformId) === null,
  };
}
