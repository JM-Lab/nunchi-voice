const SAVED_PRESETS_KEY = 'nunchi-voice.saved-presets';
const SAVED_PRESET_PREFIX = 'saved.';

function readPresets(openStorage) {
  try {
    const saved = JSON.parse(openStorage().getItem(SAVED_PRESETS_KEY) ?? '[]');
    return Array.isArray(saved) ? saved : [];
  } catch {
    return [];
  }
}

function writePresets(openStorage, presets) {
  try {
    openStorage().setItem(SAVED_PRESETS_KEY, JSON.stringify(presets));
  } catch {
    return;
  }
}

export function createSavedPresets(openStorage) {
  let presets = readPresets(openStorage);

  function keep(nextPresets) {
    presets = nextPresets;
    writePresets(openStorage, presets);
    return presets;
  }

  return {
    list: () => presets,
    save: ({ name, common, engines }) => {
      const id = `${SAVED_PRESET_PREFIX}${name}`;
      return keep([...presets.filter((preset) => preset.id !== id), { id, name, common, engines }]);
    },
    remove: (id) => keep(presets.filter((preset) => preset.id !== id)),
  };
}
