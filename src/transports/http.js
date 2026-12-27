import { withoutSecretText } from '../lib/secret.js';

export async function sendRequest({ fetchImpl, url, init, path, onRaw }) {
  try {
    return await fetchImpl(url, init);
  } catch (error) {
    onRaw('server', { type: 'http.failure', path, message: String(error?.message ?? error) });
    throw new Error('error.unreachable', { cause: error });
  }
}

export async function readBody(response) {
  const text = await response.text();
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

export function httpErrorMessage(status, body, secret) {
  const detail = body?.error?.message ?? (typeof body === 'string' && body.trim() ? body.trim() : null);
  return detail ? `HTTP ${status}: ${withoutSecretText(String(detail), secret)}` : `HTTP ${status}`;
}
