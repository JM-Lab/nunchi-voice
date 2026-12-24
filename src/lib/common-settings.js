import { coerceFieldValue, sanitizeSettings, withLockedDefaults } from './fields.js';
import { isPlainObject } from './plain-object.js';

export const COMMON_SETTING_KEYS = ['instructions', 'language', 'prefixPaddingMs', 'silenceDurationMs'];

export function isCommonKey(key) {
  return COMMON_SETTING_KEYS.includes(key);
}

export function withoutCommon(values) {
  return Object.fromEntries(Object.entries(values).filter(([key]) => !isCommonKey(key)));
}

export function onlyCommon(values) {
  return Object.fromEntries(Object.entries(values).filter(([key]) => isCommonKey(key)));
}

function firstFieldFor(adapters, key) {
  for (const adapter of adapters) {
    const field = adapter.fields.find((candidate) => candidate.key === key);
    if (field) return field;
  }
  return null;
}

export function sanitizeCommon(adapters, values) {
  const source = isPlainObject(values) ? values : {};
  const common = {};
  for (const key of COMMON_SETTING_KEYS) {
    const field = firstFieldFor(adapters, key);
    if (field && Object.hasOwn(source, key)) common[key] = coerceFieldValue(field, source[key]);
  }
  return common;
}

function commonValuesFor(adapter, common) {
  const usedFields = adapter.fields.filter((field) => Object.hasOwn(common, field.key));
  return Object.fromEntries(usedFields.map((field) => [field.key, common[field.key]]));
}

function hasValue(value) {
  return value !== '' && value !== null && value !== undefined;
}

export function effectiveSettings(adapter, own, common) {
  const usedCommon = commonValuesFor(adapter, common);
  return withLockedDefaults(adapter.fields, sanitizeSettings(adapter.fields, { ...own, ...usedCommon }));
}

export function unusedCommonKeys(adapter, common) {
  const adapterKeys = new Set(adapter.fields.map((field) => field.key));
  return COMMON_SETTING_KEYS.filter((key) => !adapterKeys.has(key) && hasValue(common[key]));
}
