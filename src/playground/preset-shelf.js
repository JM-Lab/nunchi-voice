import { builtInPresets, isBuiltInPreset, listPresets } from '../lib/presets.js';

export function createPresetShelf({ translate, hasPlatform, builtInShown, hostPresets, carriedId }) {
  const builtIn = builtInShown ? builtInPresets(translate) : [];
  const shelf = { presets: [], chosenId: null, naming: false };

  function fill(candidates) {
    shelf.presets = listPresets({ builtIn, hostPresets: candidates, hasPlatform });
    if (!shelf.presets.some((preset) => preset.id === shelf.chosenId)) shelf.chosenId = null;
  }

  function choose(presetId) {
    const preset = shelf.presets.find((candidate) => candidate.id === presetId) ?? null;
    if (preset) shelf.chosenId = preset.id;
    return preset;
  }

  function chooseSaved(name) {
    const saved = shelf.presets.findLast((candidate) => candidate.name === name && !isBuiltInPreset(candidate.id));
    if (saved) shelf.chosenId = saved.id;
  }

  fill(hostPresets);
  choose(carriedId);

  return {
    list: () => shelf.presets,
    chosenId: () => shelf.chosenId,
    chosen: () => shelf.presets.find((preset) => preset.id === shelf.chosenId) ?? null,
    chosenIsSaved: () => shelf.chosenId !== null && !isBuiltInPreset(shelf.chosenId),
    isNaming: () => shelf.naming,
    fill,
    choose,
    chooseSaved,
    forget: () => {
      shelf.chosenId = null;
    },
    setNaming: (naming) => {
      shelf.naming = naming;
    },
  };
}
