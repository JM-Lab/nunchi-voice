import { mountUsage } from './components.js';
import { mountPlayground } from './nunchi-voice.js';
import { openPageStorage } from './page-storage.js';

const ROOT_ID = 'nunchi-voice';
const USAGE_VIEW = 'usage';

function appendFullPageRoot() {
  const root = document.createElement('div');
  root.id = ROOT_ID;
  root.style.height = '100dvh';
  document.body.style.margin = '0';
  document.body.append(root);
  return root;
}

function addressWith(values) {
  const chosen = Object.entries(values).filter(([, value]) => value);
  return `?${new URLSearchParams(chosen)}`;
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
    features: { demo },
    usageUrl: ({ language, sessionId }) => addressWith({ view: USAGE_VIEW, lang: language, session: sessionId, demo: demo ? null : 'off' }),
    presets: savedPresets.list(),
    onSavePreset: (preset) => playground.setPresets(savedPresets.save(preset)),
    toolSetup: savedToolSetup.read(),
    onToolSetupChange: savedToolSetup.save,
    onDeletePreset: ({ id }) => playground.setPresets(savedPresets.remove(id)),
  });
  savedToolSetup.startFrom(playground.getToolSetup());
  if (query.has('record')) playground.openRecord(query.get('record'));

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

function openUsage(root, query) {
  const language = query.get('lang');
  const { title } = mountUsage(root, {
    language,
    recordUrl: (target) => addressWith({ record: target.sessionId, lang: target.language, demo: query.get('demo') }),
    view: { ...Object.fromEntries(query), onlyErrors: query.has('errors') },
    onViewChange: ({ onlyErrors, ...view }) => {
      const address = addressWith({ view: USAGE_VIEW, lang: language, ...view, errors: onlyErrors ? 'only' : null, demo: query.get('demo') });
      history.replaceState(history.state, '', address);
    },
  });
  document.title = [title, document.title].filter(Boolean).join(' · ');
}

const query = new URLSearchParams(location.search);
const root = document.getElementById(ROOT_ID) ?? appendFullPageRoot();
if (query.get('view') === USAGE_VIEW) openUsage(root, query);
else openPlayground(root, query);
