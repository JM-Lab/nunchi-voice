import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ADAPTERS, PLATFORMS, findAdapter } from '../src/adapters/index.js';
import { createMockTransportFor } from '../src/adapters/mock/index.js';
import { MODELS, MODEL_PRICES } from '../src/data/engines.js';
import { PLATFORM_DETAILS } from '../src/data/platforms.js';
import { SUPPORTED_LANGUAGES, createTranslator } from '../src/i18n/index.js';
import { mockContentFor } from '../src/i18n/mock-content.js';
import { COMMON_SETTING_KEYS } from '../src/lib/common-settings.js';
import { createPriceBook, priceUsage, readPrices } from '../src/lib/cost.js';
import { defaultSettings, sanitizeSettings } from '../src/lib/fields.js';
import { createMetrics } from '../src/lib/metrics.js';
import { createSampleTools } from '../src/lib/sample-tools.js';
import { createSession } from '../src/lib/session.js';
import { createLiveTransport, liveAudioDelivery } from '../src/transports/index.js';
import { createManualClock } from './helpers/manual-clock.js';

const CREDENTIAL_KINDS = ['token', 'exchangeSdp', 'apiKey'];
const FIELD_TYPES = ['select', 'combo', 'textarea', 'number', 'range', 'boolean', 'text'];
const SESSION_STATES = ['connecting', 'connected', 'ready', 'reconnecting', 'closing', 'failed', 'closed'];
const EVENT_TYPES = [
  'state',
  'vad.start',
  'vad.stop',
  'user.partial',
  'user.final',
  'bot.partial',
  'bot.final',
  'audio.out.start',
  'audio.out.end',
  'usage',
  'interrupted',
  'error',
  'disconnected',
  'work.start',
  'work.end',
  'standby.start',
  'standby.end',
  'notice',
  'tool.call',
  'tool.cancel',
  'tool.result',
];
const TEST_KEY = 'contract-test-key-0123456789';
const WHOLE_DIALOGUE_MS = 60_000;
const SAMPLE_TOOLS = createSampleTools();

function eachAdapter(check) {
  for (const adapter of ADAPTERS) check(adapter, defaultSettings(adapter.fields));
}

function playDemo(adapter, language, tools = []) {
  const clock = createManualClock();
  const content = mockContentFor(language);
  const settings = defaultSettings(adapter.fields);
  const session = createSession({
    adapter,
    settings,
    clock,
    tools,
    priceBook: createPriceBook(),
    transport: createMockTransportFor(adapter, content, clock),
  });
  const metrics = createMetrics();
  const played = { clock, content, session, metrics, events: [], raws: [], costs: [] };
  session.on('event', (event) => {
    played.events.push(event);
    metrics.record(event);
  });
  session.on('raw', (entry) => played.raws.push(entry));
  session.on('cost', (cost) => played.costs.push(cost));
  session.start();
  played.states = () => played.events.filter((event) => event.type === 'state').map((event) => event.state);
  played.textsOf = (type) => played.events.filter((event) => event.type === type).map((event) => event.text);
  return played;
}

test('every engine has an id of its own, a platform that exists and a name in every language', () => {
  assert.equal(new Set(ADAPTERS.map((adapter) => adapter.id)).size, ADAPTERS.length);
  const platformIds = PLATFORM_DETAILS.map((platform) => platform.id);
  eachAdapter((adapter) => {
    assert.match(adapter.id, /^[a-z][a-z0-9-]*$/, adapter.id);
    assert.ok(platformIds.includes(adapter.platformId), `${adapter.id} platform`);
    assert.equal(findAdapter(adapter.id), adapter);
    for (const language of SUPPORTED_LANGUAGES) assert.ok(createTranslator(language).has(adapter.labelKey), `${adapter.labelKey} in ${language}`);
  });
});

test('every platform lists the models of its engines, and no model belongs to two engines', () => {
  const listed = PLATFORMS.flatMap((platform) => platform.models);
  assert.equal(new Set(listed.map((model) => model.id)).size, listed.length, 'a model id picks one engine');
  for (const platform of PLATFORMS) assert.ok(platform.models.length > 0, `${platform.id} has an engine`);
  eachAdapter((adapter) => {
    const platform = PLATFORMS.find((candidate) => candidate.id === adapter.platformId);
    const modelField = adapter.fields.find((field) => field.key === 'model');
    assert.deepEqual(
      platform.models.filter((model) => model.adapterId === adapter.id).map((model) => model.id),
      modelField.options,
    );
  });
});

