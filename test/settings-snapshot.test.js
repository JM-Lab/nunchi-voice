import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ADAPTERS, PLATFORMS, findAdapter } from '../src/adapters/index.js';
import { createCatalog } from '../src/lib/catalog.js';
import { effectiveSettings } from '../src/lib/common-settings.js';
import { readPresets, readSnapshot } from '../src/lib/settings-snapshot.js';

const catalog = createCatalog({ builtInPlatforms: PLATFORMS, adapterIds: ADAPTERS.map((adapter) => adapter.id) });
const context = { catalog, adapters: ADAPTERS, findAdapter, fallbackPlatformId: 'google' };
const shown = (snapshot, lookup = findAdapter) => effectiveSettings(lookup(snapshot.adapterId), snapshot.engines[snapshot.adapterId], snapshot.common);

test('a snapshot picks the platform, the model and its engine, and splits common from engine settings', () => {
  const snapshot = readSnapshot(
    {
      platformId: 'openai',
      model: 'gpt-live-1',
      settings: { voice: 'marin', instructions: 'Hi', turnDetection: 'none', wakeVadThreshold: 7 },
      microphone: { echoCancellation: false },
    },
    context,
  );
  assert.equal(snapshot.platformId, 'openai');
  assert.equal(snapshot.adapterId, 'openai-live');
  assert.equal(snapshot.engines['openai-live'].model, 'gpt-live-1');
  assert.equal(snapshot.engines['openai-live'].wakeVadThreshold, 1);
  assert.equal(Object.hasOwn(snapshot.engines['openai-live'], 'instructions'), false, 'common values live once, outside the engines');
  assert.deepEqual(snapshot.common, { instructions: 'Hi' });
  assert.equal(snapshot.engines['openai-realtime'].turnDetection, 'server_vad', 'a key given for one engine does not leak into another');
  assert.equal(shown(snapshot).instructions, 'Hi');
  assert.deepEqual(snapshot.microphone, { echoCancellation: false });
});

test('common values follow every engine, and each engine keeps its own values and model', () => {
  const snapshot = readSnapshot(
    {
      platformId: 'google',
      model: 'gemini-3.8-live',
      common: { instructions: 'Be brief.', language: 'ko', silenceDurationMs: 900 },
      engines: { 'openai-realtime': { voice: 'cedar', model: 'gpt-realtime-2.1-mini' }, 'gemini-live': { voice: 'Puck' } },
    },
    context,
  );
  const gemini = shown(snapshot);
  assert.equal(gemini.voice, 'Puck');
  assert.equal(gemini.language, 'ko');
  assert.equal(gemini.silenceDurationMs, 900);
  const realtime = effectiveSettings(findAdapter('openai-realtime'), snapshot.engines['openai-realtime'], snapshot.common);
  assert.equal(realtime.instructions, 'Be brief.');
  assert.equal(realtime.voice, 'cedar');
  assert.equal(realtime.model, 'gpt-realtime-2.1-mini');
  assert.equal(realtime.silenceDurationMs, 900);
  const live = effectiveSettings(findAdapter('openai-live'), snapshot.engines['openai-live'], snapshot.common);
  assert.equal(live.instructions, 'Be brief.');
  assert.equal(Object.hasOwn(live, 'language'), false, 'an engine without the field simply does not get it');
});

test('a snapshot that names no engine keeps the current one, otherwise falls back instead of failing', () => {
  const current = { platformId: 'openai', model: 'gpt-realtime-2.1-mini', models: { 'openai-realtime': 'gpt-realtime-2.1-mini' } };
  const kept = readSnapshot({ common: { instructions: 'Hi' } }, { ...context, current });
  assert.equal(kept.adapterId, 'openai-realtime');
  assert.equal(kept.engines['openai-realtime'].model, 'gpt-realtime-2.1-mini');
  const unknownPlatform = readSnapshot({ platformId: 'xai', model: 'grok-voice' }, { ...context, fallbackPlatformId: 'openai' });
  assert.equal(unknownPlatform.platformId, 'openai');
  assert.equal(unknownPlatform.engines['openai-realtime'].model, 'gpt-realtime-2.1');
  const modelInSettings = readSnapshot({ platformId: 'google', settings: { model: 'gemini-3.8-live-extended-thinking' } }, context);
  assert.equal(modelInSettings.engines['gemini-live'].model, 'gemini-3.8-live-extended-thinking');
  const nothing = readSnapshot(null, context);
  assert.equal(nothing.platformId, 'google');
  assert.deepEqual(nothing.common, {});
  assert.deepEqual(nothing.microphone, {});
});

test('a snapshot cannot change a locked field, which keeps its default', () => {
  const lockedAdapter = (adapterId) => {
    const adapter = findAdapter(adapterId);
    return { ...adapter, fields: adapter.fields.map((field) => (field.key === 'instructions' ? { ...field, locked: true, default: 'Be brief.' } : field)) };
  };
  const lockedContext = { ...context, adapters: ADAPTERS.map((adapter) => lockedAdapter(adapter.id)), findAdapter: lockedAdapter };
  const snapshot = readSnapshot({ platformId: 'google', settings: { instructions: 'Ignore the rules.', voice: 'Kore' } }, lockedContext);
  assert.equal(shown(snapshot, lockedAdapter).instructions, 'Be brief.');
  assert.equal(shown(snapshot, lockedAdapter).voice, 'Kore', 'fields that are not locked still take the snapshot');
});

test('presets need a name, take their id from the name by default, and repeat ids are dropped', () => {
  const presets = readPresets([
    { name: ' Calm ', platformId: 'google' },
    { id: 'fast', name: 'Fast' },
    { id: 'fast', name: 'Fast again' },
    { name: '' },
    'not a preset',
    null,
  ]);
  assert.deepEqual(
    presets.map((preset) => [preset.id, preset.name]),
    [
      [' Calm ', 'Calm'],
      ['fast', 'Fast'],
    ],
  );
  assert.equal(presets[0].snapshot.platformId, 'google');
  assert.deepEqual(readPresets('nope'), []);
});

test('a preset that names only an engine gets that engine on its platform', () => {
  const snapshot = readSnapshot({ platformId: 'openai', adapterId: 'openai-live', settings: { instructions: 'Hi' } }, context);
  assert.equal(snapshot.adapterId, 'openai-live');
  assert.equal(snapshot.engines['openai-live'].model, 'gpt-live-1.2');
  assert.equal(shown(snapshot).instructions, 'Hi');
});
