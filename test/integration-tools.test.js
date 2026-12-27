import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mockContentFor } from '../src/i18n/mock-content.js';
import { createMemoryStorage, installFakeBrowser, settle, until } from './helpers/fake-browser.js';
import { GOOGLE_KEY, mountForTest } from './helpers/playground-harness.js';

const browser = installFakeBrowser();
const { mountPlayground } = await import('../src/nunchi-voice.js');
const { toolScene } = mockContentFor('en');

browser.route('/mock-voice/', () => ({ status: 200, body: 'fake m4a bytes' }));
browser.route('/v1beta/auth_tokens', () => ({ status: 200, body: { name: 'auth_tokens/tools-test-token-0123456789' } }));

const cardsOf = (page) => page.part('conversation').querySelectorAll('.tool-card');
const switchSamples = (page, checked) => page.field('tools-sample').dispatch('change', { target: { checked } });

function mountTools(context, options) {
  const page = mountForTest(browser, mountPlayground, options);
  context.after(() => page.playground.destroy());
  return page;
}

async function connectGemini(page) {
  page.pressSession();
  if (page.part('key-dialog').open) page.typeKey(GOOGLE_KEY);
  await settle(5);
  const socket = browser.sockets.at(-1);
  socket.accept();
  socket.deliver({ setupComplete: {} });
  await settle(5);
  return socket;
}

test('sample tools are off at first, and the choice reaches the host and the next mount', async (context) => {
  const setups = [];
  const page = mountTools(context, { onToolSetupChange: (toolSetup) => setups.push(toolSetup) });
  assert.equal(page.field('tools-sample').checked, false);
  switchSamples(page, true);
  assert.equal(page.field('tools-sample').checked, true);
  assert.equal(setups.at(-1).local.sample.enabled, true);
  assert.equal(JSON.stringify(page.playground.getSettings()).includes('sample'), false, 'the settings snapshot has no tools in it');
  const kept = page.playground.getToolSetup();
  page.playground.destroy();
  const again = mountTools(context, { toolSetup: kept });
  assert.equal(again.field('tools-sample').checked, true);
  again.part('language-toggle').dispatch('click');
  assert.equal(again.field('tools-sample').checked, true, 'a language change keeps it');
  again.playground.applyToolSetup({ local: { sample: { enabled: false } } });
  assert.equal(again.field('tools-sample').checked, false);
});

test('with tools turned off by the host there is no tools group and nothing is declared', async (context) => {
  const page = mountTools(context, { features: { tools: false }, toolSetup: { local: { sample: { enabled: true } } } });
  assert.equal(page.field('tools-sample'), null);
  assert.equal(page.playground.getToolSetup(), null);
  const socket = await connectGemini(page);
  assert.equal('tools' in socket.sent[0].setup, false);
  page.pressSession();
});

test('a call from the real connection runs in the browser, is answered, shown and recorded', async (context) => {
  const page = mountTools(context, { toolSetup: { local: { sample: { enabled: true } } } });
  const socket = await connectGemini(page);
  assert.deepEqual(
    socket.sent[0].setup.tools[0].functionDeclarations.map((tool) => tool.name),
    ['get_current_time', 'roll_dice', 'get_sample_weather'],
  );
  assert.equal(page.field('tools-sample').disabled, true, 'the list is fixed while a session runs');
  socket.deliver({
    toolCall: {
      functionCalls: [
        { id: 'f1', name: 'get_sample_weather', args: { city: 'Seoul' } },
        { id: 'f2', name: 'no_such_tool', args: {} },
      ],
    },
  });
  await settle(5);
  const answers = socket.sent.filter((message) => message.toolResponse).flatMap((message) => message.toolResponse.functionResponses);
  assert.deepEqual(answers.find((answer) => answer.id === 'f1').response, { result: { city: 'Seoul', sky: 'clear', temperatureC: 21, sample: true } });
  assert.match(answers.find((answer) => answer.id === 'f2').response.error, /no tool named/);
  assert.deepEqual(
    cardsOf(page).map((card) => card.dataset.state),
    ['done', 'failed'],
  );
  page.pressSession();
  await settle(5);
  const [record] = page.fromHost.ended;
  assert.deepEqual(
    record.turns.map((turn) => [turn.role, turn.name, turn.isError]),
    [
      ['tool', 'get_sample_weather', false],
      ['tool', 'no_such_tool', true],
    ],
  );
  assert.deepEqual(record.tools, ['get_current_time', 'roll_dice', 'get_sample_weather']);
});

test('the demo plays its tool scene only while the sample tools are on', async (context) => {
  const localStorage = createMemoryStorage();
  const page = mountTools(context, { localStorage, toolSetup: { local: { sample: { enabled: true } } } });
  await settle(5);
  page.chooseDemo();
  page.pressSession();
  await until(() => cardsOf(page).length > 0, { what: 'the demo to call a tool', timeoutMs: 8000 });
  await until(() => cardsOf(page)[0].dataset.state === 'done', { what: 'the sample tool to answer' });
  assert.equal(cardsOf(page)[0].querySelector('.tool-name').textContent, toolScene.tool);
  await until(() => page.bubbles('bot') > 0, { what: 'the demo to speak the result' });
  page.pressSession();
});

const DELETE_ORDER = { name: 'delete_order', annotations: { destructiveHint: true }, run: () => 'deleted' };

test('functions of the host page are offered beside the sample tools, run in the page and answer the model', async (context) => {
  const asked = [];
  const lookUp = {
    name: 'look_up',
    description: 'Looks up an order.',
    inputSchema: { type: 'object', properties: { id: { type: 'string' } } },
    run: (args) => asked.push(args) && { arrives: 'Friday' },
  };
  const page = mountTools(context, { tools: [lookUp, DELETE_ORDER, { name: 'no_run' }] });
  assert.equal(page.field('tools-page').checked, true);
  assert.equal(
    page.field('tools-page-mode-1').querySelectorAll('option')[0].textContent,
    'Default (Ask first)',
    'a tool that deletes asks unless the page says otherwise',
  );
  const socket = await connectGemini(page);
  assert.deepEqual(
    socket.sent[0].setup.tools[0].functionDeclarations.map(({ name }) => name),
    ['look_up', 'delete_order'],
  );
  socket.deliver({ toolCall: { functionCalls: [{ id: 'c1', name: 'look_up', args: { id: '42' } }] } });
  await settle(5);
  assert.deepEqual(asked, [{ id: '42' }]);
  assert.deepEqual(socket.sent.at(-1).toolResponse.functionResponses, [{ id: 'c1', name: 'look_up', response: { result: { arrives: 'Friday' } } }]);
  page.pressSession();
});

test('a host can keep the server window, the sample tools or the whole group out', (context) => {
  const closed = mountTools(context, { features: { mcpServers: false, sampleTools: false } });
  assert.deepEqual([closed.field('tools-sample'), closed.field('mcp-open')], [null, null], 'nothing is left to choose');
  const given = mountTools(context, {
    features: { mcpServers: false, sampleTools: false },
    mcpServers: [{ url: 'http://localhost:3001/mcp', name: 'Orders' }],
  });
  assert.notEqual(given.field('mcp-open'), null, 'the servers of the page can still be looked at');
  assert.equal(given.field('tools-server-0').checked, true);
});
