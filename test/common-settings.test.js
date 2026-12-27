import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ADAPTERS, findAdapter } from '../src/adapters/index.js';
import {
  COMMON_SETTING_KEYS,
  effectiveSettings,
  isCommonKey,
  onlyCommon,
  sanitizeCommon,
  unusedCommonKeys,
  withoutCommon,
} from '../src/lib/common-settings.js';
import { defaultSettings } from '../src/lib/fields.js';

test('the common keys mean the same thing in every engine that has them', () => {
  for (const key of COMMON_SETTING_KEYS) {
    const fields = ADAPTERS.flatMap((adapter) => adapter.fields.filter((field) => field.key === key));
    assert.ok(fields.length >= 2, `${key} is shared by at least two engines`);
    assert.equal(new Set(fields.map((field) => (field.type === 'range' ? 'number' : field.type))).size, 1, `${key} has one kind of value`);
  }
  assert.equal(isCommonKey('instructions'), true);
  assert.equal(isCommonKey('voice'), false, 'voices differ per engine');
});

test('settings split into common and engine parts and back', () => {
  const values = { instructions: 'Hi', voice: 'Kore', language: 'ko' };
  assert.deepEqual(onlyCommon(values), { instructions: 'Hi', language: 'ko' });
  assert.deepEqual(withoutCommon(values), { voice: 'Kore' });
});

test('common values are cleaned with the rules of an engine that has them', () => {
  assert.deepEqual(sanitizeCommon(ADAPTERS, { instructions: 42, silenceDurationMs: 99999, voice: 'Kore', apiKey: 'secret' }), {
    instructions: '42',
    silenceDurationMs: 3000,
  });
  assert.deepEqual(sanitizeCommon(ADAPTERS, 'nope'), {});
});

test('an engine gets the common values it knows, falls back to its own default for an empty one, and names the rest', () => {
  const realtime = findAdapter('openai-realtime');
  const own = withoutCommon(defaultSettings(realtime.fields));
  assert.equal(effectiveSettings(realtime, own, { silenceDurationMs: null }).silenceDurationMs, 500);
  assert.equal(effectiveSettings(realtime, own, { silenceDurationMs: 800 }).silenceDurationMs, 800);
  const live = findAdapter('openai-live');
  assert.deepEqual(unusedCommonKeys(live, { instructions: 'Hi', language: 'ko', silenceDurationMs: null, prefixPaddingMs: 200 }), [
    'language',
    'prefixPaddingMs',
  ]);
  assert.deepEqual(unusedCommonKeys(findAdapter('gemini-live'), { language: 'ko' }), []);
});

test('a common value no listed engine has a field for is dropped', () => {
  const textOnly = { fields: [{ key: 'instructions', type: 'textarea', default: '' }] };
  assert.deepEqual(sanitizeCommon([textOnly], { instructions: 'Hi', language: 'ko', silenceDurationMs: 500 }), { instructions: 'Hi' });
  assert.deepEqual(sanitizeCommon([], { instructions: 'Hi' }), {});
});