test('every engine declares how it connects and what it can do', () => {
  eachAdapter((adapter) => {
    assert.ok(adapter.credentialKinds.length > 0, adapter.id);
    assert.deepEqual(
      adapter.credentialKinds.filter((kind) => !CREDENTIAL_KINDS.includes(kind)),
      [],
      adapter.id,
    );
    assert.equal(typeof adapter.capabilities.textInput, 'boolean', adapter.id);
    assert.equal(typeof adapter.capabilities.liveSettings, 'boolean', adapter.id);
    assert.ok(['stream', 'pcm'].includes(liveAudioDelivery(adapter)), adapter.id);
    const transport = createLiveTransport(adapter, { getCredential: async () => ({ apiKey: TEST_KEY }) });
    for (const method of ['open', 'send', 'close', 'setMicrophoneMuted']) assert.equal(typeof transport[method], 'function', `${adapter.id}.${method}`);
  });
});

test('every field is one the settings panel can draw, with a label, an explanation and a group name in every language', () => {
  eachAdapter((adapter, defaults) => {
    const keys = adapter.fields.map((field) => field.key);
    assert.equal(new Set(keys).size, keys.length, `${adapter.id} field keys`);
    for (const field of adapter.fields) {
      const name = `${adapter.id}.${field.key}`;
      assert.ok(FIELD_TYPES.includes(field.type), `${name} type`);
      assert.equal(typeof field.liveUpdate, 'boolean', `${name} liveUpdate`);
      if (field.type === 'select') assert.ok(field.options.includes(field.default), `${name} default is an option`);
      if (field.type === 'select' || field.type === 'combo') assert.ok(field.options.length > 0, `${name} options`);
      if (field.showWhen) assert.ok(keys.includes(field.showWhen.key), `${name} depends on a field that exists`);
      if (field.liveUpdate) assert.equal(adapter.capabilities.liveSettings, true, `${name} can only change live on an engine that takes updates`);
      for (const language of SUPPORTED_LANGUAGES) {
        const translate = createTranslator(language);
        assert.ok(translate.has(`field.${field.key}`), `field.${field.key} in ${language}`);
        assert.ok(translate.has(`group.${field.group}`), `group.${field.group} in ${language}`);
        const helpKey = field.helpKey ?? `help.${field.key}`;
        assert.ok(field.hidden || translate.has(helpKey), `${helpKey} in ${language}`);
      }
    }
    assert.deepEqual(sanitizeSettings(adapter.fields, defaults), defaults, `${adapter.id} defaults pass their own rules`);
  });
});

test('every engine starts on the first of its models, and every model says its price or that none is published', () => {
  assert.equal(new Set(MODELS.map(({ id }) => id)).size, MODELS.length, 'one entry per model');
  for (const { id, price } of MODELS) {
    assert.ok(price === null || Object.values(price).every((rate) => Number.isFinite(rate) && rate >= 0), id);
    assert.deepEqual(MODEL_PRICES[id] ?? null, price, id);
  }
  eachAdapter((adapter, defaults) => {
    const modelField = adapter.fields.find((field) => field.key === 'model');
    const modelIds = MODELS.filter(({ engine }) => engine === adapter.id).map(({ id }) => id);
    assert.deepEqual(modelField.options, modelIds, adapter.id);
    assert.equal(modelField.default, modelIds[0], `${adapter.id} starts on its first model`);
    assert.equal(modelField.liveUpdate, false, `${adapter.id} model`);
    assert.equal(defaults.model, modelField.default);
  });
});

