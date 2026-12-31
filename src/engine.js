import { findAdapter } from './adapters/index.js';
import { createMockTransportFor } from './adapters/mock/index.js';
import { loadMockVoice } from './adapters/mock/voice-clips.js';
import { mockContentFor, mockLanguageFor } from './i18n/mock-content.js';
import { createLiveTransport as createTransportWithOptions, liveAudioDelivery } from './transports/index.js';

export { ADAPTERS, PLATFORMS, findAdapter } from './adapters/index.js';
export { MODEL_PRICES, PRICE_TABLE_DATE } from './data/engines.js';
export { defaultSettings, sanitizeSettings } from './lib/fields.js';
export { createPriceBook, priceUsage, readPrices } from './lib/cost.js';
export { createMetrics } from './lib/metrics.js';
export { createSampleTools } from './lib/sample-tools.js';
export { createSessionRecorder } from './lib/session-record.js';
export { createSession } from './lib/session.js';
export { liveAudioDelivery };

const ASSET_BASE_URL = new URL('./', import.meta.url).href;

export function createLiveTransport(adapter, options) {
  return createTransportWithOptions(adapter, { workletUrl: new URL('pcm-capture-worklet.js', ASSET_BASE_URL).href, ...options });
}

export function createDemoTransport(adapterId, { language = 'en', voice = null } = {}) {
  return createMockTransportFor(findAdapter(adapterId), { ...mockContentFor(language), voice });
}

export function loadDemoVoice(language = 'en', { assetBaseUrl = ASSET_BASE_URL } = {}) {
  return loadMockVoice(mockLanguageFor(language), mockContentFor(language), { baseUrl: assetBaseUrl });
}
