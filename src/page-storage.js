import { APP_NAME } from './lib/meta.js';
import { isDemoWanted } from './storage/demo-choice.js';
import { createSavedPresets } from './storage/saved-presets.js';
import { createSavedToolSetup } from './storage/saved-tool-setup.js';
import { usableStorage } from './storage/usable-storage.js';
import { createValueStore } from './storage/value-store.js';

export function openPageStorage() {
  const lastingValues = createValueStore({ storage: usableStorage(() => globalThis.localStorage), prefix: APP_NAME });
  const tabValues = createValueStore({ storage: usableStorage(() => globalThis.sessionStorage), prefix: APP_NAME });
  return {
    presets: createSavedPresets({ values: lastingValues }),
    toolSetup: createSavedToolSetup({ values: lastingValues }),
    isDemoWanted: (query) => isDemoWanted({ query, values: tabValues }),
  };
}