test('every amount an engine reports in its demo has a rate in the price of the model it is billed to', () => {
  eachAdapter((adapter, defaults) => {
    const played = playDemo(adapter, 'en', SAMPLE_TOOLS);
    answerFirstCall(played, { output: { sky: 'clear' } });
    played.clock.advance(WHOLE_DIALOGUE_MS);
    const reports = played.events.filter((event) => event.type === 'usage');
    const billedModels = adapter.billedModels?.(defaults, SAMPLE_TOOLS) ?? { voice: defaults.model };
    assert.equal(billedModels.voice, defaults.model, adapter.id);
    assert.deepEqual([...new Set(reports.map(({ part = 'voice' }) => part))].sort(), Object.keys(billedModels).sort(), `${adapter.id} parts`);
    const modelsOf = (part) =>
      part === 'voice' ? MODELS.filter(({ engine, price }) => engine === adapter.id && price).map(({ id }) => id) : [billedModels[part]];
    for (const { part = 'voice', usage } of reports)
      for (const model of modelsOf(part)) assert.deepEqual(priceUsage(usage, MODEL_PRICES[model]).missing, [], `${adapter.id} ${part} ${model}`);
    assert.ok(played.costs.at(-1) > 0, `${adapter.id} costs something`);
  });
});

test('settings shared by every engine mean the same thing wherever they appear', () => {
  for (const key of COMMON_SETTING_KEYS) {
    const fields = ADAPTERS.map((adapter) => adapter.fields.find((field) => field.key === key)).filter(Boolean);
    assert.ok(fields.length > 0, `${key} is used by an engine`);
    assert.equal(new Set(fields.map((field) => field.type)).size, 1, `${key} has one type`);
    assert.equal(new Set(fields.map((field) => field.group)).size, 1, `${key} sits in one group`);
  }
});

test('the opening request is plain data that never carries a key', () => {
  eachAdapter((adapter, defaults) => {
    const request = adapter.openRequest({ ...defaults, instructions: 'Be brief.' });
    const text = JSON.stringify(request);
    assert.deepEqual(JSON.parse(text), request, `${adapter.id} request survives json`);
    assert.ok(text.includes('Be brief.'), `${adapter.id} sends the system prompt`);
    assert.ok(text.includes(defaults.model), `${adapter.id} names the model`);
    assert.equal(/key|secret|token|authorization/i.test(Object.keys(request).join(' ')), false, `${adapter.id} request has no credential part`);
  });
});

test('messages built by an engine are lists of plain objects', () => {
  eachAdapter((adapter, defaults) => {
    const lists = [
      adapter.updateMessages(defaults),
      adapter.capabilities.textInput ? adapter.textMessages('hello', adapter.createState()) : [],
      adapter.interruptMessages({ itemId: 'item_1', playedMs: 120 }),
      adapter.farewellMessages?.() ?? [],
      adapter.replyMessages?.({}, adapter.createState()) ?? [],
      adapter.toolAnswerMessages({ callId: 'call_1', name: 'roll_dice', output: { total: 7 }, isError: false }, adapter.createState()),
    ];
    for (const list of lists) {
      assert.ok(Array.isArray(list), adapter.id);
      for (const message of list) assert.deepEqual(JSON.parse(JSON.stringify(message)), message, adapter.id);
    }
    if (adapter.capabilities.textInput)
      assert.ok(JSON.stringify(adapter.textMessages('hello', adapter.createState())).includes('hello'), `${adapter.id} sends the typed text`);
    if (!adapter.capabilities.liveSettings) assert.deepEqual(adapter.updateMessages(defaults), [], `${adapter.id} has nothing to send for a running session`);
  });
});

test('each session gets a state of its own, and a message the engine does not know changes nothing', () => {
  eachAdapter((adapter) => {
    const state = adapter.createState();
    assert.notEqual(adapter.createState(), state, adapter.id);
    assert.deepEqual(adapter.createState(), state, adapter.id);
    const before = JSON.stringify(state);
    for (const unknown of [{}, { type: 'something.nobody.sends' }, { unknownPart: { nested: true } }]) {
      assert.deepEqual(adapter.normalize(unknown, state, 100), [], adapter.id);
      assert.equal(adapter.audioChunk?.(unknown) ?? null, null, adapter.id);
    }
    assert.deepEqual(adapter.tick?.(state, 60_000) ?? [], [], `${adapter.id} has nothing to finish in an empty session`);
    assert.equal(JSON.stringify(state), before, adapter.id);
  });
});

function stopsWithoutStart(events) {
  const started = new Set(events.filter((event) => event.type === 'vad.start').map((event) => event.turnId));
  return events.filter((event) => event.type === 'vad.stop' && !started.has(event.turnId)).map((event) => event.turnId);
}

