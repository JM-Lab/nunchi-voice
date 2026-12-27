import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ADAPTERS, PLATFORMS } from '../src/adapters/index.js';
import { MICROPHONE_FIELDS } from '../src/audio/microphone.js';
import { createCatalog } from '../src/lib/catalog.js';
import { createSetup } from '../src/lib/setup.js';

const ADAPTER_IDS = ADAPTERS.map((adapter) => adapter.id);

function newSetup({ catalogOverrides = {}, fieldOverrides = {}, storedMicrophone = {} } = {}) {
  const catalog = createCatalog({ overrides: catalogOverrides, builtInPlatforms: PLATFORMS, adapterIds: ADAPTER_IDS });
  return createSetup({ builtInAdapters: ADAPTERS, catalog, fieldOverrides, microphoneFields: MICROPHONE_FIELDS, storedMicrophone });
}

test('a new setup stands on the first platform, its first model and every default', () => {
  const setup = newSetup();
  assert.equal(setup.platform().id, 'google');
  assert.equal(setup.adapter().id, 'gemini-live');
  assert.equal(setup.settings().model, 'gemini-4-live');
  assert.deepEqual(setup.microphone(), { echoCancellation: true, noiseSuppression: true, autoGainControl: true });
  assert.deepEqual(setup.unusedCommonKeys(), []);
  assert.deepEqual(
    setup.adapters.map((adapter) => adapter.id),
    ADAPTER_IDS,
  );
  assert.equal(setup.findAdapter('no-such-engine'), setup.adapters[0]);
});

test('choosing a platform moves to its first model, and choosing a model moves to its engine', () => {
  const setup = newSetup();
  setup.selectPlatform('openai');
  assert.equal(setup.adapter().id, 'openai-realtime');
  assert.equal(setup.settings().model, 'gpt-realtime-2.1');
  setup.selectModel('gpt-live-1.1');
  assert.equal(setup.adapter().id, 'openai-live');
  assert.equal(setup.settings().model, 'gpt-live-1.1');
  setup.selectModel('gpt-realtime-2.1-mini');
  setup.selectModel('gpt-live-1');
  setup.selectModel('gpt-realtime-2.1-mini');
  assert.equal(setup.settings().model, 'gpt-realtime-2.1-mini');
  assert.equal(setup.snapshot().engines['openai-live'].model, 'gpt-live-1', 'each engine remembers its own model');
  setup.selectPlatform('nowhere');
  assert.equal(setup.platform().id, 'google', 'an unknown platform falls back to the first');
});

test('a shared setting follows the person across engines, and an engine setting stays with its engine', () => {
  const setup = newSetup();
  setup.change('instructions', 'Be brief.');
  setup.change('voice', 'Puck');
  setup.selectPlatform('openai');
  assert.equal(setup.settings().instructions, 'Be brief.');
  assert.equal(setup.settings().voice, 'marin');
  setup.change('silenceDurationMs', 900);
  setup.selectModel('gpt-live-1.2');
  assert.equal(setup.settings().instructions, 'Be brief.');
  assert.deepEqual(setup.unusedCommonKeys(), ['silenceDurationMs'], 'this engine has no silence setting');
  setup.selectPlatform('google');
  assert.equal(setup.settings().voice, 'Puck');
  assert.equal(setup.settings().silenceDurationMs, 900);
});

test('a change says whether it shows or hides other fields', () => {
  const setup = newSetup();
  setup.selectPlatform('openai');
  setup.selectModel('gpt-live-1.2');
  assert.deepEqual(setup.change('voice', 'cedar'), { fieldsChanged: false });
  assert.deepEqual(setup.change('standby', true), { fieldsChanged: true });
  assert.deepEqual(setup.change('standby', true), { fieldsChanged: false });
  assert.deepEqual(setup.change('instructions', 'Hi'), { fieldsChanged: false });
});

