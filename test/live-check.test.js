import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createKeyHost, keyFrom, withoutKeys } from '../scripts/key-host.js';
import { readArguments, targetsFor } from '../scripts/live-check-plan.js';
import { defaultSettings } from '../src/lib/fields.js';
import { findAdapter } from '../src/adapters/index.js';

const SERVER_KEY = 'sk-live-check-server-key-0123456789';
const PAGE_ORIGIN = 'http://127.0.0.1:4173';
const OFFER_SDP = 'v=0 offer from the page';
const ANSWER_SDP = 'v=0 answer from the provider';
const CLIENT_SECRET = 'ek_live_check_client_secret';
const GEMINI_TOKEN = 'auth_tokens/live-check-token';

function providerRoutes(respond) {
  const requests = [];
  const fetchImpl = async (address, init) => {
    const { pathname } = new URL(address);
    requests.push({ pathname, headers: init.headers, body: init.body });
    const { status = 200, body } = respond(pathname);
    return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });
  };
  return { requests, fetchImpl };
}

async function startKeyHost(testContext, respond) {
  const provider = providerRoutes(respond);
  const secrets = new Set([SERVER_KEY]);
  const host = createKeyHost({ keys: { openai: SERVER_KEY, google: SERVER_KEY }, pageOrigin: PAGE_ORIGIN, secrets, fetchImpl: provider.fetchImpl });
  await new Promise((resolve) => host.server.listen(0, '127.0.0.1', resolve));
  testContext.after(() => host.server.close());
  const ask = (path, payload) => fetch(`http://127.0.0.1:${host.server.address().port}${path}`, { method: 'POST', body: JSON.stringify(payload) });
  return { host, secrets, ask, requests: provider.requests };
}

function sessionRequestOf(adapterId) {
  const adapter = findAdapter(adapterId);
  return adapter.openRequest(defaultSettings(adapter.fields));
}

test('the key host buys a gemini token with the key and hands the page the token alone', async (testContext) => {
  const { host, secrets, ask, requests } = await startKeyHost(testContext, () => ({ body: { name: GEMINI_TOKEN } }));
  const response = await ask(`${host.doorway}/credential`, { adapterId: 'gemini-live' });
  assert.equal(response.headers.get('access-control-allow-origin'), PAGE_ORIGIN);
  assert.deepEqual(await response.json(), { token: GEMINI_TOKEN });
  assert.equal(requests.length, 1);
  assert.equal(requests[0].pathname, '/v1beta/auth_tokens');
  assert.equal(requests[0].headers['x-goog-api-key'], SERVER_KEY);
  assert.ok(secrets.has(GEMINI_TOKEN), 'the token is scrubbed from the report from now on');
});

test('the key host makes the realtime call itself: a client secret holding the session, then the offer', async (testContext) => {
  const { host, ask, requests } = await startKeyHost(testContext, (pathname) =>
    pathname.endsWith('/client_secrets') ? { body: { value: CLIENT_SECRET } } : { status: 201, body: ANSWER_SDP },
  );
  assert.deepEqual(await (await ask(`${host.doorway}/credential`, { adapterId: 'openai-realtime' })).json(), { exchange: true });
  assert.equal(requests.length, 0, 'nothing is bought until the page has an offer');
  const sessionRequest = sessionRequestOf('openai-realtime');
  const reply = await (await ask(`${host.doorway}/exchange`, { adapterId: 'openai-realtime', sessionRequest, offerSdp: OFFER_SDP })).json();
  assert.deepEqual(reply, { sdp: ANSWER_SDP });
  assert.deepEqual(
    requests.map((request) => request.pathname),
    ['/v1/realtime/client_secrets', '/v1/realtime/calls'],
  );
  assert.equal(requests[0].headers.Authorization, `Bearer ${SERVER_KEY}`);
  assert.deepEqual(JSON.parse(requests[0].body), sessionRequest.body);
  assert.equal(requests[1].headers.Authorization, `Bearer ${CLIENT_SECRET}`);
  assert.equal(requests[1].headers['Content-Type'], 'application/sdp');
  assert.equal(requests[1].body, OFFER_SDP);
  assert.ok(!JSON.stringify(reply).includes(CLIENT_SECRET), 'the client secret never leaves the server');
});

