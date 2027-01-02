export type ToolMode = 'auto' | 'ask' | 'off';
export type SourceApproval = 'hint' | 'ask' | 'auto';
export type SourcePhase = 'idle' | 'connecting' | 'needsSignIn' | 'ready' | 'failed';
export type ApprovalDecision = 'once' | 'session' | 'later' | 'laterClearly' | 'laterOnScreen' | 'deny';
export type CallState = 'waiting' | 'running' | 'done' | 'failed' | 'declined' | 'cancelled' | 'asked';

export interface ToolAnnotations {
  readOnlyHint?: boolean;
  destructiveHint?: boolean;
  idempotentHint?: boolean;
  openWorldHint?: boolean;
}

export interface McpTool {
  name: string;
  title?: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations: ToolAnnotations;
}

export interface OfferedTool extends McpTool {
  sourceId: string;
}

export interface PageTool {
  name: string;
  title?: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
  annotations?: ToolAnnotations;
  approval?: 'auto' | 'ask';
  run?(args: Record<string, unknown>, options: { signal: AbortSignal }): unknown;
}

export interface ToolEntry {
  sourceId: string;
  sentName: string;
  mode: ToolMode;
  chosenMode: ToolMode | null;
  defaultMode: 'auto' | 'ask';
  isOffered: boolean;
  isAvailable: boolean;
  isManual: boolean;
  tool: McpTool;
}

export interface ToolSource {
  id: string;
  kind: 'mcp' | 'local';
  label: string;
  url?: string;
  alias?: string;
  icon?: string;
  enabled: boolean;
  approval: SourceApproval;
  phase: SourcePhase;
  detail: string;
  needsSignIn: boolean;
  asking: number;
  toolCount: number;
  offeredCount: number;
}

export interface ToolCall {
  callId: string;
  name: string;
  sourceId: string | null;
  toolName: string | null;
  args: Record<string, unknown>;
  state: CallState;
  waitingFor: 'approval' | 'answer' | null;
  receivedAt: number;
  waitedMs: number;
  durationMs: number;
  output?: unknown;
  isError?: boolean;
  reason?: 'unknownTool' | 'notConnected' | 'declined' | 'noAnswer' | 'timedOut' | 'cancelled' | 'toolError' | 'failed' | null;
  mayHaveRun?: boolean;
  trace?: CallTrace;
}

export interface CallTrace {
  readonly events: unknown[];
}

export interface CallOutcome {
  output: unknown;
  isError: boolean;
  durationMs: number;
  state: 'done' | 'failed' | 'declined' | 'cancelled' | 'asked';
}

export interface ProxySetup {
  servers: Array<{ url: string; alias: string; isGiven?: true; enabled: boolean; approval: SourceApproval; tools: Record<string, ToolMode> }>;
  local: Record<string, { enabled: boolean; approval: SourceApproval; tools: Record<string, ToolMode> }>;
  callTimeoutMs: number | null;
}

export type ProxySetupInput = {
  servers?: Array<{ url: string; alias?: string; isGiven?: boolean; enabled?: boolean; approval?: SourceApproval; tools?: Record<string, ToolMode> }>;
  local?: Record<string, { enabled?: boolean; approval?: SourceApproval; tools?: Record<string, ToolMode> }>;
  callTimeoutMs?: number | null;
};

export interface GivenServer {
  url: string;
  name?: string;
  desc?: string;
  icon?: string;
  headers?: Record<string, string>;
  timeouts?: { connect?: number; request?: number; total?: number };
}

export interface McpProxyOptions {
  setup?: ProxySetupInput;
  servers?: GivenServer[];
  acceptsServers?: boolean;
  tools?: PageTool[];
  approve?(call: ToolCall, entry: ToolEntry): ApprovalDecision | Promise<ApprovalDecision>;
  answer?(call: ToolCall, entry: ToolEntry): unknown;
  loadInspector?(): Promise<unknown>;
  callTimeoutMs?: number;
  waitTimeoutMs?: number;
  resultLimit?: number;
  nameRule?: { maxLength: number; forbidden: RegExp };
  clientInfo?: { name: string; version: string };
  clock?: { now(): number; setTimeout(callback: () => void, delayMs: number): unknown; clearTimeout(timerId: unknown): void };
}

export interface ServerScreenOptions {
  theme?: 'light' | 'dark';
  stylesheetUrl?: string;
  [inspectorOption: string]: unknown;
}

export interface ServerScreen {
  open(sourceIdOrUrl: string, where?: { tab?: 'tools' | 'prompts' | 'resources' | 'debug'; item?: string; values?: Record<string, unknown> }): boolean;
  connect(url: string): Promise<void>;
  setTheme(theme?: 'light' | 'dark'): void;
  setLanguage(language: string, words?: Record<string, string>): void;
  destroy(): void;
}

export interface McpProxy {
  mountServers(element: HTMLElement, options?: ServerScreenOptions): Promise<ServerScreen>;
  connect(server: { url: string; headers?: Record<string, string>; name?: string; alias?: string }): Promise<ToolSource>;
  connectSaved(): Promise<ToolSource[]>;
  findServer(url: string): ToolSource | null;
  findInRegistry(name: string, options?: { registryUrl?: string | null }): Promise<{ name: string; url: string; headerNames: string[] }>;
  addTools(id: string, tools: PageTool[], options?: { label?: string; approval?: SourceApproval; enabled?: boolean }): void;
  removeSource(id: string): boolean;
  ready(options?: { timeoutMs?: number }): Promise<{ ready: string[]; missing: string[] }>;
  tools(): OfferedTool[];
  call(name: string, args?: Record<string, unknown>, options?: { callId?: string; signal?: AbortSignal }): Promise<CallOutcome>;
  cancel(callId: string): boolean;
  endSession(): void;
  sources(): ToolSource[];
  entries(): ToolEntry[];
  calls(): ToolCall[];
  showTrace(element: HTMLElement, trace: CallTrace, options?: { language?: string }): Promise<{ setLanguage(language: string): void; destroy(): void }>;
  setSource(id: string, changes: { alias?: string; approval?: SourceApproval; enabled?: boolean }): boolean;
  setToolMode(sourceId: string, toolName: string, mode: ToolMode | null): boolean;
  setCallTimeout(callTimeoutMs: number | null): void;
  getSetup(): ProxySetup;
  applySetup(setup: ProxySetupInput): void;
  on(eventName: 'change', listener: () => void): () => void;
  on(eventName: 'call', listener: (call: ToolCall) => void): () => void;
  on(eventName: 'ask', listener: (question: { sourceId: string; asking: number }) => void): () => void;
  destroy(): void;
}

export function createMcpProxy(options?: McpProxyOptions): McpProxy;
