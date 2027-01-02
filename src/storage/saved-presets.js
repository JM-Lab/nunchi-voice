const PRESETS = 'saved-presets';
const SAVED_PRESET_PREFIX = 'saved.';

export function createSavedPresets({ values }) {
  let unsavedPresets = null;

  function list() {
    if (unsavedPresets) return unsavedPresets;
    const saved = values.readJson(PRESETS);
    return Array.isArray(saved) ? saved : [];
  }

  function keep(presets) {
    unsavedPresets = values.write(PRESETS, presets) ? null : presets;
    return presets;
  }

  return {
    list,
    save: ({ name, common, engines, keepsModel, platformId, adapterId, model }) => {
      const id = `${SAVED_PRESET_PREFIX}${name}`;
      const chosenModel = keepsModel ? { platformId, adapterId, model } : {};
      return keep([...list().filter((preset) => preset.id !== id), { id, name, common, engines, ...chosenModel }]);
    },
    remove: (id) => keep(list().filter((preset) => preset.id !== id)),
  };
}
