import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTranslator } from '../src/i18n/index.js';
import { createToolShelf } from '../src/playground/tool-shelf.js';
import { createFakeElement, createFakeInspector } from './helpers/fake-inspector.js';

const LOCAL_URL = 'http://localhost:3001/mcp';
const LOCAL_ID = `mcp:${LOCAL_URL}`;
const ECHO = { name: 'echo', inputSchema: { type: 'object', properties: {} }, annotations: { readOnlyHint: true } };

function newShelf({ servers = [{ key: 'local', name: 'Local', url: LOCAL_URL, tools: [ECHO] }], toolSetup, loadInspector } = {}) {
  const inspector = createFakeInspector(servers);
  const element = createFakeElement();
  const calls = [];
  const loads = [];
  const shelf = createToolShelf({
    translate: createTranslator('en'),
    toolSetup,
    clientInfo: { name: 'test', version: '1' },
    screen: { element, options: { lang: 'ko', storagePrefix: 'test.mcp' }, theme: 'light' },
    loadInspector: loadInspector ?? (async () => {
      loads.push(true);
      return inspector.loadInspector();
    }),
    onChange: () => {},
    onCall: (call) => calls.push(call),
  });
  return { shelf, inspector, element, calls, loads };
}

const savedSetup = { servers: [{ url: LOCAL_URL, alias: 'local' }] };

test('the server screen is loaded the first time it is needed, once, with the theme chosen by then', async () => {
  const { shelf, inspector, element, loads } = newShelf();
  await shelf.servers.setTheme('dark');
  assert.deepEqual([loads.length, shelf.servers.isMounted()], [0, false]);
  await Promise.all([shelf.servers.open(), shelf.servers.open(LOCAL_ID)]);
  assert.equal(loads.length, 1);
  assert.equal(inspector.mounted.options.storagePrefix, 'test.mcp');
  assert.equal(element.attributes.get('data-mcpi-theme'), 'dark');
  await shelf.servers.setTheme('light');
  assert.equal(element.attributes.get('data-mcpi-theme'), 'light');
});

test('a server screen that did not load can be tried again', async () => {
  const { loadInspector } = createFakeInspector([]);
  let isOffline = true;
  const { shelf } = newShelf({ loadInspector: async () => {
    if (isOffline) throw new Error('offline');
    return loadInspector();
  } });
  await assert.rejects(shelf.servers.open(), /offline/);
  assert.equal(shelf.servers.isMounted(), false);
  isOffline = false;
  await shelf.servers.open();
  assert.equal(shelf.servers.isMounted(), true);
});

test('saved servers wait for a start, then connect, and the ones that did not are named', async () => {
  const { shelf } = newShelf({ toolSetup: savedSetup });
  assert.equal(shelf.servers.isWaiting(), true);
  assert.deepEqual(await shelf.servers.connectSaved(), []);
  assert.equal(shelf.servers.isWaiting(), false);
  assert.deepEqual(shelf.offered({ connectionMode: 'live' }).map((tool) => tool.name), ['local__echo']);
  assert.deepEqual(shelf.offered({ connectionMode: 'mock' }), [], 'the demo script knows the sample tools only');

  const stuck = newShelf({ toolSetup: savedSetup });
  stuck.inspector.failConnecting();
  assert.deepEqual(await stuck.shelf.servers.connectSaved(), ['Local']);
});

test('no server in use means nothing to wait for', () => {
  assert.equal(newShelf().shelf.servers.isWaiting(), false);
  assert.equal(newShelf({ toolSetup: { servers: [{ url: LOCAL_URL, enabled: false }] } }).shelf.servers.isWaiting(), false);
});

test('a call of the model opens in the server screen on its tool, with the values the model sent', async () => {
  const { shelf, inspector, calls } = newShelf({ toolSetup: savedSetup });
  await shelf.servers.connectSaved();
  await new Promise((resolve) => {
    shelf.handle({ type: 'tool.call', callId: 'c1', name: 'local__echo', args: { text: 'hi' } }, resolve);
  });
  assert.deepEqual([calls.at(-1).state, calls.at(-1).isServerTool, calls.at(-1).sourceLabel], ['done', true, 'Local']);
  await shelf.openCall('c1');
  assert.deepEqual(inspector.mounted.opened, [['local', { tab: 'tools', item: 'echo', values: { text: 'hi' } }]]);
});
