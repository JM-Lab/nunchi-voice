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
    save: ({ name, common, engines }) => {
      const id = `${SAVED_PRESET_PREFIX}${name}`;
      return keep([...list().filter((preset) => preset.id !== id), { id, name, common, engines }]);
    },
    remove: (id) => keep(list().filter((preset) => preset.id !== id)),
  };
}
