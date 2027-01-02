import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createServerScreen } from '../src/playground/server-screen.js';

function screenWith(sources) {
  const proxy = { mountServers: async () => ({}), sources: () => sources };
  return createServerScreen({ proxy, element: {}, options: {}, speech: () => ({ lang: 'en', ui: {} }), theme: 'light' });
}

test('a sign-in that comes back finds its server, also one that is switched off for the voice', async () => {
  const pageTools = { kind: 'local', phase: 'ready', enabled: true };
  const signedIn = { kind: 'mcp', phase: 'connecting', enabled: false };
  assert.equal(await screenWith([pageTools, { kind: 'mcp', phase: 'idle', enabled: true }, signedIn]).finishSignIn(), signedIn);
  assert.equal(await screenWith([pageTools]).finishSignIn(), null);
  assert.equal(screenWith([signedIn]).isWaiting(), false);
});

test('a server connected by its address is switched on for the voice, and one that waits is told apart', async () => {
  const changes = [];
  const connected = [];
  let found = { id: 'mcp:here', enabled: false };
  const proxy = {
    mountServers: async () => ({ connect: async (url) => connected.push(url) }),
    findServer: () => found,
    setSource: (...change) => changes.push(change),
  };
  const screen = createServerScreen({ proxy, element: {}, options: {}, speech: () => ({ lang: 'en', ui: {} }), theme: 'light' });
  assert.equal(await screen.connect('https://mcp.example.com/mcp'), true);
  assert.deepEqual(connected, ['https://mcp.example.com/mcp']);
  assert.deepEqual(changes, [['mcp:here', { enabled: true }]]);
  found = null;
  assert.equal(await screen.connect('http://localhost:1/mcp'), false);
});
