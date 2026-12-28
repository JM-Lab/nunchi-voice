import { mountPlayground } from './nunchi-voice.js';
import { createSavedPresets } from './saved-presets.js';
import { createSavedToolSetup } from './saved-tool-setup.js';

const ROOT_ID = 'nunchi-voice';

function appendFullPageRoot() {
  const root = document.createElement('div');
  root.id = ROOT_ID;
  root.style.height = '100dvh';
  document.body.style.margin = '0';
  document.body.append(root);
  return root;
}

const savedPresets = createSavedPresets(() => localStorage);
const savedToolSetup = createSavedToolSetup(() => localStorage);

const playground = mountPlayground(document.getElementById(ROOT_ID) ?? appendFullPageRoot(), {
  language: new URLSearchParams(location.search).get('lang'),
  presets: savedPresets.list(),
  onSavePreset: (preset) => playground.setPresets(savedPresets.save(preset)),
  toolSetup: savedToolSetup.read(),
  onToolSetupChange: savedToolSetup.save,
  onDeletePreset: ({ id }) => playground.setPresets(savedPresets.remove(id)),
});
savedToolSetup.startFrom(playground.getToolSetup());
