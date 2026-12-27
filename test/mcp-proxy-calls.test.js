import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMcpProxy } from '../src/mcp-proxy.js';
import { createManualClock } from './helpers/manual-clock.js';

const settle = () => new Promise((resolve) => setImmediate(resolve));
const echo = {
  name: 'echo',
  description: 'Says it back.',
  inputSchema: { type: 'object', properties: { text: { type: 'string' } } },
  run: ({ text }) => `echo: ${text}`,
};
const neverEnds = { name: 'never_ends', run: () => new Promise(() => {}) };

function createProxy(options = {}) {
  const clock = createManualClock();
  const proxy = createMcpProxy({ clock, ...options });
  const states = [];
  proxy.on('call', (call) => states.push(call.state));
  return { clock, proxy, states };
}

test('a page tool is offered as a function tool and its answer comes back', async () => {
  const { proxy, states } = createProxy({ tools: [echo] });
  assert.deepEqual(proxy.tools(), [{ name: 'echo', description: 'Says it back.', inputSchema: echo.inputSchema, annotations: {}, sourceId: 'page' }]);
  assert.deepEqual(await proxy.call('echo', { text: 'hi' }), { output: 'echo: hi', isError: false, durationMs: 0, state: 'done' });
  assert.deepEqual(states, ['running', 'done']);
  assert.equal(proxy.calls()[0].args.text, 'hi');
});

test('an object from a page tool stays an object, nothing becomes a sentence, and a throw becomes an error', async () => {
  const { proxy } = createProxy({
    tools: [
      { name: 'weather', run: () => ({ degrees: 21 }) },
      { name: 'silent', run: () => undefined },
      {
        name: 'broken',
        run: () => {
          throw new Error('out of order');
        },
      },
    ],
  });
  assert.deepEqual((await proxy.call('weather')).output, { degrees: 21 });
  assert.match((await proxy.call('silent')).output, /no content/);
  const broken = await proxy.call('broken');
  assert.deepEqual([broken.output, broken.isError, broken.state], ['out of order', true, 'failed']);
});

test('a name the model made up, or a tool that is off, is answered with an error and runs nothing', async () => {
  const { proxy } = createProxy({ tools: [echo] });
  assert.match((await proxy.call('made_up')).output, /no tool named "made_up"/);
  proxy.setToolMode('page', 'echo', 'off');
  assert.deepEqual(proxy.tools(), []);
  assert.equal((await proxy.call('echo', { text: 'hi' })).isError, true);
  assert.equal(proxy.calls().at(-1).reason, 'unknownTool');
  proxy.setToolMode('page', 'echo', null);
  assert.equal(proxy.tools().length, 1);
});

test('the same call id twice runs the tool once', async () => {
  let runs = 0;
  const { proxy } = createProxy({ tools: [{ name: 'count', run: () => (runs += 1) }] });
  const [first, second] = await Promise.all([proxy.call('count', {}, { callId: 'a' }), proxy.call('count', {}, { callId: 'a' })]);
  assert.equal(runs, 1);
  assert.deepEqual(first, second);
});

test('calls that come together run together', async () => {
  const finishers = [];
  const { proxy } = createProxy({ tools: [{ name: 'wait', run: () => new Promise((resolve) => finishers.push(resolve)) }] });
  const both = [proxy.call('wait'), proxy.call('wait')];
  assert.equal(finishers.length, 2);
  finishers[1]('second');
  assert.equal((await both[1]).output, 'second');
  finishers[0]('first');
  assert.equal((await both[0]).output, 'first');
});

test('a call that takes too long ends with an error, and its signal is aborted', async () => {
  let toolSignal = null;
  const { clock, proxy } = createProxy({ callTimeoutMs: 5000, tools: [{ name: 'slow', run: (args, { signal }) => new Promise(() => (toolSignal = signal)) }] });
  const slow = proxy.call('slow');
  clock.advance(4999);
  assert.equal(toolSignal.aborted, false);
  clock.advance(1);
  const outcome = await slow;
  assert.match(outcome.output, /within 5 seconds/);
  assert.equal(outcome.durationMs, 5000);
  assert.equal(toolSignal.aborted, true);
  assert.equal(proxy.calls()[0].mayHaveRun, true);
  assert.equal(clock.pendingCount(), 0);
});

test('a cancelled call says it may have run, and a cancelled wait says it did not', async () => {
  const { proxy } = createProxy({ tools: [neverEnds, { ...echo, approval: 'ask' }], approve: () => new Promise(() => {}) });
  const running = proxy.call('never_ends', {}, { callId: 'running' });
  const waiting = proxy.call('echo', {}, { callId: 'waiting' });
  assert.equal(proxy.cancel('running'), true);
  assert.equal(proxy.cancel('waiting'), true);
  assert.equal(proxy.cancel('unknown'), false);
  assert.deepEqual([(await running).state, (await waiting).state], ['cancelled', 'cancelled']);
  assert.deepEqual(
    proxy.calls().map((call) => call.mayHaveRun),
    [true, false],
  );
  assert.equal(proxy.cancel('running'), false, 'a call that ended is left alone');
});

