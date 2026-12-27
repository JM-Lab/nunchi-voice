import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openaiRealtimeAdapter } from '../src/adapters/openai-realtime.js';
import {
  coerceFieldValue,
  defaultSettings,
  keysNeedingRestart,
  resolveFields,
  sanitizeSettings,
  visibleFields,
  withLockedDefaults,
} from '../src/lib/fields.js';

const FIELDS = openaiRealtimeAdapter.fields;
const fieldNamed = (key) => FIELDS.find((field) => field.key === key);

test('default settings come from each field default', () => {
  const settings = defaultSettings(FIELDS);
  assert.equal(settings.model, 'gpt-realtime-2.1');
  assert.equal(settings.turnDetection, 'server_vad');
  assert.equal(settings.idleTimeoutMs, null);
});

test('fields that depend on the turn detection type show only for that type', () => {
  const keysFor = (turnDetection) => visibleFields(FIELDS, { ...defaultSettings(FIELDS), turnDetection }).map((field) => field.key);
  assert.ok(keysFor('server_vad').includes('silenceDurationMs'));
  assert.ok(!keysFor('server_vad').includes('eagerness'));
  assert.ok(keysFor('semantic_vad').includes('eagerness'));
  assert.ok(!keysFor('none').includes('createResponse'));
});

test('numbers are clamped to their range and optional numbers can be emptied', () => {
  assert.equal(coerceFieldValue(fieldNamed('silenceDurationMs'), '50'), 100);
  assert.equal(coerceFieldValue(fieldNamed('silenceDurationMs'), '99999'), 3000);
  assert.equal(coerceFieldValue(fieldNamed('silenceDurationMs'), 'abc'), 500);
  assert.equal(coerceFieldValue(fieldNamed('idleTimeoutMs'), ''), null);
  assert.equal(coerceFieldValue(fieldNamed('vadThreshold'), '0.7'), 0.7);
  assert.equal(coerceFieldValue(fieldNamed('createResponse'), 0), false);
});

test('only fields that cannot change live ask for a new session', () => {
  const before = defaultSettings(FIELDS);
  assert.deepEqual(keysNeedingRestart(FIELDS, before, { ...before, silenceDurationMs: 900 }), []);
  assert.deepEqual(keysNeedingRestart(FIELDS, before, { ...before, voice: 'cedar', silenceDurationMs: 900 }), ['voice']);
});

test('a host override changes options, defaults, ranges and flags but never the field type', () => {
  const fields = resolveFields(FIELDS, {
    modelIds: ['gpt-realtime-3'],
    overrides: {
      voice: { options: ['cedar', 'marin'], default: 'cedar' },
      turnDetection: { options: ['semantic_vad', 'none'] },
      silenceDurationMs: { min: 200, max: 800, default: 5000 },
      instructions: { default: 'Be brief.', locked: true },
      noiseReduction: { hidden: true, type: 'text', options: 'far_field' },
      model: { options: ['ignored'] },
    },
  });
  const named = (key) => fields.find((field) => field.key === key);
  assert.deepEqual(named('model').options, ['gpt-realtime-3'], 'models come from the catalog, not from field overrides');
  assert.equal(named('model').default, 'gpt-realtime-3');
  assert.deepEqual(named('voice').options, ['cedar', 'marin']);
  assert.equal(named('voice').default, 'cedar');
  assert.equal(named('turnDetection').default, 'semantic_vad', 'a default outside the new options moves to the first option');
  assert.equal(named('silenceDurationMs').default, 800, 'a default outside the new range is clamped');
  assert.equal(named('instructions').locked, true);
  assert.equal(named('noiseReduction').hidden, true);
  assert.equal(named('noiseReduction').type, 'select');
  assert.deepEqual(named('noiseReduction').options, ['off', 'near_field', 'far_field']);
  assert.equal(FIELDS.find((field) => field.key === 'voice').options.length > 2, true, 'the built-in table is not changed');
});

test('injected values keep known keys only, are coerced, and fall back to defaults', () => {
  const settings = sanitizeSettings(FIELDS, {
    voice: 'cedar',
    turnDetection: 'made_up',
    silenceDurationMs: '99999',
    createResponse: 0,
    instructions: 42,
    apiKey: 'sk-should-not-survive',
  });
  assert.equal(settings.voice, 'cedar');
  assert.equal(settings.turnDetection, 'server_vad');
  assert.equal(settings.silenceDurationMs, 3000);
  assert.equal(settings.createResponse, false);
  assert.equal(settings.instructions, '42');
  assert.equal(settings.eagerness, 'auto');
  assert.equal(Object.hasOwn(settings, 'apiKey'), false);
  assert.deepEqual(sanitizeSettings(FIELDS, null), defaultSettings(FIELDS));
});

test('a host list closes a free text field, and nonsense ranges, steps and defaults are ignored', () => {
  const fields = resolveFields(FIELDS, {
    overrides: {
      voice: { options: ['cedar', 'marin'], default: 'nope' },
      silenceDurationMs: { min: 900, max: 200, step: 0 },
      createResponse: { default: 'false' },
      instructions: { default: 42 },
    },
  });
  const named = (key) => fields.find((field) => field.key === key);
  assert.equal(named('voice').type, 'select');
  assert.equal(named('voice').default, 'marin', 'an unknown default keeps the built-in one while it is still in the list');
  assert.deepEqual([named('silenceDurationMs').min, named('silenceDurationMs').max, named('silenceDurationMs').step], [100, 3000, 50]);
  assert.equal(named('createResponse').default, true, 'a string is not a boolean default');
  assert.equal(named('instructions').default, '');
});

test('locked fields go back to their default whatever was stored', () => {
  const fields = [
    { key: 'echoCancellation', type: 'boolean', default: true, locked: true },
    { key: 'noiseSuppression', type: 'boolean', default: true },
  ];
  assert.deepEqual(withLockedDefaults(fields, { echoCancellation: false, noiseSuppression: false }), { echoCancellation: true, noiseSuppression: false });
});