test('the demo of every engine plays the whole script in every language through the same session code', () => {
  for (const language of SUPPORTED_LANGUAGES) {
    eachAdapter((adapter) => {
      const name = `${adapter.id} ${language}`;
      const played = playDemo(adapter, language);
      played.clock.advance(WHOLE_DIALOGUE_MS);
      assert.deepEqual(
        played.events.map((event) => event.type).filter((type) => !EVENT_TYPES.includes(type)),
        [],
        `${name} event types`,
      );
      assert.deepEqual(
        played.states().filter((state) => !SESSION_STATES.includes(state)),
        [],
        `${name} states`,
      );
      assert.deepEqual(played.states().slice(0, 3), ['connecting', 'connected', 'ready'], name);
      assert.ok(
        played.events.every((event) => Number.isFinite(event.at) && event.at >= 0),
        `${name} every event has a time`,
      );
      assert.deepEqual(stopsWithoutStart(played.events), [], `${name} speech stops only where it started`);
      assert.deepEqual(
        played.textsOf('user.final'),
        played.content.dialogue.map((turn) => turn.user),
        `${name} caller lines`,
      );
      const answers = played.textsOf('bot.final');
      assert.equal(answers.length, played.content.dialogue.length, `${name} one answer per turn`);
      const whole = played.content.dialogue.filter((turn) => !turn.bargeIn).map((turn) => turn.bot);
      for (const line of whole) assert.ok(answers.includes(line), `${name} answer "${line}"`);
      assert.equal(played.events.filter((event) => event.type === 'error').length, 0, `${name} no errors`);
      const summary = played.metrics.summary();
      assert.ok(summary.connectMs > 0, `${name} connect time`);
      assert.equal(summary.interruptions, 1, `${name} one interruption`);
      assert.equal(summary.botTurns, played.content.dialogue.length, `${name} bot turns`);
      assert.ok(
        Object.values(summary.latencyByTurn).every((latency) => latency > 0),
        `${name} reply delays`,
      );
      assert.ok(
        played.events.some((event) => event.type === 'usage'),
        `${name} usage`,
      );
      assert.equal(JSON.stringify(played.raws).includes(TEST_KEY), false);
    });
  }
});

test('typed text in the demo gets an answer on every engine that takes text', () => {
  eachAdapter((adapter) => {
    const played = playDemo(adapter, 'en');
    played.clock.advance(WHOLE_DIALOGUE_MS);
    const sent = played.session.sendText('hello');
    assert.equal(sent, adapter.capabilities.textInput, adapter.id);
    if (!sent) return;
    played.clock.advance(20_000);
    assert.equal(played.textsOf('bot.final').at(-1), played.content.typedReply, adapter.id);
    assert.ok(
      played.events.some((event) => event.type === 'user.final' && event.typed && event.text === 'hello'),
      adapter.id,
    );
  });
});

function shownTexts(events) {
  const shown = new Map();
  for (const { type, turnId, delta } of events) if (type.endsWith('.partial')) shown.set(turnId, (shown.get(turnId) ?? '') + delta);
  return shown;
}

test('text typed over an answer in the demo cuts it, gets an answer of its own, and the talk goes on', () => {
  for (const language of SUPPORTED_LANGUAGES) {
    eachAdapter((adapter) => {
      if (!adapter.capabilities.textInput) return;
      const name = `${adapter.id} ${language}`;
      const played = playDemo(adapter, language);
      const { dialogue, typedReply } = played.content;
      const firstAnswer = () => played.events.find((event) => event.type === 'audio.out.start');
      while (!firstAnswer() && played.clock.now() < WHOLE_DIALOGUE_MS) played.clock.advance(100);
      played.clock.advance(1000);
      const cutTurnId = firstAnswer().turnId;
      played.session.sendText('hello');
      played.clock.advance(WHOLE_DIALOGUE_MS);
      const shown = shownTexts(played.events);
      const cutText = shown.get(cutTurnId);
      assert.ok(dialogue[0].bot.startsWith(cutText) && cutText.length < dialogue[0].bot.length, `${name} the answer stops where it was: "${cutText}"`);
      const interruptedIds = played.events.filter((event) => event.type === 'interrupted').map((event) => event.turnId);
      assert.equal(interruptedIds[0], cutTurnId, `${name} the answer is marked as cut`);
      assert.equal(interruptedIds.length, 2, `${name} only the scripted interruption follows`);
      const answers = [...shown].filter(([turnId]) => played.events.some((event) => event.type === 'audio.out.start' && event.turnId === turnId));
      const answerTexts = answers.map(([, text]) => text);
      assert.equal(answerTexts[1], typedReply, name);
      assert.deepEqual([answerTexts[3], answerTexts[4]], [dialogue[2].bot, dialogue[3].bot], `${name} later answers`);
      assert.deepEqual(
        played.textsOf('user.final').filter((text) => text !== 'hello'),
        dialogue.map((turn) => turn.user),
        `${name} caller lines`,
      );
    });
  }
});

