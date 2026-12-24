import type { WaveformView } from './audio.js';
import type { RawEntry, Session } from './engine.js';

export interface PartOptions {
  language?: string | null;
  strings?: Record<string, Record<string, string>>;
  theme?: 'light' | 'dark' | null;
  assetBaseUrl?: string;
}

export interface ConversationOptions extends PartOptions {
  hint?: string;
  textInput?: boolean;
  onSendText?(text: string): boolean;
  onVoiceMode?(): void;
}

export interface ConversationPart {
  connect(session: Session, options?: { textInput?: boolean }): void;
  setHint(text: string): void;
  showNotice(text: string): void;
  reset(): void;
  destroy(): void;
}

export interface EventLogPart {
  connect(session: Session): void;
  append(entry: RawEntry): void;
  reset(): void;
  destroy(): void;
}

export interface MetricsPart {
  connect(session: Session): void;
  destroy(): void;
}

export interface WaveformPart extends WaveformView {
  destroy(): void;
}

export function mountConversation(element: HTMLElement, options?: ConversationOptions): ConversationPart;
export function mountEventLog(element: HTMLElement, options?: PartOptions): EventLogPart;
export function mountMetrics(element: HTMLElement, options?: PartOptions & { pricesDate?: string }): MetricsPart;
export function mountWaveform(element: HTMLElement, options?: PartOptions & { kind?: 'model' | 'microphone' }): WaveformPart;
