const VISIBLE_SECRET_PREFIX = 6;
const VISIBLE_SECRET_SUFFIX = 4;
const SECRET_FIELD_NAMES = new Set(['value', 'secret', 'client_secret', 'token', 'access_token', 'api_key', 'apiKey', 'key']);

const HIDDEN_SECRET = '***';

export function withoutSecretText(value, secret) {
  if (!secret) return value;
  if (typeof value === 'string') return value.split(secret).join(HIDDEN_SECRET);
  if (Array.isArray(value)) return value.map((inner) => withoutSecretText(inner, secret));
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([name, inner]) => [name, withoutSecretText(inner, secret)]));
}

export function maskSecret(secret) {
  if (typeof secret !== 'string' || secret.length <= VISIBLE_SECRET_PREFIX + VISIBLE_SECRET_SUFFIX) return HIDDEN_SECRET;
  return `${secret.slice(0, VISIBLE_SECRET_PREFIX)}...${secret.slice(-VISIBLE_SECRET_SUFFIX)}`;
}

const STREAM_SECRET_FIELD_NAMES = new Set(['client_secret', 'secret', 'access_token', 'api_key', 'apiKey']);

function redactWith(value, fieldNames) {
  if (Array.isArray(value)) return value.map((inner) => redactWith(inner, fieldNames));
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([name, inner]) => [
    name,
    fieldNames.has(name) ? redactSecretField(inner) : redactWith(inner, fieldNames),
  ]));
}

function redactSecretField(value) {
  return typeof value === 'string' ? maskSecret(value) : redactWith(value, SECRET_FIELD_NAMES);
}

export function redactSecrets(value) {
  return redactWith(value, SECRET_FIELD_NAMES);
}

export function redactStreamSecrets(value) {
  return redactWith(value, STREAM_SECRET_FIELD_NAMES);
}
