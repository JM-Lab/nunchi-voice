import { mountPlayground } from './nunchi-voice.js';
import { openPageStorage } from './page-storage.js';

const ROOT_ID = 'nunchi-voice';

function appendFullPageRoot() {
  const root = document.createElement('div');
  root.id = ROOT_ID;
  root.style.height = '100dvh';
  document.body.style.margin = '0';
  document.body.append(root);
  return root;
}

function keepLanguageInAddress(language) {
  const address = new URL(location.href);
  if (!address.searchParams.has('lang')) return;
  address.searchParams.set('lang', language);
  history.replaceState(history.state, '', address.href);
}

function openPlayground(root, query) {
  const { presets: savedPresets, toolSetup: savedToolSetup, isDemoWanted } = openPageStorage();
  const demo = isDemoWanted(query);
  if (!demo && !query.has('demo')) {
    const address = new URL(location.href);
    address.searchParams.set('demo', 'off');
    history.replaceState(history.state, '', address.href);
  }

  const playground = mountPlayground(root, {
    language: query.get('lang'),
    onLanguageChange: keepLanguageInAddress,
    features: { demo },
    presets: savedPresets.list(),
    onSavePreset: (preset) => playground.setPresets(savedPresets.save(preset)),
    toolSetup: savedToolSetup.read(),
    onToolSetupChange: savedToolSetup.save,
    onDeletePreset: ({ id }) => playground.setPresets(savedPresets.remove(id)),
  });
  savedToolSetup.startFrom(playground.getToolSetup());

  async function readPriceFile() {
    try {
      const response = await fetch(new URL('prices.json', import.meta.url), { cache: 'no-store' });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      for (const problem of playground.setPrices((await response.json()) ?? {})) console.warn(`prices.json: ${problem}`);
    } catch (error) {
      console.warn(`prices.json could not be read, so the prices stay as they were: ${error.message}`);
    }
  }

  readPriceFile();
  addEventListener('focus', readPriceFile);
}

const query = new URLSearchParams(location.search);
const root = document.getElementById(ROOT_ID) ?? appendFullPageRoot();
openPlayground(root, query);
