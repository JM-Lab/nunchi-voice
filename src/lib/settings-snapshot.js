import { onlyCommon, sanitizeCommon, withoutCommon } from './common-settings.js';
import { sanitizeSettings } from './fields.js';
import { isPlainObject } from './plain-object.js';

function namesEngine(source, flat) {
  return [source.platformId, source.adapterId, source.model, flat.model].some((value) => typeof value === 'string');
}

function chooseModel(source, flat, { catalog, fallbackPlatformId, current }) {
  if (!namesEngine(source, flat) && current) {
    return { platform: catalog.findPlatform(current.platformId), model: catalog.findModel(current.platformId, current.model) };
  }
  const platform = catalog.findPlatform(catalog.hasPlatform(source.platformId) ? source.platformId : fallbackPlatformId);
  const modelId = typeof source.model === 'string' ? source.model : flat.model;
  const engineModel = platform.models.find((candidate) => candidate.adapterId === source.adapterId);
  const model = modelId === undefined && engineModel ? engineModel : catalog.findModel(platform.id, modelId);
  return { platform, model };
}

function modelFor(adapter, catalog, candidates) {
  const modelIds = catalog.modelIdsFor(adapter.id);
  const chosen = candidates.find((modelId) => modelIds.includes(modelId));
  return chosen ?? modelIds[0] ?? adapter.fields.find((field) => field.key === 'model')?.default;
}

export function readSnapshot(snapshot, context) {
  const { catalog, adapters, findAdapter, current = null } = context;
  const source = isPlainObject(snapshot) ? snapshot : {};
  const flat = isPlainObject(source.settings) ? source.settings : {};
  const engineValues = isPlainObject(source.engines) ? source.engines : {};
  const { platform, model } = chooseModel(source, flat, context);
  const adapter = findAdapter(model.adapterId);
  const engines = Object.fromEntries(
    adapters.map((candidate) => {
      const given = isPlainObject(engineValues[candidate.id]) ? engineValues[candidate.id] : {};
      const values =
        candidate.id === adapter.id
          ? { ...withoutCommon(flat), ...given, model: model.id }
          : { ...given, model: modelFor(candidate, catalog, [given.model, current?.models?.[candidate.id]]) };
      return [candidate.id, withoutCommon(sanitizeSettings(candidate.fields, values))];
    }),
  );
  return {
    platformId: platform.id,
    adapterId: adapter.id,
    common: sanitizeCommon(adapters, { ...onlyCommon(flat), ...(isPlainObject(source.common) ? source.common : {}) }),
    engines,
    microphone: isPlainObject(source.microphone) ? source.microphone : {},
  };
}

export function readPresets(candidates) {
  if (!Array.isArray(candidates)) return [];
  const presets = candidates
    .filter((candidate) => isPlainObject(candidate) && typeof candidate.name === 'string' && candidate.name.trim())
    .map((candidate) => ({ id: String(candidate.id ?? candidate.name), name: candidate.name.trim(), snapshot: candidate }));
  return presets.filter((preset, index) => presets.findIndex((other) => other.id === preset.id) === index);
}
