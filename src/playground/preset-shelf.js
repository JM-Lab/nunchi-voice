import { builtInPresets, isBuiltInPreset, listPresets } from '../lib/presets.js';

export function createPresetShelf({ translate, hasPlatform, builtInShown, hostPresets }) {
  const shelf = { fromHost: [], presets: [], chosenId: null, typedName: null };

  function fill(candidates) {
    shelf.fromHost = candidates;
    shelf.presets = listPresets({ builtIn: builtInShown ? builtInPresets(translate) : [], hostPresets: candidates, hasPlatform });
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

  return {
    list: () => shelf.presets,
    chosenId: () => shelf.chosenId,
    chosen: () => shelf.presets.find((preset) => preset.id === shelf.chosenId) ?? null,
    chosenIsSaved: () => shelf.chosenId !== null && !isBuiltInPreset(shelf.chosenId),
    typedName: () => shelf.typedName,
    fill,
    respeak: () => fill(shelf.fromHost),
    choose,
    chooseSaved,
    forget: () => {
      shelf.chosenId = null;
    },
    typeName: (name) => {
      shelf.typedName = name;
    },
  };
}
