import { isPlainObject } from '../lib/plain-object.js';
import { maskSecret } from '../lib/secret.js';

function filledText(value) {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

const CREDENTIAL_KINDS = ['token', 'exchangeSdp', 'apiKey'];

export function readCredential(candidate) {
  if (typeof candidate === 'string') return readCredential({ apiKey: candidate });
  const source = isPlainObject(candidate) ? candidate : {};
  const token = filledText(source.token);
  if (token) return { token };
  if (typeof source.exchangeSdp === 'function') return { exchangeSdp: source.exchangeSdp };
  const apiKey = filledText(source.apiKey);
  if (apiKey) return { apiKey };
  throw new Error('error.noCredential');
}

export function credentialKind(credential) {
  return CREDENTIAL_KINDS.find((kind) => credential[kind]) ?? null;
}

export function acceptsTypedKey(adapter) {
  return adapter.credentialKinds.includes('apiKey');
}

export function checkCredential(adapter, credential) {
  if (adapter.credentialKinds.includes(credentialKind(credential))) return credential;
  throw new Error('error.credentialKind');
}

export function maskCredential(credential) {
  return credential.token ? { token: maskSecret(credential.token) } : { apiKey: maskSecret(credential.apiKey) };
}