test('text typed while the demo caller talks is answered after the line, and the tool scene still follows', () => {
  eachAdapter((adapter) => {
    if (!adapter.capabilities.textInput) return;
    const played = playDemo(adapter, 'en', SAMPLE_TOOLS);
    const { toolScene, typedReply, dialogue } = played.content;
    played.clock.advance(2500);
    played.session.sendText('hello');
    const callOf = () => played.events.find((event) => event.type === 'tool.call');
    while (!callOf() && played.clock.now() < WHOLE_DIALOGUE_MS) played.clock.advance(100);
    assert.deepEqual([...shownTexts(played.events).values()], [toolScene.user, typedReply], `${adapter.id} before the call`);
    assert.equal(played.session.answerTool(callOf()?.callId, { output: { sky: 'clear' } }), true, adapter.id);
    played.clock.advance(WHOLE_DIALOGUE_MS);
    const shown = [...shownTexts(played.events).values()];
    for (const line of [toolScene.bot, dialogue[0].bot, dialogue[3].bot]) assert.ok(shown.includes(line), `${adapter.id} "${line}"`);
  });
});

test('stopping the demo ends every engine in the closed state and leaves nothing scheduled', () => {
  eachAdapter((adapter) => {
    for (const stopAtMs of [100, 3000, WHOLE_DIALOGUE_MS]) {
      const name = `${adapter.id} at ${stopAtMs}`;
      const played = playDemo(adapter, 'en');
      played.clock.advance(stopAtMs);
      played.session.close();
      played.clock.advance(5000);
      assert.equal(played.states().at(-1), 'closed', name);
      assert.equal(played.states().filter((state) => state === 'closed').length, 1, name);
      assert.equal(played.clock.pendingCount(), 0, name);
      const countAtEnd = played.events.length;
      played.clock.advance(WHOLE_DIALOGUE_MS);
      assert.equal(played.events.length, countAtEnd, `${name} is quiet afterwards`);
      const open = new Set();
      for (const event of played.events) {
        if (event.type === 'audio.out.start') open.add(event.turnId);
        if (event.type === 'audio.out.end') open.delete(event.turnId);
      }
      if (adapter.farewellMessages && stopAtMs > 1000) assert.deepEqual([...open], [], `${name} closes the answer it was giving`);
    }
  });
});

test('every engine declares the tools it is given, and says nothing about tools when it has none', () => {
  eachAdapter((adapter, defaults) => {
    const support = adapter.toolSupport(defaults);
    assert.equal(support.calls, true, adapter.id);
    assert.ok(['voice', 'delegate'].includes(support.chooser), adapter.id);
    const request = adapter.openRequest(defaults, { tools: SAMPLE_TOOLS });
    const text = JSON.stringify(request);
    assert.deepEqual(JSON.parse(text), request, `${adapter.id} request survives json`);
    for (const tool of SAMPLE_TOOLS) {
      assert.ok(text.includes(JSON.stringify(tool.name)), `${adapter.id} ${tool.name}`);
      assert.ok(text.includes(JSON.stringify(tool.inputSchema)), `${adapter.id} ${tool.name} schema`);
    }
    assert.deepEqual(adapter.openRequest(defaults, { tools: [] }), adapter.openRequest(defaults), adapter.id);
    assert.equal(/"tools"|functionDeclarations/.test(JSON.stringify(adapter.openRequest(defaults))), false, adapter.id);
  });
});

function answerFirstCall(played, answer) {
  played.clock.advance(8000);
  const [call] = played.events.filter((event) => event.type === 'tool.call');
  return { call, answered: played.session.answerTool(call?.callId, answer) };
}

