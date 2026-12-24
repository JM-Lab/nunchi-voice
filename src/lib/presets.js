import { DEFAULT_PRESETS } from '../data/presets.js';
import { readPresets } from './settings-snapshot.js';

const BUILT_IN_PREFIX = 'default.';

export function isBuiltInPreset(presetId) {
  return String(presetId ?? '').startsWith(BUILT_IN_PREFIX);
}

export function builtInPresets(translate) {
  return DEFAULT_PRESETS.map((preset) => {
    const instructionsKey = `preset.${preset.id}.instructions`;
    return {
      id: `${BUILT_IN_PREFIX}${preset.id}`,
      name: translate(`preset.${preset.id}.name`),
      common: { instructions: translate.has(instructionsKey) ? translate(instructionsKey) : '', ...preset.common },
      engines: preset.engines,
    };
  });
}

export function listPresets({ builtIn, hostPresets, hasPlatform }) {
  const fromHost = (Array.isArray(hostPresets) ? hostPresets : []).filter((candidate) => !isBuiltInPreset(candidate?.id));
  const presets = readPresets([...builtIn, ...fromHost]);
  return presets.filter((preset) => preset.snapshot.platformId === undefined || hasPlatform(preset.snapshot.platformId));
}
