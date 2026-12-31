import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ADAPTERS } from '../src/adapters/index.js';
import { mockContentFor, mockLanguageFor } from '../src/i18n/mock-content.js';
import { defaultSettings } from '../src/lib/fields.js';
import { SUPPORTED_LANGUAGES, availableLanguages, createTranslator, dictionaryKeys, pickLanguage } from '../src/i18n/index.js';

test('every language has the same keys', () => {
  const englishKeys = dictionaryKeys('en').sort();
  for (const language of SUPPORTED_LANGUAGES) assert.deepEqual(dictionaryKeys(language).sort(), englishKeys, language);
});

test('every language fills in the same placeholders', () => {
  const english = createTranslator('en');
  const placeholders = (text) => (text.match(/\{\w+\}/g) ?? []).sort();
  for (const language of SUPPORTED_LANGUAGES) {
    const translate = createTranslator(language);
    for (const key of dictionaryKeys('en')) assert.deepEqual(placeholders(translate(key)), placeholders(english(key)), `${language} ${key}`);
  }
});

test('korean screen texts keep one polite tone, and only the prompts sent to a model differ', () => {
  const korean = createTranslator('ko');
  const formalOrPlainEnding = /(\ub2e4|\uc2dc\uc624)(?=[.?!]|$)/;
  const screenKeys = dictionaryKeys('ko').filter((key) => !/^preset\..*\.instructions$/.test(key));
  assert.deepEqual(
    screenKeys.filter((key) => formalOrPlainEnding.test(korean(key))),
    [],
  );
});

test('every adapter field, group and part of the bill has a label', () => {
  const translate = createTranslator('en');
  for (const adapter of ADAPTERS) {
    assert.ok(translate.has(adapter.labelKey), adapter.labelKey);
    for (const field of adapter.fields) {
      assert.ok(translate.has(`field.${field.key}`), field.key);
      assert.ok(translate.has(`group.${field.group}`), field.group);
    }
    for (const part of Object.keys(adapter.billedModels?.(defaultSettings(adapter.fields), []) ?? {})) assert.ok(translate.has(`cost.${part}`), part);
  }
});

test('english is the default and the first known choice wins', () => {
  assert.equal(pickLanguage([]), 'en');
  assert.equal(pickLanguage(['ko']), 'ko');
  assert.equal(pickLanguage([null, 'ko']), 'ko');
  assert.equal(pickLanguage(['en', 'ko']), 'en');
  assert.equal(pickLanguage(['xx', 'yy']), 'en');
  assert.equal(pickLanguage(['ja'], ['en', 'ko', 'ja']), 'ja');
});

test('names that exist on every object are not languages and do not break the page', () => {
  for (const name of ['constructor', '__proto__', 'toString', 'hasOwnProperty']) {
    assert.equal(pickLanguage([name]), 'en', name);
    assert.equal(createTranslator(name)('app.title'), 'Nunchi Voice', name);
    assert.equal(mockContentFor(name), mockContentFor('en'), name);
    assert.equal(createTranslator('en').has(name), false, name);
  }
});

test('a host can change any text and add a language without touching the built-in tables', () => {
  const strings = { en: { 'control.start': 'Begin' }, ja: { 'language.name': 'Japanese', 'control.start': 'Start (ja)' } };
  assert.deepEqual(availableLanguages(strings), ['en', 'ko', 'ja']);
  assert.equal(createTranslator('en', strings)('control.start'), 'Begin');
  assert.equal(createTranslator('ko', strings)('control.start'), '\uc2dc\uc791', 'korean keeps its own text');
  const japanese = createTranslator('ja', strings);
  assert.equal(japanese('control.start'), 'Start (ja)');
  assert.equal(japanese('control.stop'), 'Stop', 'missing text falls back to english');
  assert.equal(japanese('language.name'), 'Japanese');
});

test('placeholders are filled and both languages ship a mock dialogue', () => {
  assert.equal(createTranslator('en')('conversation.latency', { seconds: '0.64' }), 'reply 0.64s');
  for (const language of SUPPORTED_LANGUAGES) {
    const mock = mockContentFor(language);
    assert.ok(mock.dialogue.length >= 3);
    assert.equal(mock.dialogue.filter((turn) => turn.bargeIn).length, 1);
  }
});

test('a language added by the host uses the english demo script and the english demo voice together', () => {
  assert.equal(mockLanguageFor('ja'), 'en');
  assert.equal(mockLanguageFor('ko'), 'ko');
  assert.equal(mockContentFor('ja'), mockContentFor('en'));
  const translate = createTranslator('ja', { ja: { 'language.name': 'Nihongo', 'control.start': 'Kaishi' } });
  assert.equal(translate('control.start'), 'Kaishi');
  assert.equal(translate('control.stop'), 'Stop', 'a key the host leaves out falls back to english');
  assert.deepEqual(availableLanguages({ ja: {} }), ['en', 'ko', 'ja']);
});

test('a host string that is not text falls back instead of breaking the page', () => {
  const translate = createTranslator('en', { en: { 'app.title': 42, 'log.copy': { text: 'Copy' } } });
  assert.equal(translate('app.title'), 'Nunchi Voice');
  assert.equal(translate('log.copy'), createTranslator('en')('log.copy'));
});
