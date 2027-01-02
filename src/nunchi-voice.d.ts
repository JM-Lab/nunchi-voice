import type { Credential, CredentialRequest, GivenPrices } from './engine.js';
import type { GivenServer, PageTool, ProxySetup, ProxySetupInput } from './mcp-proxy.js';

export type { Credential, CredentialRequest, GivenPrices };

export interface CommonSettings {
  instructions?: string;
  language?: string;
  prefixPaddingMs?: number | null;
  silenceDurationMs?: number | null;
}

export interface SettingsSnapshot {
  platformId: string;
  adapterId: string;
  model: string;
  common: CommonSettings;
  engines: Record<string, Record<string, unknown>>;
  settings: Record<string, unknown>;
  microphone: Record<string, unknown>;
}

export type SettingsInput = Partial<SettingsSnapshot>;

export interface Preset extends SettingsInput {
  id?: string;
  name: string;
}

export interface NamedSettings extends SettingsSnapshot {
  name: string;
}

export interface SavedPreset extends NamedSettings {
  keepsModel?: boolean;
}

export type CredentialSource = string | Credential | null | ((request: CredentialRequest) => string | Credential | null | Promise<string | Credential | null>);

export interface FieldOverride {
  options?: unknown[];
  default?: unknown;
  min?: number;
  max?: number;
  step?: number;
  hidden?: boolean;
  locked?: boolean;
}

export interface Catalog {
  platforms?: string[];
  models?: Record<string, Array<string | { id: string; adapterId: string }>>;
  prices?: Record<string, Record<string, number>>;
  pricesDate?: string;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface SetupLink {
  model?: string | null;
  servers?: Array<{ registryName: string } | { url: string }>;
}

export interface PlaygroundOptions {
  language?: string | null;
  strings?: Record<string, Record<string, string>>;
  theme?: 'light' | 'dark' | null;
  storagePrefix?: string;
  assetBaseUrl?: string;
  localStorage?: StorageLike;
  sessionStorage?: StorageLike;
  indexedDB?: IDBFactory | null;
  credentials?: Record<string, CredentialSource>;
  catalog?: Catalog;
  fields?: Record<string, Record<string, FieldOverride>>;
  initial?: SettingsInput | null;
  setupLink?: SetupLink | null;
  sharePageUrl?: string | null;
  presets?: Preset[];
  features?: {
    keyInput?: boolean;
    demo?: boolean;
    history?: boolean;
    about?: boolean;
    comparison?: boolean;
    usage?: boolean;
    dictation?: boolean;
    defaultPresets?: boolean;
    tools?: boolean;
    sampleTools?: boolean;
    mcpServers?: boolean;
    mcpRegistry?: boolean;
  };
  tools?: Array<PageTool & Required<Pick<PageTool, 'run'>>>;
  mcpServers?: GivenServer[];
  mcpRegistryUrl?: string | null;
  mcpOAuth?: { clientName?: string; clientMetadataUrl?: string } | null;
  toolSetup?: ProxySetupInput | null;
  onLanguageChange?: (language: string) => void;
  onToolSetupChange?: (toolSetup: ProxySetup) => void;
  onSettingsChange?: (snapshot: SettingsSnapshot) => void;
  onSavePreset?: (snapshot: SavedPreset) => void;
  onDeletePreset?: (preset: { id: string; name: string }) => void;
  onSessionEnd?: (record: Record<string, unknown>) => void;
}

export interface Playground {
  destroy(): void;
  getSettings(): SettingsSnapshot;
  applySettings(snapshot: SettingsInput): boolean;
  openRecord(recordId: string): Promise<boolean>;
  setLanguage(language: string): boolean;
  setPresets(presets: Preset[]): void;
  setPrices(given: GivenPrices | null): string[];
  getToolSetup(): ProxySetup | null;
  applyToolSetup(toolSetup: ProxySetupInput): void;
}

export function readSetupLink(query: string | URLSearchParams): SetupLink | null;
export function mountPlayground(element: HTMLElement, options?: PlaygroundOptions): Playground;
