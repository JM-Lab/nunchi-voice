import { isPlainObject } from './plain-object.js';

const NUMBER_OVERRIDES = ['min', 'max', 'step'];
const FLAG_OVERRIDES = ['hidden', 'locked'];

export function defaultSettings(fields) {
  return Object.fromEntries(fields.map((field) => [field.key, field.default]));
}

function isFieldVisible(field, settings) {
  if (field.hidden) return false;
  if (!field.showWhen) return true;
  return field.showWhen.values.includes(settings[field.showWhen.key]);
}

export function visibleFields(fields, settings) {
  return fields.filter((field) => isFieldVisible(field, settings));
}

export function visibilitySignature(fields, settings) {
  return visibleFields(fields, settings).map((field) => field.key).join(',');
}

function isBlank(rawValue) {
  return rawValue === '' || rawValue === null || rawValue === undefined;
}

export function coerceFieldValue(field, rawValue) {
  if (field.type === 'boolean') return Boolean(rawValue);
  if (field.type !== 'number' && field.type !== 'range') return String(rawValue ?? '');
  if (isBlank(rawValue)) return field.optional ? null : field.default;
  const numeric = Number(rawValue);
  if (Number.isNaN(numeric)) return field.default;
  return Math.min(field.max ?? numeric, Math.max(field.min ?? numeric, numeric));
}

function fieldValue(field, rawValue) {
  const value = coerceFieldValue(field, rawValue);
  if (field.type !== 'select' || field.options.includes(value)) return value;
  return field.options.includes(field.default) ? field.default : field.options[0];
}

export function sanitizeSettings(fields, values) {
  const source = isPlainObject(values) ? values : {};
  return Object.fromEntries(fields.map((field) => [
    field.key,
    Object.hasOwn(source, field.key) ? fieldValue(field, source[field.key]) : field.default,
  ]));
}

function isOptionList(options) {
  return Array.isArray(options) && options.length > 0 && options.every((option) => typeof option === 'string');
}

function acceptsDefault(field, value) {
  if (field.type === 'boolean') return typeof value === 'boolean';
  if (field.type === 'number' || field.type === 'range') return value === null ? Boolean(field.optional) : Number.isFinite(value);
  return typeof value === 'string';
}

function overrideField(field, override) {
  const next = { ...field };
  if (isOptionList(override.options)) {
    next.options = [...override.options];
    if (next.type === 'combo') next.type = 'select';
  }
  for (const key of NUMBER_OVERRIDES) {
    if (Number.isFinite(override[key])) next[key] = override[key];
  }
  if (next.min > next.max) {
    next.min = field.min;
    next.max = field.max;
  }
  if (!(next.step > 0)) next.step = field.step;
  for (const key of FLAG_OVERRIDES) {
    if (typeof override[key] === 'boolean') next[key] = override[key];
  }
  const proposedDefault = Object.hasOwn(override, 'default') && acceptsDefault(next, override.default) ? override.default : field.default;
  next.default = fieldValue(next, proposedDefault);
  return next;
}

export function withLockedDefaults(fields, values) {
  return Object.fromEntries(fields.map((field) => [field.key, field.locked ? field.default : values[field.key]]));
}

export function resolveFields(fields, { modelIds = [], overrides = {} } = {}) {
  const fieldOverrides = isPlainObject(overrides) ? overrides : {};
  return fields.map((field) => {
    if (field.key === 'model') return modelIds.length ? { ...field, options: modelIds, default: modelIds[0] } : field;
    return isPlainObject(fieldOverrides[field.key]) ? overrideField(field, fieldOverrides[field.key]) : field;
  });
}

export function changedKeys(before, after) {
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  return [...keys].filter((key) => before[key] !== after[key]);
}

export function keysNeedingRestart(fields, before, after) {
  const fieldByKey = new Map(fields.map((field) => [field.key, field]));
  return changedKeys(before, after).filter((key) => fieldByKey.get(key)?.liveUpdate !== true);
}
