import { MODEL_PRICES, PRICE_TABLE_DATE } from '../data/engines.js';
import { isPlainObject } from './plain-object.js';

function distinct(values) {
  return [...new Set(values)];
}

function readModel(candidate, builtInModels, adapterIds) {
  const entry = typeof candidate === 'string' ? { id: candidate } : candidate;
  if (!isPlainObject(entry) || typeof entry.id !== 'string' || !entry.id.trim()) return null;
  const modelId = entry.id.trim();
  const builtInAdapterIds = distinct(builtInModels.map((model) => model.adapterId));
  const adapterId =
    entry.adapterId ?? builtInModels.find((model) => model.id === modelId)?.adapterId ?? (builtInAdapterIds.length === 1 ? builtInAdapterIds[0] : null);
  return adapterIds.includes(adapterId) && builtInAdapterIds.includes(adapterId) ? { id: modelId, adapterId } : null;
}

function readModels(candidates, builtInModels, adapterIds) {
  const models = candidates.map((candidate) => readModel(candidate, builtInModels, adapterIds)).filter(Boolean);
  return models.filter((model, index) => models.findIndex((other) => other.id === model.id) === index);
}

function readPlatform(builtIn, modelOverrides, adapterIds) {
  if (!Array.isArray(modelOverrides)) return builtIn;
  const models = readModels(modelOverrides, builtIn.models, adapterIds);
  return models.length ? { ...builtIn, models } : builtIn;
}

function choosePlatforms(platformIds, builtInPlatforms) {
  if (!Array.isArray(platformIds)) return builtInPlatforms;
  const chosen = distinct(platformIds)
    .map((platformId) => builtInPlatforms.find((platform) => platform.id === platformId))
    .filter(Boolean);
  return chosen.length ? chosen : builtInPlatforms;
}

export function createCatalog({ overrides = {}, builtInPlatforms, adapterIds }) {
  const options = isPlainObject(overrides) ? overrides : {};
  const modelOverrides = isPlainObject(options.models) ? options.models : {};
  const priceOverrides = isPlainObject(options.prices) ? options.prices : {};
  const platforms = choosePlatforms(options.platforms, builtInPlatforms).map((platform) => readPlatform(platform, modelOverrides[platform.id], adapterIds));

  const hasPlatform = (platformId) => platforms.some((platform) => platform.id === platformId);
  const findPlatform = (platformId) => platforms.find((platform) => platform.id === platformId) ?? platforms[0];

  function findModel(platformId, modelId) {
    const platform = findPlatform(platformId);
    return platform.models.find((model) => model.id === modelId) ?? platform.models[0];
  }

  function modelIdsFor(adapterId) {
    return distinct(platforms.flatMap((platform) => platform.models.filter((model) => model.adapterId === adapterId).map((model) => model.id)));
  }

  function adapterIdsInUse() {
    return distinct(platforms.flatMap((platform) => platform.models.map((model) => model.adapterId)));
  }

  function pricesFor(modelId) {
    if (isPlainObject(priceOverrides[modelId])) return priceOverrides[modelId];
    return MODEL_PRICES[modelId] ?? null;
  }

  return {
    platforms,
    hasPlatform,
    findPlatform,
    findModel,
    modelIdsFor,
    adapterIdsInUse,
    pricesFor,
    pricesDate: typeof options.pricesDate === 'string' ? options.pricesDate : PRICE_TABLE_DATE,
    freeKeyUrl: platforms.find((platform) => platform.freeTier)?.keyPageUrl ?? null,
  };
}
