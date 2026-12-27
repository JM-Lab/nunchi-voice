import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTranslator } from '../src/i18n/index.js';
import { builtInPresets, isBuiltInPreset, listPresets } from '../src/lib/presets.js';

const translate = createTranslator('en');

test('built-in presets take their names and prompts from the screen text and carry common and engine values', () => {
  const presets = builtInPresets(translate);
  assert.deepEqual(
    presets.map((preset) => preset.name),
    ['Support agent', 'Quick turns', 'Let me finish', 'Noisy room', 'Interpreter'],
  );
  assert.ok(presets.every((preset) => isBuiltInPreset(preset.id)));
  assert.match(presets[0].common.instructions, /support agent/i);
  assert.equal(presets[1].common.instructions, '', 'a preset without a prompt clears it');
  assert.equal(presets[1].engines['openai-realtime'].eagerness, 'high');
});

test('host presets follow the built-in ones, cannot pose as built-in, and need a platform the catalog has', () => {
  const builtIn = builtInPresets(translate).slice(0, 1);
  const hostPresets = [
    { id: 'default.agent', name: 'Fake agent' },
    { id: 'calm', name: 'Calm' },
    { id: 'away', name: 'Away', platformId: 'xai' },
    'not a preset',
  ];
  const listed = listPresets({ builtIn, hostPresets, hasPlatform: (platformId) => platformId === 'google' });
  assert.deepEqual(
    listed.map((preset) => preset.id),
    ['default.agent', 'calm'],
  );
  assert.equal(listed[0].name, 'Support agent');
  assert.deepEqual(listPresets({ builtIn: [], hostPresets: null, hasPlatform: () => true }), []);
  assert.equal(isBuiltInPreset(null), false);
});
