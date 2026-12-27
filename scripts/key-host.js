import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { ADAPTERS } from '../src/adapters/index.js';
import { requestGeminiToken } from '../src/transports/gemini-url.js';
import { createOpenAiHttpClient } from '../src/transports/openai-webrtc.js';

const KEY_VARIABLES = { google: ['GEMINI_API_KEY', 'GOOGLE_API_KEY'] };

const SERVER_CREDENTIALS = {
  'gemini-websocket': async (apiKey, fetchImpl) => ({ token: await requestGeminiToken({ apiKey, fetchImpl }) }),
  'openai-webrtc': async () => ({ exchange: true }),
};

export function keyVariablesFor(platformId) {
  return KEY_VARIABLES[platformId] ?? [`${platformId.toUpperCase()}_API_KEY`];
}

export function keyFrom(environment, platformId) {
  return (
    keyVariablesFor(platformId)
      .map((name) => environment[name]?.trim())
      .find(Boolean) ?? null
  );
}

export function withoutKeys(environment) {
  const keyNames = new Set(ADAPTERS.flatMap((adapter) => keyVariablesFor(adapter.platformId)));
  return Object.fromEntries(Object.entries(environment).filter(([name]) => !keyNames.has(name)));
}

function bodyOf(request) {
  return new Promise((resolve, reject) => {
    let body = '';
    request.on('data', (chunk) => {
      body += chunk;
    });
    request.on('end', () => resolve(body));
    request.on('error', reject);
  });
}

export function createKeyHost({ keys, pageOrigin, secrets, fetchImpl = fetch }) {
  const doorway = `/${randomUUID()}`;
  const failures = [];

  async function credentialFor(adapter) {
    const credential = await SERVER_CREDENTIALS[adapter.liveTransport](keys[adapter.platformId], fetchImpl);
    if (credential.token) secrets.add(credential.token);
    return credential;
  }

  async function exchange(adapter, { sessionRequest, offerSdp }) {
    const http = createOpenAiHttpClient(fetchImpl, { onRaw: () => {} });
    const credential = { apiKey: keys[adapter.platformId] };
    return { sdp: await adapter.webrtc.exchangeSdp({ http, credential, request: sessionRequest, offerSdp, sendLogged: () => {} }) };
  }

  async function answer(pathname, payload) {
    const adapter = ADAPTERS.find((candidate) => candidate.id === payload.adapterId);
    if (pathname === `${doorway}/credential`) return credentialFor(adapter);
    if (pathname === `${doorway}/exchange`) return exchange(adapter, payload);
    throw new Error(`the key host has nothing at ${pathname}`);
  }

  const server = createServer(async (request, response) => {
    response.setHeader('Access-Control-Allow-Origin', pageOrigin);
    try {
      const reply = await answer(new URL(request.url, 'http://localhost').pathname, JSON.parse(await bodyOf(request)));
      response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(reply));
    } catch (error) {
      failures.push(`key host: ${error.message}`);
      response.writeHead(502).end();
    }
  });

  return { server, doorway, takeFailures: () => failures.splice(0) };
}
