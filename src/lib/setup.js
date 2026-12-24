import { effectiveSettings, isCommonKey, unusedCommonKeys, withoutCommon } from './common-settings.js';
import { defaultSettings, resolveFields, sanitizeSettings, visibilitySignature, withLockedDefaults } from './fields.js';
import { isPlainObject } from './plain-object.js';
import { readSnapshot } from './settings-snapshot.js';

function resolveAdapters(builtInAdapters, catalog, fieldOverrides) {
  return builtInAdapters.map((adapter) => ({
    ...adapter,
    fields: resolveFields(adapter.fields, { modelIds: catalog.modelIdsFor(adapter.id), overrides: fieldOverrides[adapter.id] }),
  }));
}

function copyValues(valuesByAdapter) {
  return Object.fromEntries(Object.entries(valuesByAdapter).map(([adapterId, values]) => [adapterId, { ...values }]));
}

export function createSetup({ builtInAdapters, catalog, fieldOverrides, microphoneFields, storedMicrophone }) {
  const overrides = isPlainObject(fieldOverrides) ? fieldOverrides : {};
  const adapters = resolveAdapters(builtInAdapters, catalog, overrides);
  const micFields = resolveFields(microphoneFields, { overrides: overrides.microphone });
  const findAdapter = (adapterId) => adapters.find((adapter) => adapter.id === adapterId) ?? adapters[0];
  const snapshotContext = { catalog, adapters, findAdapter, fallbackPlatformId: catalog.platforms[0].id };
  const micValues = (values) => withLockedDefaults(micFields, sanitizeSettings(micFields, values));

  const state = {
    platformId: catalog.platforms[0].id,
    adapterId: catalog.findModel(catalog.platforms[0].id).adapterId,
    common: {},
    settingsByAdapter: Object.fromEntries(adapters.map((adapter) => [adapter.id, withoutCommon(defaultSettings(adapter.fields))])),
    micSettings: micValues({ ...defaultSettings(micFields), ...storedMicrophone }),
  };

  const adapter = () => findAdapter(state.adapterId);
  const platform = () => catalog.findPlatform(state.platformId);
  const settings = () => effectiveSettings(adapter(), state.settingsByAdapter[state.adapterId], state.common);

  function snapshot() {
    const shown = settings();
    return {
      platformId: state.platformId,
      adapterId: state.adapterId,
      model: shown.model,
      common: { ...state.common },
      engines: copyValues(state.settingsByAdapter),
      settings: shown,
      microphone: { ...state.micSettings },
    };
  }

  function contextWithCurrent() {
    const models = Object.fromEntries(Object.entries(state.settingsByAdapter).map(([adapterId, values]) => [adapterId, values.model]));
    return { ...snapshotContext, current: { platformId: state.platformId, model: settings().model, models } };
  }

  function take(read) {
    state.platformId = read.platformId;
    state.adapterId = read.adapterId;
    state.common = read.common;
    state.settingsByAdapter = read.engines;
    state.micSettings = micValues({ ...state.micSettings, ...read.microphone });
  }

  function selectModel(modelId) {
    const model = catalog.findModel(state.platformId, modelId);
    state.adapterId = model.adapterId;
    state.settingsByAdapter[model.adapterId] = { ...state.settingsByAdapter[model.adapterId], model: model.id };
  }

  function selectPlatform(platformId) {
    state.platformId = catalog.findPlatform(platformId).id;
    selectModel(null);
  }

  function change(key, value) {
    const fields = adapter().fields;
    const shownBefore = visibilitySignature(fields, settings());
    if (isCommonKey(key)) state.common = { ...state.common, [key]: value };
    else state.settingsByAdapter[state.adapterId] = { ...state.settingsByAdapter[state.adapterId], [key]: value };
    return { fieldsChanged: shownBefore !== visibilitySignature(fields, settings()) };
  }

  function changeMicrophone(key, value) {
    state.micSettings = { ...state.micSettings, [key]: value };
  }

  return {
    adapters,
    micFields,
    findAdapter,
    adapter,
    platform,
    settings,
    microphone: () => state.micSettings,
    unusedCommonKeys: () => unusedCommonKeys(adapter(), state.common),
    snapshot,
    start: (candidate) => take(readSnapshot(candidate, snapshotContext)),
    apply: (candidate) => take(readSnapshot(candidate, contextWithCurrent())),
    selectPlatform,
    selectModel,
    change,
    changeMicrophone,
  };
}
