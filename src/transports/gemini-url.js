import { maskSecret, redactSecrets, withoutSecretText } from '../lib/secret.js';
import { httpErrorMessage, readBody, sendRequest } from './http.js';

const GEMINI_API_ORIGIN = 'https://generativelanguage.googleapis.com';
const GEMINI_LIVE_SERVICE = 'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService';
const AUTH_TOKENS_PATH = '/v1beta/auth_tokens';
const TOKEN_USES = 1;
const TOKEN_EXPIRE_MS = 30 * 60 * 1000;
const NEW_SESSION_EXPIRE_MS = 60 * 1000;

export function geminiLiveUrl({ token }) {
  if (typeof token !== 'string' || !token) throw new Error('error.noCredential');
  return `${GEMINI_LIVE_SERVICE}.BidiGenerateContentConstrained?access_token=${encodeURIComponent(token)}`;
}

// No bidiGenerateContentSetup: a lock would replace the setup the screen sends.
function geminiTokenRequestBody(now = Date.now()) {
  return {
    uses: TOKEN_USES,
    expireTime: new Date(now + TOKEN_EXPIRE_MS).toISOString(),
    newSessionExpireTime: new Date(now + NEW_SESSION_EXPIRE_MS).toISOString(),
  };
}

export async function requestGeminiToken({ apiKey, fetchImpl = (...args) => globalThis.fetch(...args), onRaw = () => {}, now = Date.now() }) {
  const body = geminiTokenRequestBody(now);
  onRaw('client', { type: 'http.request', method: 'POST', path: AUTH_TOKENS_PATH, contentType: 'application/json', body });
  const init = { method: 'POST', headers: { 'x-goog-api-key': apiKey, 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
  const response = await sendRequest({ fetchImpl, url: `${GEMINI_API_ORIGIN}${AUTH_TOKENS_PATH}`, init, path: AUTH_TOKENS_PATH, onRaw });
  const responseBody = await readBody(response);
  const token = typeof responseBody?.name === 'string' && responseBody.name ? responseBody.name : null;
  const logged = token ? { ...responseBody, name: maskSecret(token) } : responseBody;
  onRaw('server', { type: 'http.response', path: AUTH_TOKENS_PATH, status: response.status, body: redactSecrets(withoutSecretText(logged, apiKey)) });
  if (!response.ok) throw new Error(httpErrorMessage(response.status, responseBody, apiKey));
  if (!token) throw new Error('error.noClientSecret');
  return token;
}
