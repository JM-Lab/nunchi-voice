const SECRET_FIELD_NAMES = new Set(['value', 'secret', 'client_secret', 'token', 'access_token', 'api_key', 'apiKey', 'key']);

export const HIDDEN_SECRET = '[REDACTED]';

export function withoutSecretText(value, secret) {
  if (!secret || HIDDEN_SECRET.includes(secret)) return value;
  if (typeof value === 'string') return value.split(secret).join(HIDDEN_SECRET);
  if (Array.isArray(value)) return value.map((inner) => withoutSecretText(inner, secret));
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([name, inner]) => [name, withoutSecretText(inner, secret)]));
}

export function redactSecrets(value) {
  if (Array.isArray(value)) return value.map(redactSecrets);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value).map(([name, inner]) => [name, SECRET_FIELD_NAMES.has(name) && typeof inner === 'string' ? HIDDEN_SECRET : redactSecrets(inner)]),
  );
}
