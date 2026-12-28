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
    return true;
  } catch {
    return false;
  }
}

export function createSavedPresets(openStorage) {
  let unsavedPresets = null;
  const list = () => unsavedPresets ?? readPresets(openStorage);

  function keep(presets) {
    unsavedPresets = writePresets(openStorage, presets) ? null : presets;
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
