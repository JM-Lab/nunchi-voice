import { PLATFORM_DETAILS } from '../data/platforms.js';
import { geminiLiveAdapter } from './gemini-live.js';
import { openaiLiveAdapter } from './openai-live.js';
import { openaiRealtimeAdapter } from './openai-realtime.js';

export const ADAPTERS = [openaiRealtimeAdapter, openaiLiveAdapter, geminiLiveAdapter];

function modelIdsOf(adapter) {
  return adapter.fields.find((field) => field.key === 'model').options;
}

function modelsOn(platformId) {
  const engines = ADAPTERS.filter((adapter) => adapter.platformId === platformId);
  return engines.flatMap((adapter) => modelIdsOf(adapter).map((modelId) => ({ id: modelId, adapterId: adapter.id })));
}

export const PLATFORMS = PLATFORM_DETAILS.map((platform) => ({ ...platform, models: modelsOn(platform.id) }));

export function findAdapter(adapterId) {
  return ADAPTERS.find((adapter) => adapter.id === adapterId) ?? ADAPTERS[0];
}
