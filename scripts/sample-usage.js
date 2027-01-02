import { MODEL_PRICES, PRICE_TABLE_DATE } from '../src/data/engines.js';
import { priceUsage } from '../src/lib/cost.js';
import { asCode } from './playground-page.js';

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const ENGINES = [
  { platformId: 'google', adapterId: 'gemini-live', model: 'gemini-4-live', usage: { inputAudioTokens: 5200, inputTextTokens: 900, outputAudioTokens: 3100 } },
  {
    platformId: 'openai',
    adapterId: 'openai-realtime',
    model: 'gpt-realtime-2.1',
    usage: { inputAudioTokens: 2400, inputTextTokens: 1300, outputAudioTokens: 2100, outputTextTokens: 500 },
    transcription: { model: 'gpt-transcribe', usage: { seconds: 90 } },
  },
  { platformId: 'openai', adapterId: 'openai-live', model: 'gpt-live-1.2', usage: { seconds: 240 } },
];
const SECONDS_PER_SESSION = 240;

export function sampleUsage({ now, days }) {
  const line = ({ startedAt, sessionId, lineNumber, engine, part, model, usage, sessionSeconds }) => ({
    id: `${sessionId}.${lineNumber}`,
    sessionId,
    line: lineNumber,
    startedAt,
    updatedAt: startedAt,
    platformId: engine.platformId,
    adapterId: engine.adapterId,
    part,
    model,
    pricesId: 'sample',
    pricesDate: PRICE_TABLE_DATE,
    since: 0,
    price: MODEL_PRICES[model],
    usage,
    ...priceUsage(usage, MODEL_PRICES[model]),
    sessionSeconds,
  });
  return Array.from({ length: days }, (unused, day) => day)
    .filter((day) => day % 5 !== 3)
    .flatMap((day) =>
      ENGINES.slice(0, 1 + (day % ENGINES.length)).flatMap((engine, index) => {
        const size = 1 + ((day * 7 + index * 3) % 5);
        const startedAt = new Date(now - day * DAY_MS - index * HOUR_MS).toISOString();
        const session = { startedAt, sessionId: `${startedAt}.${engine.adapterId}`, engine };
        const grown = (usage) => Object.fromEntries(Object.entries(usage).map(([name, amount]) => [name, amount * size]));
        const voice = line({
          ...session,
          lineNumber: 0,
          part: 'voice',
          model: engine.model,
          usage: grown(engine.usage),
          sessionSeconds: SECONDS_PER_SESSION * size,
        });
        const { transcription } = engine;
        if (!transcription) return [voice];
        return [
          voice,
          line({ ...session, lineNumber: 1, part: 'transcription', model: transcription.model, usage: grown(transcription.usage), sessionSeconds: null }),
        ];
      }),
    );
}

export function writeUsage(rows) {
  return `(async () => {
    const opening = indexedDB.open('nunchi-voice-usage', 1);
    opening.onupgradeneeded = () => opening.result.createObjectStore('usage', { keyPath: 'id' });
    await new Promise((resolve, reject) => Object.assign(opening, { onsuccess: resolve, onerror: reject }));
    const transaction = opening.result.transaction('usage', 'readwrite');
    for (const row of ${asCode(rows)}) transaction.objectStore('usage').put(row);
    await new Promise((resolve, reject) => Object.assign(transaction, { oncomplete: resolve, onabort: reject }));
    opening.result.close();
    const channel = new BroadcastChannel('nunchi-voice-usage');
    channel.postMessage('changed');
    channel.close();
  })()`;
}

export function savedSession(row, { eventCount, notes }) {
  const events = Array.from({ length: eventCount }, (unused, index) => ({ direction: 'server', at: index, message: { type: `sample.event.${index}` } }));
  return {
    id: row.sessionId,
    startedAt: row.startedAt,
    durationMs: row.sessionSeconds * 1000,
    connectionMode: 'live',
    platformId: row.platformId,
    adapterId: row.adapterId,
    model: row.model,
    settings: { model: row.model },
    turns: [{ role: 'user', text: 'Is it open late?' }],
    notes,
    summary: {},
    cost: row.dollars,
    costParts: [],
    droppedEvents: 0,
    events,
  };
}
