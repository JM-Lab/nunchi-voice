export type Credential = { apiKey: string } | { token: string } | { exchangeSdp: (offerSdp: string) => string | Promise<string> };

export interface CredentialRequest {
  platformId: string;
  adapterId: string;
  model: string;
  sessionRequest: unknown;
  signal: AbortSignal;
}

export type Settings = Record<string, unknown> & { model: string };

export interface Field {
  key: string;
  type: string;
  default?: unknown;
  options?: unknown[];
  min?: number;
  max?: number;
  step?: number;
  [rule: string]: unknown;
}

export interface Adapter {
  id: string;
  labelKey: string;
  liveTransport: 'openai-webrtc' | 'gemini-websocket';
  credentialKinds: Array<'token' | 'exchangeSdp' | 'apiKey'>;
  platformId: string;
  capabilities: { textInput: boolean; liveSettings: boolean };
  fields: Field[];
  [member: string]: unknown;
}

export interface SessionTool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  [member: string]: unknown;
}

export interface ToolAnswer {
  output?: unknown;
  isError?: boolean;
  durationMs?: number | null;
}

export interface SampleTool extends SessionTool {
  title: string;
  annotations: { readOnlyHint: boolean; openWorldHint: boolean };
  run(args: Record<string, unknown>): unknown;
}

export type SessionState = 'connecting' | 'connected' | 'ready' | 'reconnecting' | 'closing' | 'failed' | 'closed';

export type SessionEvent =
  | { type: 'state'; state: SessionState; at: number }
  | { type: 'user.partial' | 'user.final' | 'bot.partial' | 'bot.final'; turnId: string; text?: string; delta?: string; typed?: boolean; at: number }
  | { type: 'audio.out.start' | 'audio.out.end' | 'interrupted'; turnId: string; at: number }
  | { type: 'vad.start' | 'vad.stop' | 'work.start' | 'work.end' | 'standby.start' | 'standby.end'; at: number }
  | { type: 'tool.call'; callId: string; name: string; args: Record<string, unknown>; argsText?: string; origin: 'model' | 'delegate'; at: number }
  | { type: 'tool.cancel'; callIds: string[]; at: number }
  | { type: 'tool.result'; callId: string; name: string; output: unknown; isError: boolean; state: string; durationMs: number; at: number }
  | { type: 'usage'; usage: Record<string, number>; part?: 'voice' | 'transcription' | 'delegate'; cumulative?: boolean; at: number }
  | { type: 'disconnected'; reason: string; code?: number | null; at: number }
  | { type: 'notice'; message: string; at: number }
  | { type: 'error'; message: string; at: number };

export interface RawEntry {
  direction: 'client' | 'server';
  message: unknown;
  at: number;
  audio: boolean;
}

export interface Transport {
  open(request: unknown, handlers: Record<string, (...args: any[]) => void>): void;
  send(message: unknown): void;
  close(): void;
  setMicrophoneMuted?(muted: boolean, options?: { keepsAwake?: boolean }): void;
}

export interface CostPart {
  part: 'voice' | 'transcription' | 'delegate';
  model: string;
  pricesId: string;
  pricesDate: string | null;
  since: number;
  price: Record<string, number> | null;
  usage: Record<string, number>;
  dollars: number | null;
  missing: string[];
}

export interface CostReport {
  dollars: number | null;
  parts: CostPart[];
  isPartial: boolean;
}

export interface Session {
  on(eventName: 'event', listener: (event: SessionEvent) => void): () => void;
  on(eventName: 'raw', listener: (entry: RawEntry) => void): () => void;
  on(eventName: 'audio', listener: (chunk: { pcmBase64: string; at: number }) => void): () => void;
  on(eventName: 'cost', listener: (cost: number | null) => void): () => void;
  cost(): CostReport;
  start(): void;
  sendText(text: string): boolean;
  answerTool(callId: string, answer?: ToolAnswer): boolean;
  applySettings(settings: Settings): { applied: boolean; restartKeys: string[] };
  close(options?: { immediate?: boolean }): void;
}

export interface MetricsSummary {
  connectMs: number | null;
  botTurns: number;
  interruptions: number;
  latencyByTurn: Record<string, number>;
  lastLatencyMs: number | null;
  averageLatencyMs: number | null;
  averageFirstTranscriptMs: number | null;
  sessionSeconds: number;
  contextRatio: number | null;
  toolCalls: number;
  averageToolMs: number | null;
}

export interface Metrics {
  record(event: SessionEvent): MetricsSummary;
  summary(): MetricsSummary;
}

export interface LiveTransportOptions {
  getCredential(): Credential | Promise<Credential>;
  audioContext?: AudioContext | null;
  workletUrl?: string;
  openMicrophone(): Promise<MediaStream>;
  onMicrophone?(stream: MediaStream): void;
  onRemoteStream?(stream: MediaStream): void;
}

export interface Platform {
  id: string;
  labelKey: string;
  models: Array<{ id: string; adapterId: string }>;
  freeTier?: boolean;
  keyPageUrl?: string;
  [member: string]: unknown;
}

export interface GivenPrices {
  prices: Record<string, Record<string, number>>;
  pricesDate?: string | null;
}

export interface PriceBook {
  current(): { pricesId: string; pricesDate: string | null; prices: Record<string, Record<string, number>> };
  set(given: GivenPrices | null): string[];
}

export const ADAPTERS: Adapter[];
export const PLATFORMS: Platform[];
export const MODEL_PRICES: Record<string, Record<string, number>>;
export const PRICE_TABLE_DATE: string;

export function createPriceBook(options?: Partial<GivenPrices>): PriceBook;
export function readPrices(given: unknown): { prices: Record<string, Record<string, number>> | null; pricesDate: string | null; problems: string[] };
export function priceUsage(usage: Record<string, number>, price: Record<string, number> | null): { dollars: number | null; missing: string[] };

export function findAdapter(adapterId: string): Adapter;
export function defaultSettings(fields: Field[]): Settings;
export function sanitizeSettings(fields: Field[], values: unknown): Settings;
export function createSession(options: {
  adapter: Adapter;
  settings: Settings;
  transport: Transport;
  tools?: SessionTool[];
  prices?: Record<string, number> | null;
  priceBook?: Pick<PriceBook, 'current'> | null;
}): Session;
export function createLiveTransport(adapter: Adapter, options: LiveTransportOptions): Transport;
export function liveAudioDelivery(adapter: Adapter): 'stream' | 'pcm';
export function createDemoTransport(adapterId: string, options?: { language?: string; voice?: Map<string, Float32Array> | null }): Transport;
export function loadDemoVoice(language?: string, options?: { assetBaseUrl?: string }): Promise<Map<string, Float32Array>>;
export function createMetrics(): Metrics;
export function createSampleTools(options?: { now?(): Date; random?(): number }): SampleTool[];
export function createSessionRecorder(options: {
  id?: string;
  startedAt: string;
  connectionMode: 'live' | 'mock';
  platformId: string;
  adapterId: string;
  settings: Settings;
  tools?: SessionTool[];
}): {
  recordEvent(event: SessionEvent, summary: MetricsSummary): void;
  recordApproval(callId: string, approval: { by: 'voice' | 'button'; decision: 'once' | 'session' | 'deny' | 'none'; words?: string }): void;
  recordRaw(entry: RawEntry): void;
  isEmpty(): boolean;
  finish(result: { summary: MetricsSummary; cost: number | null; costParts?: CostPart[] }): Record<string, unknown>;
};