test('the key host starts a gpt-live session itself, with the offer inside the session request', async (testContext) => {
  const { host, ask, requests } = await startKeyHost(testContext, () => ({
    status: 201,
    body: { id: 'live_1', transport: { type: 'webrtc', sdp: ANSWER_SDP } },
  }));
  const sessionRequest = sessionRequestOf('openai-live');
  const reply = await (await ask(`${host.doorway}/exchange`, { adapterId: 'openai-live', sessionRequest, offerSdp: OFFER_SDP })).json();
  assert.deepEqual(reply, { sdp: ANSWER_SDP });
  assert.equal(requests.length, 1);
  assert.equal(requests[0].pathname, '/v1/live/sessions');
  assert.equal(requests[0].headers.Authorization, `Bearer ${SERVER_KEY}`);
  assert.deepEqual(JSON.parse(requests[0].body), { ...sessionRequest.body, transport: { type: 'webrtc', sdp: OFFER_SDP } });
});

test('a refusal from the provider, or a request outside the doorway, is a plain failure remembered without the key', async (testContext) => {
  const { host, ask } = await startKeyHost(testContext, () => ({ status: 401, body: { error: { message: `Incorrect API key provided: ${SERVER_KEY}` } } }));
  const refused = await ask(`${host.doorway}/exchange`, { adapterId: 'openai-live', sessionRequest: sessionRequestOf('openai-live'), offerSdp: OFFER_SDP });
  assert.equal(refused.status, 502);
  assert.equal(await refused.text(), '');
  const outside = await ask('/credential', { adapterId: 'openai-live' });
  assert.equal(outside.status, 502);
  const failures = host.takeFailures();
  assert.equal(failures.length, 2);
  assert.match(failures[0], /^key host: HTTP 401: Incorrect API key provided: \[REDACTED\]$/);
  assert.match(failures[1], /nothing at \/credential/);
  assert.deepEqual(host.takeFailures(), [], 'failures are handed over once');
});

test('the check talks to the first model of every engine unless told which engines or models', () => {
  const named = (options) => targetsFor({ only: [], allModels: false, ...options }).map((target) => `${target.adapter.id} ${target.modelId}`);
  assert.deepEqual(named({}), ['openai-realtime gpt-realtime-2.1', 'openai-live gpt-live-1.2', 'gemini-live gemini-4-live']);
  assert.deepEqual(named({ only: ['openai-live'] }), ['openai-live gpt-live-1.2']);
  assert.deepEqual(named({ only: ['gpt-realtime-2.1-mini', 'gemini-live'] }), ['openai-realtime gpt-realtime-2.1-mini', 'gemini-live gemini-4-live']);
  assert.deepEqual(named({ only: ['openai-live'], allModels: true }), ['openai-live gpt-live-1.2', 'openai-live gpt-live-1.1', 'openai-live gpt-live-1']);
  assert.equal(named({ allModels: true }).length, 9);
});

test('keys come from the environment by platform, and flags from the command line', () => {
  assert.equal(keyFrom({ GEMINI_API_KEY: ' gemini-key \n' }, 'google'), 'gemini-key');
  assert.equal(keyFrom({ GOOGLE_API_KEY: 'google-key' }, 'google'), 'google-key');
  assert.equal(keyFrom({ OPENAI_API_KEY: 'openai-key' }, 'openai'), 'openai-key');
  assert.equal(keyFrom({ XAI_API_KEY: 'a-later-platform' }, 'xai'), 'a-later-platform', 'a new platform needs no entry here');
  assert.equal(keyFrom({ OPENAI_API_KEY: '  ' }, 'openai'), null);
  assert.deepEqual(readArguments([]), { rehearse: false, keyInBrowser: false, allModels: false, withTools: false, withServer: false, only: [] });
  assert.deepEqual(readArguments(['--rehearse', '--key-in-browser', '--all-models', '--tools', '--mcp', '--only=openai-live,gemini-3.8-live']), {
    rehearse: true,
    keyInBrowser: true,
    allModels: true,
    withTools: true,
    withServer: true,
    only: ['openai-live', 'gemini-3.8-live'],
  });
});

test('the build that runs before a live check is not handed the keys', () => {
  const environment = { PATH: '/usr/bin', GEMINI_API_KEY: 'gemini-key', GOOGLE_API_KEY: 'google-key', OPENAI_API_KEY: 'openai-key' };
  assert.deepEqual(withoutKeys(environment), { PATH: '/usr/bin' });
});
