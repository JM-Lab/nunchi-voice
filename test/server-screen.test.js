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
