import { isPlainObject } from './values.js';

const MASK = '•••';
const MIN_SECRET_LENGTH = 4;

function secretsIn(headers) {
  const values = Object.values(headers).map(String);
  const parts = values.flatMap((value) => [value, value.replace(/^\S+\s+/, '')]);
  return [...new Set(parts)].filter((part) => part.length >= MIN_SECRET_LENGTH).sort((first, second) => second.length - first.length);
}

function createMask(headers) {
  const secrets = secretsIn(headers);

  function mask(value) {
    if (typeof value === 'string') return secrets.reduce((text, secret) => text.replaceAll(secret, MASK), value);
    if (Array.isArray(value)) return value.map(mask);
    if (isPlainObject(value)) return Object.fromEntries(Object.entries(value).map(([key, item]) => [mask(key), mask(item)]));
    return value;
  }

  return mask;
}

export function createConnection({ Conn, url, name, headers = {}, clientInfo, onChange }) {
  const mask = createMask(headers);
  const connection = new Conn({ url, name, headers }, { ...(clientInfo ? { clientInfo } : {}), onListsChanged: readListsAgain });

  async function readListsAgain() {
    await connection.lists().catch(() => {});
    onChange();
  }

  function seen() {
    return {
      name,
      state: connection.state,
      needAuth: connection.needAuth,
      error: mask(connection.error),
      asking: 0,
      tools: connection.tools,
    };
  }

  async function request(method, params, { signal, timeout } = {}) {
    try {
      return mask(await connection.send(method, params, { signal, timeout }));
    } catch (error) {
      throw Object.assign(new Error(mask(String(error?.message ?? error))), { code: error?.code });
    }
  }

  async function connect() {
    const connecting = connection.connect().catch(() => {});
    onChange();
    await connecting;
    onChange();
  }

  return { seen, request, connect, close: () => connection.disconnect() };
}
