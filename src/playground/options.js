import { APP_NAME } from '../lib/meta.js';
import { isPlainObject } from '../lib/plain-object.js';

const WINDOW_WORD_PREFIX = 'mcpWindow.';
const FEATURE_DEFAULTS = {
  keyInput: true,
  demo: true,
  history: true,
  about: true,
  comparison: true,
  usage: true,
  dictation: true,
  defaultPresets: true,
  tools: true,
  sampleTools: true,
  mcpServers: true,
  mcpRegistry: true,
};

export function readFeatures(candidate) {
  const source = isPlainObject(candidate) ? candidate : {};
  return Object.fromEntries(Object.entries(FEATURE_DEFAULTS).map(([name, fallback]) => [name, typeof source[name] === 'boolean' ? source[name] : fallback]));
}

export function readScreenOptions(options, defaultAssetBaseUrl) {
  return {
    language: options.language ?? null,
    strings: options.strings ?? {},
    theme: options.theme ?? null,
    storagePrefix: options.storagePrefix ?? APP_NAME,
    assetBaseUrl: options.assetBaseUrl ?? defaultAssetBaseUrl,
    hostStorage: { localStorage: options.localStorage, sessionStorage: options.sessionStorage, indexedDB: options.indexedDB },
  };
}

export function readOptions(options, defaultAssetBaseUrl) {
  return {
    ...readScreenOptions(options, defaultAssetBaseUrl),
    catalog: options.catalog ?? {},
    fields: options.fields ?? {},
    initial: options.initial ?? null,
    setupLink: options.setupLink ?? null,
    sharePageUrl: options.sharePageUrl ?? null,
    presets: options.presets ?? [],
    onLanguageChange: options.onLanguageChange ?? null,
    onSettingsChange: options.onSettingsChange ?? null,
    onSavePreset: options.onSavePreset ?? null,
    onDeletePreset: options.onDeletePreset ?? null,
    tools: options.tools ?? [],
    mcpServers: options.mcpServers ?? [],
    mcpRegistryUrl: options.mcpRegistryUrl ?? null,
    mcpOAuth: options.mcpOAuth ?? null,
    toolSetup: options.toolSetup ?? null,
    onToolSetupChange: options.onToolSetupChange ?? null,
    onSessionEnd: options.onSessionEnd ?? null,
    credentials: options.credentials ?? {},
    features: readFeatures(options.features),
  };
}

export function inspectorOptions({ features, mcpRegistryUrl, mcpOAuth }) {
  const hasRegistry = features.mcpServers && features.mcpRegistry;
  return {
    ...(features.mcpServers ? {} : { layout: ['servers'] }),
    icons: hasRegistry,
    ...(hasRegistry ? {} : { registry: false }),
    ...(hasRegistry && mcpRegistryUrl ? { registry: mcpRegistryUrl } : {}),
    ...(mcpOAuth ? { oauth: mcpOAuth } : {}),
  };
}

export function inspectorWords(strings, languages) {
  const hostWords = languages.flatMap((language) => (Object.hasOwn(strings, language) ? Object.entries(strings[language]) : []));
  return Object.fromEntries(
    hostWords
      .filter(([key, text]) => key.startsWith(WINDOW_WORD_PREFIX) && typeof text === 'string')
      .map(([key, text]) => [key.slice(WINDOW_WORD_PREFIX.length), text]),
  );
}

export function callHost(callback, value) {
  if (typeof callback !== 'function') return;
  try {
    callback(value);
  } catch (error) {
    globalThis.reportError?.(error);
  }
}
