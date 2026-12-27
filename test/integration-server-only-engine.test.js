import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findAdapter } from '../src/adapters/index.js';
import { installFakeBrowser, settle, until } from './helpers/fake-browser.js';
import { mountForTest } from './helpers/playground-harness.js';

const browser = installFakeBrowser();
const { mountPlayground } = await import('../src/nunchi-voice.js');
const SERVER_ONLY_MODEL = 'gpt-live-1.2';
const NEEDS_SERVER = 'OpenAI GPT-Live needs a server that keeps the key and sets up the connection. This page has none, so try Demo or another engine.';

findAdapter('openai-live').credentialKinds = ['exchangeSdp'];

function mountServerOnly(options = {}) {
  return mountForTest(browser, mountPlayground, { initial: { platformId: 'openai', model: SERVER_ONLY_MODEL }, ...options });
}

test('an engine that connects only through a server says so before anything starts, and never asks for a key', async () => {
  const page = mountServerOnly();
  assert.match(page.idleHint(), /^OpenAI GPT-Live connects through a server that keeps the key, and this page has none\./);
  assert.equal(page.sessionButton(), 'Start', 'the button does not turn into a request for a key');
  const requestsBefore = browser.requests.length;
  const microphonesBefore = browser.microphoneRequests.length;
  page.pressSession();
  await settle(5);
  assert.equal(page.part('key-dialog').open, false);
  assert.deepEqual(page.notes(), [NEEDS_SERVER]);
  assert.equal(page.isRunning(), false);
  assert.equal(browser.requests.length, requestsBefore);
  assert.equal(browser.microphoneRequests.length, microphonesBefore);
});

test('voice mode on such an engine closes again and leaves the same notice', () => {
  const page = mountServerOnly();
  page.part('conversation').querySelector('.voice-open').dispatch('click');
  assert.equal(page.part('voice-mode').open, false);
  assert.deepEqual(page.notes(), [NEEDS_SERVER]);
});

test('the demo still works on such an engine, straight from the notice', async () => {
  const page = mountServerOnly();
  page.part('conversation').querySelector('.empty-action').querySelector('button').dispatch('click');
  assert.equal(page.isRunning(), true);
  await until(() => page.sessionState() === 'ready', { what: 'the demo to connect' });
  page.pressSession();
  await until(() => !page.isRunning(), { what: 'the demo to end' });
});

test('another engine of the same platform still takes a typed key', () => {
  const page = mountServerOnly();
  page.choose('model', 'gpt-realtime-2.1');
  assert.equal(page.sessionButton(), 'Add key');
  page.pressSession();
  assert.equal(page.part('key-dialog').open, true);
});

test('with a server from the host the same engine connects, and a typed key is never an option', async () => {
  const offers = [];
  const page = mountServerOnly({
    credentials: {
      openai: {
        exchangeSdp: async (offerSdp) => {
          offers.push(offerSdp);
          return 'v=0 answer from the host';
        },
      },
    },
  });
  assert.equal(page.sessionButton(), 'Start');
  page.pressSession();
  await settle(5);
  assert.deepEqual(offers, ['v=0 fake offer']);
  const peer = browser.peers.at(-1);
  peer.channel.accept();
  peer.channel.deliver({ type: 'session.started', session: {} });
  assert.equal(page.sessionState(), 'ready');
  assert.equal(page.field('key-button'), null);
  page.pressSession();
  page.pressSession();
});