test('the demo of every engine calls the sample tool, waits for its answer and speaks it before the usual talk', () => {
  for (const language of SUPPORTED_LANGUAGES) {
    eachAdapter((adapter) => {
      const name = `${adapter.id} ${language}`;
      const played = playDemo(adapter, language, SAMPLE_TOOLS);
      const { toolScene, dialogue } = played.content;
      const { call, answered } = answerFirstCall(played, { output: { sky: 'clear', temperatureC: 21 } });
      assert.deepEqual([call.name, call.args, answered], [toolScene.tool, toolScene.args, true], name);
      assert.equal(played.textsOf('bot.final').includes(toolScene.bot), false, `${name} says nothing before the answer`);
      played.clock.advance(WHOLE_DIALOGUE_MS + 20_000);
      assert.deepEqual(
        played.events.map((event) => event.type).filter((type) => !EVENT_TYPES.includes(type)),
        [],
        `${name} event types`,
      );
      assert.deepEqual(played.textsOf('user.final'), [toolScene.user, ...dialogue.map((turn) => turn.user)], `${name} caller lines`);
      assert.equal(played.textsOf('bot.final')[0], toolScene.bot, `${name} first answer`);
      assert.equal(played.textsOf('bot.final').length, dialogue.length + 1, `${name} one answer per turn`);
      assert.equal(played.events.filter((event) => event.type === 'error').length, 0, `${name} no errors`);
      assert.equal(played.events.filter((event) => event.type === 'tool.call').length, 1, `${name} one call`);
      assert.equal(played.metrics.summary().interruptions, 1, `${name} one interruption`);
      const seconds = played.events.filter((event) => event.type === 'usage' && event.cumulative).map((event) => event.usage.seconds);
      assert.deepEqual(
        seconds,
        [...seconds].sort((first, second) => first - second),
        `${name} usage only grows`,
      );
    });
  }
});

test('a tool that failed is told to the model on every engine, and an unknown or late answer goes nowhere', () => {
  eachAdapter((adapter) => {
    const played = playDemo(adapter, 'en', SAMPLE_TOOLS);
    const { call, answered } = answerFirstCall(played, { output: 'The user declined this tool call.', isError: true });
    assert.equal(answered, true, adapter.id);
    assert.ok(JSON.stringify(played.raws.filter((entry) => entry.direction === 'client')).includes('The user declined this tool call.'), adapter.id);
    assert.equal(played.session.answerTool(call.callId, { output: 'again' }), false, `${adapter.id} one answer per call`);
    assert.equal(played.session.answerTool('call-nobody-made', { output: 'x' }), false, adapter.id);
    played.clock.advance(20_000);
    assert.equal(played.textsOf('bot.final')[0], played.content.toolScene.failedBot, adapter.id);
  });
});

test('a session that ends while a tool runs takes no answer for it', () => {
  eachAdapter((adapter) => {
    const played = playDemo(adapter, 'en', SAMPLE_TOOLS);
    played.clock.advance(8000);
    const [call] = played.events.filter((event) => event.type === 'tool.call');
    played.session.close({ immediate: true });
    const rawCount = played.raws.length;
    assert.equal(played.session.answerTool(call.callId, { output: 'late' }), false, adapter.id);
    assert.equal(played.raws.length, rawCount, adapter.id);
    assert.equal(played.clock.pendingCount(), 0, adapter.id);
  });
});

test('leaving at once ends every engine without waiting', () => {
  eachAdapter((adapter) => {
    const played = playDemo(adapter, 'en');
    played.clock.advance(3000);
    played.session.close({ immediate: true });
    assert.equal(played.states().at(-1), 'closed', adapter.id);
    assert.equal(played.clock.pendingCount(), 0, adapter.id);
  });
});

test('the demo of every engine ignores a message it has no answer for', () => {
  for (const adapter of ADAPTERS) {
    const script = adapter.createMockScript(mockContentFor('en'));
    assert.deepEqual(script.reply({ type: 'contract.unknown' }), [], adapter.id);
    assert.deepEqual(script.reply({}), [], adapter.id);
  }
});

test('an engine id nobody knows falls back to the first engine, so a stale saved choice still opens', () => {
  assert.equal(findAdapter('engine-from-an-older-version'), ADAPTERS[0]);
  assert.equal(findAdapter(undefined), ADAPTERS[0]);
});

test('every built-in price is one that a price file could hold', () => {
  assert.deepEqual(readPrices({ prices: MODEL_PRICES }).problems, []);
});