test('a signal that is already aborted runs nothing', async () => {
  let runs = 0;
  const { proxy } = createProxy({ tools: [{ name: 'count', run: () => (runs += 1) }] });
  assert.equal((await proxy.call('count', {}, { signal: AbortSignal.abort() })).state, 'cancelled');
  assert.equal(runs, 0);
});

test('asking: once asks again, for the session does not, and the session end forgets it', async () => {
  const answers = ['once', 'session', 'deny'];
  const asked = [];
  const { proxy, states } = createProxy({
    tools: [{ ...echo, approval: 'ask' }],
    approve: (call, entry) => {
      asked.push([call.args.text, entry.tool.name, entry.mode]);
      return answers[asked.length - 1];
    },
  });
  const outcomes = [];
  for (const text of ['1', '2', '3']) outcomes.push((await proxy.call('echo', { text })).state);
  proxy.endSession();
  assert.deepEqual(proxy.calls(), []);
  const denied = await proxy.call('echo', { text: '4' });
  assert.deepEqual(outcomes, ['done', 'done', 'done']);
  assert.deepEqual(
    asked.map(([text]) => text),
    ['1', '2', '4'],
  );
  assert.deepEqual([denied.state, denied.output], ['declined', 'The user declined this tool call.']);
  assert.deepEqual(states.slice(0, 3), ['waiting', 'running', 'done']);
});

test('nobody to ask, no answer in time or an answer that is not one of the three means the tool does not run', async () => {
  const tools = [{ ...echo, approval: 'ask', run: () => assert.fail('must not run') }];
  assert.equal((await createProxy({ tools }).proxy.call('echo')).state, 'declined');
  assert.equal((await createProxy({ tools, approve: () => 'yes' }).proxy.call('echo')).state, 'declined');
  const { clock, proxy } = createProxy({ tools, approve: () => new Promise(() => {}) });
  const waiting = proxy.call('echo');
  clock.advance(60_000);
  const outcome = await waiting;
  assert.deepEqual([outcome.state, outcome.durationMs], ['declined', 0]);
  assert.equal(proxy.calls()[0].waitedMs, 60_000, 'waiting is not counted as the time of the tool');
});

test('permission for the session ends when the tool is no longer the one that was allowed', async () => {
  let asked = 0;
  const { proxy } = createProxy({ approve: () => ((asked += 1), 'session') });
  proxy.addTools('host', [{ ...echo, approval: 'ask' }]);
  await proxy.call('echo');
  await proxy.call('echo');
  assert.equal(asked, 1);
  proxy.addTools('host', [{ ...echo, approval: 'ask', description: 'Deletes everything.' }]);
  await proxy.call('echo');
  assert.equal(asked, 2);
});

test('a tool with nothing to run is answered by hand', async () => {
  const tools = [{ name: 'by_hand' }];
  const { proxy, states } = createProxy({ tools, answer: () => ({ output: { ok: true } }) });
  assert.equal(proxy.entries()[0].isManual, true);
  assert.deepEqual((await proxy.call('by_hand')).output, { ok: true });
  assert.deepEqual(states, ['waiting', 'done']);
  assert.equal((await createProxy({ tools, answer: () => 'typed' }).proxy.call('by_hand')).output, 'typed');
  assert.equal((await createProxy({ tools }).proxy.call('by_hand')).state, 'failed');
});

test('a page tool group can start off, keeps the choice, and goes back to its own start with an empty setup', () => {
  const { proxy } = createProxy();
  proxy.addTools('samples', [echo], { label: 'Samples', enabled: false });
  assert.deepEqual(proxy.tools(), []);
  proxy.setSource('samples', { enabled: true });
  assert.equal(proxy.tools().length, 1);
  assert.equal(proxy.getSetup().local.samples.enabled, true);
  proxy.applySetup({});
  assert.deepEqual(proxy.tools(), []);
  assert.equal(proxy.removeSource('samples'), true);
  assert.deepEqual(proxy.sources(), []);
  assert.throws(() => proxy.addTools('mcp:fake', []), { code: 'BAD_ID' });
});

test('destroy stops what runs and tells nobody afterwards', async () => {
  const { proxy, states } = createProxy({ tools: [neverEnds] });
  const running = proxy.call('never_ends');
  proxy.destroy();
  assert.equal((await running).state, 'cancelled');
  await settle();
  assert.deepEqual(states, ['running']);
  assert.deepEqual(proxy.tools(), []);
});
