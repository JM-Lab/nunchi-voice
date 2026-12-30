import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTranslator } from '../src/i18n/index.js';
import { createToolShelf } from '../src/playground/tool-shelf.js';
import { createFakeElement, createFakeInspector } from './helpers/fake-inspector.js';

const LOCAL_URL = 'http://localhost:3001/mcp';
const LOCAL_ID = `mcp:${LOCAL_URL}`;
const ECHO = { name: 'echo', inputSchema: { type: 'object', properties: {} }, annotations: { readOnlyHint: true } };

function newShelf({ servers = [{ key: 'local', name: 'Local', url: LOCAL_URL, tools: [ECHO] }], toolSetup, loadInspector, ...talk } = {}) {
  const inspector = createFakeInspector(servers);
  const element = createFakeElement();
  const calls = [];
  const loads = [];
  const shelf = createToolShelf({
    translate: createTranslator('en'),
    toolSetup,
    clientInfo: { name: 'test', version: '1' },
    screen: { element, options: { lang: 'ko', storagePrefix: 'test.mcp' }, theme: 'light' },
    loadInspector:
      loadInspector ??
      (async () => {
        loads.push(true);
        return inspector.loadInspector();
      }),
    ...talk,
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
  const { shelf } = newShelf({
    loadInspector: async () => {
      if (isOffline) throw new Error('offline');
      return loadInspector();
    },
  });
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
  assert.deepEqual(
    shelf.offered({ connectionMode: 'live' }).map((tool) => tool.name),
    ['local__echo'],
  );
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

test('a tool can be turned off or made to ask, and the short name of its server changes what the model sees', async () => {
  const { shelf, calls } = newShelf({ toolSetup: savedSetup });
  await shelf.servers.connectSaved();
  const [{ chosenMode, defaultMode }] = shelf.entries().filter((entry) => entry.sourceId === LOCAL_ID);
  assert.deepEqual([chosenMode, defaultMode], [null, 'auto']);
  shelf.changeSource(LOCAL_ID, { alias: 'my shop' });
  shelf.setToolMode(LOCAL_ID, 'echo', 'off');
  assert.deepEqual(shelf.offered({ connectionMode: 'live' }), []);
  shelf.setToolMode(LOCAL_ID, 'echo', 'ask');
  assert.deepEqual(
    shelf.offered({ connectionMode: 'live' }).map((tool) => tool.name),
    ['my_shop__echo'],
  );
  const answered = new Promise((resolve) => {
    shelf.handle({ type: 'tool.call', callId: 'c1', name: 'my_shop__echo', args: {} }, (callId, outcome) => resolve(outcome));
  });
  assert.equal(calls.at(-1).waitingFor, 'approval');
  shelf.decide('c1', 'deny');
  assert.equal((await answered).isError, true);
  assert.equal(calls.at(-1).state, 'declined');
  shelf.setToolMode(LOCAL_ID, 'echo', null);
  assert.equal(shelf.entries().find((entry) => entry.sourceId === LOCAL_ID).mode, 'auto');
  assert.deepEqual(
    shelf.getSetup().servers.map(({ alias, tools }) => ({ alias, tools })),
    [{ alias: 'my_shop', tools: {} }],
  );
});

const CANCEL = { name: 'cancel', inputSchema: { type: 'object', properties: {} }, annotations: {} };
const DELETE = { name: 'delete', inputSchema: { type: 'object', properties: {} }, annotations: { destructiveHint: true } };

async function newTalk({ isTalking = () => true, hasLiveModel, tools = [CANCEL, DELETE] } = {}) {
  const said = [];
  const talk = newShelf({
    servers: [{ key: 'local', name: 'Local', url: LOCAL_URL, tools }],
    toolSetup: savedSetup,
    isTalking,
    hasLiveModel,
    onSay: (text) => {
      said.push(text);
      talk.shelf.handle({ type: 'user.final', turnId: `typed-${said.length}`, text, typed: true }, () => {});
    },
  });
  await talk.shelf.servers.connectSaved();
  const answers = new Map();
  const call = async (callId, name) => {
    talk.shelf.handle({ type: 'tool.call', callId, name: `local__${name}`, args: { id: 7 } }, (answeredId, outcome) => answers.set(answeredId, outcome));
    await new Promise((resolve) => setTimeout(resolve));
  };
  const hear = (...events) => events.forEach((event) => talk.shelf.handle(event, () => {}));
  const shown = (callId) => talk.calls.filter((entry) => entry.callId === callId).at(-1);
  return { ...talk, said, answers, call, hear, shown };
}

const MODEL_ASKS = { type: 'bot.partial', turnId: 'b1', delta: 'Shall I cancel it?' };

test('while a person talks, the model is told to ask, and a spoken yes lets the same call run', async () => {
  const { inspector, answers, call, hear, shown } = await newTalk();
  await call('c1', 'cancel');
  assert.deepEqual([answers.get('c1').state, answers.get('c1').isError], ['asked', false]);
  assert.match(answers.get('c1').output, /Ask the user/);
  assert.deepEqual([shown('c1').isQuestionOpen, shown('c1').approvalBy], [true, 'voice']);
  hear(MODEL_ASKS, { type: 'user.final', turnId: 'u2', text: 'Yes.' });
  assert.equal(inspector.requests.length, 0);
  await call('c2', 'cancel');
  assert.deepEqual([answers.get('c2').state, shown('c2').allowedWords], ['done', 'Yes.']);
  assert.equal(shown('c1').isQuestionOpen, false);
  assert.equal(inspector.requests.length, 1);
});

test('a model that calls again without asking gets no further: a button has to allow it', async () => {
  const { inspector, answers, call, shown, shelf } = await newTalk();
  await call('c1', 'cancel');
  await call('c2', 'cancel');
  assert.deepEqual([shown('c2').waitingFor, shown('c1').isQuestionOpen, answers.has('c2')], ['approval', false, false]);
  shelf.decide('c2', 'once');
  await new Promise((resolve) => setTimeout(resolve));
  assert.deepEqual([answers.get('c2').state, inspector.requests.length], ['done', 1]);
});

test('the button of an open question answers for the person, in words the model hears', async () => {
  const { answers, call, said, shown, shelf } = await newTalk();
  await call('c1', 'cancel');
  shelf.decide('c1', 'session');
  assert.deepEqual([said, shown('c1').isQuestionOpen], [['Yes, go ahead.'], false]);
  await call('c2', 'cancel');
  await call('c3', 'cancel');
  assert.deepEqual([answers.get('c2').state, answers.get('c3').state], ['done', 'done']);
  const refused = await newTalk();
  await refused.call('c1', 'cancel');
  refused.shelf.decide('c1', 'deny');
  assert.deepEqual(refused.said, ['No, do not do that.']);
});

test('a destructive tool is told apart as not done yet, and a spoken yes does not run it', async () => {
  const { call, hear, shown, answers, said, shelf, inspector } = await newTalk();
  await call('c1', 'delete');
  assert.match(answers.get('c1').output, /has not run.*press the button/);
  assert.deepEqual([shown('c1').state, shown('c1').isQuestionOpen, shown('c1').approvalBy], ['asked', true, 'button']);
  hear(MODEL_ASKS, { type: 'user.final', turnId: 'u2', text: 'Yes.' });
  await call('c2', 'delete');
  assert.deepEqual([shown('c2').waitingFor, shown('c2').approvalBy, shown('c1').isQuestionOpen, inspector.requests.length], ['approval', 'button', false, 0]);
  shelf.decide('c2', 'deny');
  await call('c3', 'delete');
  shelf.decide('c3', 'once');
  assert.deepEqual(said, ['I pressed the allow button on the screen. Go ahead now.']);
  await call('c4', 'delete');
  assert.deepEqual([answers.get('c4').state, shown('c4').allowedWords, inspector.requests.length], ['done', null, 1]);
});

test('a button pressed for one tool is no answer to the question about another', async () => {
  for (const decision of ['deny', 'once']) {
    const { call, hear, shown, shelf, inspector } = await newTalk();
    await call('c1', 'cancel');
    await call('c2', 'delete');
    hear(MODEL_ASKS);
    shelf.decide('c2', decision);
    await call('c3', 'cancel');
    assert.deepEqual([shown('c3').waitingFor, inspector.requests.length], ['approval', 0], decision);
    shelf.endSession();
  }
});

test('a yes for a tool that its server changed since is no yes for the new one', async () => {
  const { call, hear, answers, shelf, inspector } = await newTalk();
  await call('c1', 'cancel');
  hear(MODEL_ASKS, { type: 'user.final', turnId: 'u2', text: 'Yes.' });
  inspector.change('local', { tools: [{ ...CANCEL, annotations: { destructiveHint: true } }, DELETE] });
  await call('c2', 'cancel');
  assert.deepEqual([answers.get('c2').state, inspector.requests.length], ['asked', 0]);
  assert.match(answers.get('c2').output, /press the button/);
  shelf.endSession();
});

test('a destructive tool does not hold up a person who types to a live model either', async () => {
  const typing = await newTalk({ isTalking: () => false, hasLiveModel: () => true });
  await typing.call('c1', 'delete');
  assert.deepEqual([typing.answers.get('c1').state, typing.shown('c1').isQuestionOpen], ['asked', true]);
  await typing.call('c2', 'cancel');
  assert.equal(typing.shown('c2').waitingFor, 'approval');
  typing.shelf.endSession();
});

test('while nobody talks, a tool that asks waits for the button', async () => {
  const typing = await newTalk({ isTalking: () => false });
  await typing.call('c1', 'cancel');
  assert.deepEqual([typing.shown('c1').waitingFor, typing.shown('c1').approvalBy], ['approval', null]);
  typing.shelf.endSession();
});