test('the snapshot is a copy that names the engine, the shared values and every engine value', () => {
  const setup = newSetup();
  setup.change('instructions', 'Hello');
  const snapshot = setup.snapshot();
  assert.equal(snapshot.platformId, 'google');
  assert.equal(snapshot.adapterId, 'gemini-live');
  assert.equal(snapshot.model, 'gemini-4-live');
  assert.deepEqual(snapshot.common, { instructions: 'Hello' });
  assert.equal(snapshot.settings.instructions, 'Hello');
  assert.deepEqual(Object.keys(snapshot.engines), ADAPTER_IDS);
  assert.equal('instructions' in snapshot.engines['gemini-live'], false, 'shared values are kept apart');
  snapshot.engines['gemini-live'].voice = 'Changed';
  snapshot.common.instructions = 'Changed';
  snapshot.microphone.echoCancellation = false;
  assert.equal(setup.settings().voice, 'Kore');
  assert.equal(setup.settings().instructions, 'Hello');
  assert.equal(setup.microphone().echoCancellation, true);
});

test('applying a snapshot that names no engine keeps the engine and the models in use', () => {
  const setup = newSetup();
  setup.selectPlatform('openai');
  setup.selectModel('gpt-live-1.1');
  setup.apply({ common: { instructions: 'Preset text' }, engines: { 'openai-live': { voice: 'cedar' } } });
  assert.equal(setup.adapter().id, 'openai-live');
  assert.equal(setup.settings().model, 'gpt-live-1.1');
  assert.equal(setup.settings().voice, 'cedar');
  assert.equal(setup.settings().instructions, 'Preset text');
  setup.apply({ platformId: 'google', model: 'gemini-3.8-live-extended-thinking' });
  assert.equal(setup.adapter().id, 'gemini-live');
  assert.equal(setup.settings().model, 'gemini-3.8-live-extended-thinking');
  assert.equal(setup.snapshot().engines['openai-live'].model, 'gpt-live-1.1', 'the other engine keeps its model');
});

test('the first snapshot starts from defaults, and values that break a rule are put right', () => {
  const setup = newSetup();
  setup.start({
    platformId: 'openai',
    model: 'gpt-realtime-2.1',
    settings: { outputSpeed: 99, voice: 'cedar' },
    microphone: { echoCancellation: false, somethingElse: 1 },
  });
  assert.equal(setup.settings().voice, 'cedar');
  assert.equal(setup.settings().outputSpeed, 1.5);
  assert.deepEqual(setup.microphone(), { echoCancellation: false, noiseSuppression: true, autoGainControl: true });
  setup.start(null);
  assert.equal(setup.platform().id, 'google', 'nothing given is the first platform again');
});

test('the microphone remembers what was stored and what a person changes', () => {
  const setup = newSetup({ storedMicrophone: { noiseSuppression: false, extra: true } });
  assert.deepEqual(setup.microphone(), { echoCancellation: true, noiseSuppression: false, autoGainControl: true });
  setup.changeMicrophone('autoGainControl', false);
  assert.equal(setup.microphone().autoGainControl, false);
});

test('a host narrows the models and locks fields, and the setup follows', () => {
  const setup = newSetup({
    catalogOverrides: { platforms: ['openai'], models: { openai: ['gpt-live-1.2', 'gpt-realtime-2.1'] } },
    fieldOverrides: { 'openai-live': { voice: { locked: true, default: 'cedar' } }, microphone: { echoCancellation: { locked: true, default: false } } },
  });
  assert.equal(setup.platform().id, 'openai');
  assert.equal(setup.adapter().id, 'openai-live');
  assert.equal(setup.settings().voice, 'cedar');
  setup.change('voice', 'marin');
  assert.equal(setup.settings().voice, 'cedar', 'a locked field keeps the host value');
  assert.equal(setup.microphone().echoCancellation, false);
  assert.equal(setup.micFields.find((field) => field.key === 'echoCancellation').locked, true);
  const unusual = newSetup({ fieldOverrides: 'not an object' });
  assert.equal(unusual.settings().voice, 'Kore');
});
