import { APP_NAME } from '../lib/meta.js';
import { isPlainObject } from '../lib/plain-object.js';
import { usableStorage } from '../lib/usable-storage.js';

const FEATURE_DEFAULTS = { keyInput: true, demo: true, history: true, about: true, defaultPresets: true, tools: true };

export function readFeatures(candidate) {
  const source = isPlainObject(candidate) ? candidate : {};
  return Object.fromEntries(Object.entries(FEATURE_DEFAULTS).map(([name, fallback]) => [name, typeof source[name] === 'boolean' ? source[name] : fallback]));
}

export function readOptions(options, defaultAssetBaseUrl) {
  return {
    language: options.language ?? null,
    strings: options.strings ?? {},
    theme: options.theme ?? null,
    storagePrefix: options.storagePrefix ?? APP_NAME,
    assetBaseUrl: options.assetBaseUrl ?? defaultAssetBaseUrl,
    localStorage: usableStorage(() => options.localStorage ?? globalThis.localStorage),
    sessionStorage: usableStorage(() => options.sessionStorage ?? globalThis.sessionStorage),
    catalog: options.catalog ?? {},
    fields: options.fields ?? {},
    initial: options.initial ?? null,
    presets: options.presets ?? [],
    onSettingsChange: options.onSettingsChange ?? null,
    onSavePreset: options.onSavePreset ?? null,
    onDeletePreset: options.onDeletePreset ?? null,
    toolSetup: options.toolSetup ?? null,
    onToolSetupChange: options.onToolSetupChange ?? null,
    onSessionEnd: options.onSessionEnd ?? null,
    credentials: options.credentials ?? {},
    features: readFeatures(options.features),
  };
}

export function callHost(callback, value) {
  if (typeof callback !== 'function') return;
  try {
    callback(value);
  } catch (error) {
    globalThis.reportError?.(error);
  }
}
