import { hidesQuery, numberedAddress, safeAddress } from './address.js';
import { createCalls } from './calls.js';
import { createConnection } from './connection.js';
import { readGivenServers } from './given-servers.js';
import { drawTrace, loadFromInspector, mountInspector } from './inspector.js';
import { createLocalUpstream } from './local-upstream.js';
import { createMcpUpstream } from './mcp-upstream.js';
import { DEFAULT_NAME_RULE, assignSentNames, cleanAlias, describeRenamed, freeAlias } from './names.js';
import { SOURCE_APPROVALS, TOOL_MODES, createAllowances, defaultModeOf } from './policy.js';
import { findInRegistry } from './registry.js';
import { newLocalSettings, newServerSettings, readCallTimeout, readSetup, writeSetup } from './setup.js';
import { codedError, jsonCopy } from './values.js';

const DEFAULT_CALL_TIMEOUT_MS = 20_000;
const DEFAULT_WAIT_TIMEOUT_MS = 60_000;
const DEFAULT_READY_TIMEOUT_MS = 3000;
const DEFAULT_RESULT_LIMIT = 16_000;
const PAGE_TOOLS_ID = 'page';
const SERVER_ID_PREFIX = 'mcp:';
const EVENT_NAMES = ['change', 'call', 'ask'];
const SYSTEM_CLOCK = {
  now: () => performance.now(),
  setTimeout: (callback, delayMs) => globalThis.setTimeout(callback, delayMs),
  clearTimeout: (timerId) => globalThis.clearTimeout(timerId),
};

export function createMcpProxy({
  setup,
  tools: pageTools,
  servers: serverCandidates,
  acceptsServers = true,
  approve,
  answer,
  loadInspector,
  callTimeoutMs,
  waitTimeoutMs = DEFAULT_WAIT_TIMEOUT_MS,
  resultLimit = DEFAULT_RESULT_LIMIT,
  nameRule = DEFAULT_NAME_RULE,
  clientInfo,
  clock = SYSTEM_CLOCK,
} = {}) {
  const givenServers = readGivenServers(serverCandidates);
  const sources = new Map();
  const listeners = new Map(EVENT_NAMES.map((eventName) => [eventName, new Set()]));
  const allowances = createAllowances();
  const givenCallTimeoutMs = readCallTimeout(callTimeoutMs) ?? DEFAULT_CALL_TIMEOUT_MS;
  let localSettings = new Map();
  let chosenCallTimeoutMs = null;
  let entries = [];
  let inspector = null;
  let isMounting = false;
  let isDestroyed = false;

  const calls = createCalls({
    clock,
    allowances,
    approve,
    answer,
    findEntry: (sentName) => entries.find((entry) => entry.sentName === sentName && isOffered(entry)) ?? null,
    describeEntry,
    limits: () => ({ callTimeoutMs: chosenCallTimeoutMs ?? givenCallTimeoutMs, waitTimeoutMs, resultLimit }),
    onChange: (record) => emit('call', record),
  });

  function emit(eventName, payload) {
    for (const listener of [...listeners.get(eventName)]) listener(payload);
  }

  function on(eventName, listener) {
    if (!listeners.has(eventName)) throw codedError('NO_EVENT', `There is no "${eventName}" event.`);
    listeners.get(eventName).add(listener);
    return () => listeners.get(eventName).delete(listener);
  }

  function isOffered(entry) {
    return entry.isEnabled && entry.mode !== 'off';
  }

  function entriesOf({ id, upstream, settings }) {
    const isAvailable = upstream.state().phase === 'ready';
    return upstream.tools().map(({ run, approval: toolApproval, ...tool }) => {
      const chosenMode = settings.toolModes.get(tool.name) ?? null;
      const defaultMode = defaultModeOf({ tool, toolApproval, sourceApproval: settings.approval });
      return {
        sourceId: id,
        upstream,
        tool,
        alias: settings.alias ?? '',
        toolName: tool.name,
        mode: chosenMode ?? defaultMode,
        chosenMode,
        defaultMode,
        isEnabled: settings.enabled,
        isAvailable,
        isManual: run === null,
      };
    });
  }

  function changed() {
    const found = [...sources.values()].flatMap(entriesOf);
    const sentNames = assignSentNames(found, nameRule);
    entries = found.map((entry, index) => ({ ...entry, sentName: sentNames[index] }));
    emit('change');
  }

  function describeEntry(entry) {
    const { sourceId, sentName, mode, chosenMode, defaultMode, isAvailable, isManual, tool } = entry;
    return { sourceId, sentName, mode, chosenMode, defaultMode, isOffered: isOffered(entry), isAvailable, isManual, tool: jsonCopy(tool, {}) };
  }

  function describeSource(source) {
    const { id, address, upstream, settings } = source;
    const offered = entries.filter((entry) => entry.sourceId === id && isOffered(entry) && entry.isAvailable);
    return {
      id,
      kind: upstream.kind,
      label: upstream.label(),
      ...(address ? { url: address, alias: settings.alias } : {}),
      ...(upstream.icon?.() ? { icon: upstream.icon() } : {}),
      enabled: settings.enabled,
      approval: settings.approval,
      ...upstream.state(),
      toolCount: upstream.tools().length,
      offeredCount: offered.length,
    };
  }

  function serverSources() {
    return [...sources.values()].filter((source) => source.upstream.kind === 'mcp');
  }

  function takenAliases(exceptId = null) {
    return new Set(
      serverSources()
        .filter((source) => source.id !== exceptId)
        .map((source) => source.settings.alias),
    );
  }

  function addServerSource(address, { settings = null, alias = '' } = {}) {
    const id = `${SERVER_ID_PREFIX}${address}`;
    const source = {
      id,
      address,
      key: null,
      isSaved: settings !== null,
      settings: settings ?? newServerSettings(address, alias, takenAliases()),
      upstream: createMcpUpstream({ address, name: givenServers.get(address)?.name, icon: givenServers.get(address)?.icon }),
    };
    sources.set(id, source);
    return source;
  }

  function sourceForServer(server) {
    const known = serverSources().find((source) => source.key === server.key && source.upstream.owner() === inspector);
    if (known) return known;
    const address = safeAddress(server.url);
    if (!address) return null;
    let freeAddress = address;
    for (let i = 2; sources.get(`${SERVER_ID_PREFIX}${freeAddress}`)?.upstream.owner(); i += 1) freeAddress = numberedAddress(address, i);
    const saved = sources.get(`${SERVER_ID_PREFIX}${freeAddress}`);
    if (!saved && (server.state === 'idle' || !acceptsServers)) return null;
    const source = saved ?? addServerSource(freeAddress);
    const { request } = inspector;
    source.key = server.key;
    source.upstream.attach(inspector, (...args) => request(server.key, ...args), server);
    return source;
  }

  function readServer(source, server) {
    const askingBefore = source.upstream.state().asking;
    source.upstream.read(server);
    const { phase, asking } = source.upstream.state();
    if (phase === 'ready') source.isSaved = true;
    return asking > askingBefore ? { sourceId: source.id, asking } : null;
  }

  function readServers() {
    if (!inspector) return;
    const servers = inspector.servers();
    const questions = [];
    const listedIds = new Set();
    for (const server of servers) {
      const source = sourceForServer(server);
      if (!source) continue;
      listedIds.add(source.id);
      questions.push(readServer(source, server));
    }
    for (const source of serverSources()) {
      if (source.upstream.owner() === inspector && !listedIds.has(source.id)) sources.delete(source.id);
    }
    changed();
    for (const question of questions.filter(Boolean)) emit('ask', question);
  }

  function leaveInspector() {
    const left = inspector;
    if (!left) return;
    inspector = null;
    left.destroy();
    for (const source of serverSources()) {
      if (source.upstream.owner() !== left) continue;
      source.upstream.detach();
      source.key = null;
      if (!source.isSaved) sources.delete(source.id);
    }
    changed();
  }

  async function mountServers(element, { theme, stylesheetUrl, ...options } = {}) {
    if (inspector || isMounting) throw codedError('ALREADY_MOUNTED', 'The server screen is already on the page.');
    isMounting = true;
    try {
      const mount = await loadFromInspector(loadInspector, 'mount');
      if (isDestroyed) throw codedError('DESTROYED', 'The proxy was destroyed.');
      inspector = mountInspector({
        mount,
        element,
        theme,
        stylesheetUrl,
        options: { ...(clientInfo ? { clientInfo } : {}), ...(givenServers.size ? { servers: [...givenServers.values()] } : {}), ...options },
        onChange: readServers,
      });
    } finally {
      isMounting = false;
    }
    const mounted = inspector;
    readServers();
    return {
      open: (sourceId, where) => mounted.open(sources.get(sourceId)?.key ?? sourceId, where),
      connect: async (url) => {
        await mounted.connect(url);
        readServers();
      },
      setTheme: mounted.setTheme,
      setLanguage: mounted.setLanguage,
      destroy: () => inspector === mounted && leaveInspector(),
    };
  }

  async function connect({ url, headers, name, alias } = {}) {
    const address = safeAddress(url);
    if (!address) throw codedError('BAD_ADDRESS', 'An MCP server needs an http or https address.');
    const Conn = await loadFromInspector(loadInspector, 'Conn');
    if (isDestroyed) throw codedError('DESTROYED', 'The proxy was destroyed.');
    const id = `${SERVER_ID_PREFIX}${address}`;
    const known = sources.get(id);
    if (known?.upstream.owner()) throw codedError('ALREADY_CONNECTED', 'This server is already here. Remove it first.');
    const source = known ?? addServerSource(address, { alias });
    const connection = createConnection({
      Conn,
      url,
      name: name ?? new URL(url).host,
      headers,
      clientInfo,
      onChange: () => {
        if (source.upstream.owner() !== connection) return;
        readServer(source, connection.seen());
        changed();
      },
    });
    source.upstream.attach(connection, connection.request, connection.seen());
    await connection.connect();
    return describeSource(source);
  }

  async function connectSaved() {
    const waiting = serverSources().filter((source) => source.isSaved && source.settings.enabled && ['idle', 'failed'].includes(source.upstream.state().phase));
    if (waiting.length && !inspector) throw codedError('NOT_MOUNTED', 'Call mountServers first: the server screen holds the saved servers.');
    const targets = waiting.map((source) => source.key ?? (hidesQuery(source.address) ? null : source.address)).filter(Boolean);
    const connecting = targets.map((target) => inspector.connect(target).catch(() => {}));
    readServers();
    await Promise.all(connecting);
    readServers();
    return listSources();
  }

  function findServer(url) {
    const source = sources.get(`${SERVER_ID_PREFIX}${safeAddress(url)}`);
    return source ? describeSource(source) : null;
  }

  function addTools(id, tools, { label = id, approval, enabled } = {}) {
    if (typeof id !== 'string' || !id || id.startsWith(SERVER_ID_PREFIX)) throw codedError('BAD_ID', 'Page tools need an id of their own.');
    const newSettings = () => newLocalSettings({ approval, enabled });
    if (!localSettings.has(id)) localSettings.set(id, newSettings());
    sources.set(id, { id, newSettings, settings: localSettings.get(id), upstream: createLocalUpstream({ label, tools }) });
    changed();
  }

  function removeSource(id) {
    const source = sources.get(id);
    if (!source || givenServers.has(source.address)) return false;
    const owner = source.upstream.owner?.();
    if (owner && owner === inspector) return false;
    sources.delete(id);
    owner?.close();
    changed();
    return true;
  }

  function ready({ timeoutMs = DEFAULT_READY_TIMEOUT_MS } = {}) {
    const enabledSources = () => [...sources.values()].filter((source) => source.settings.enabled);
    const phaseOf = (source) => source.upstream.state().phase;
    const isSettled = () => enabledSources().every((source) => phaseOf(source) !== 'connecting');
    const summary = () => ({
      ready: enabledSources()
        .filter((source) => phaseOf(source) === 'ready')
        .map((source) => source.id),
      missing: enabledSources()
        .filter((source) => !['ready', 'idle'].includes(phaseOf(source)))
        .map((source) => source.id),
    });
    if (isSettled()) return Promise.resolve(summary());
    return new Promise((resolve) => {
      const finish = () => {
        clock.clearTimeout(timerId);
        stopListening();
        resolve(summary());
      };
      const stopListening = on('change', () => isSettled() && finish());
      const timerId = clock.setTimeout(finish, timeoutMs);
    });
  }

  function listTools() {
    return entries
      .filter((entry) => isOffered(entry) && entry.isAvailable)
      .map((entry) => ({
        ...jsonCopy(entry.tool, {}),
        name: entry.sentName,
        description: describeRenamed(entry),
        sourceId: entry.sourceId,
      }));
  }

  function listSources() {
    return [...sources.values()].map(describeSource);
  }

  function setSource(id, { alias, approval, enabled } = {}) {
    const source = sources.get(id);
    if (!source) return false;
    const { settings } = source;
    if (typeof enabled === 'boolean') settings.enabled = enabled;
    if (SOURCE_APPROVALS.includes(approval)) settings.approval = approval;
    if (source.address && cleanAlias(alias)) settings.alias = freeAlias(cleanAlias(alias), takenAliases(id));
    source.isSaved = true;
    changed();
    return true;
  }

  function setToolMode(sourceId, toolName, mode) {
    const source = sources.get(sourceId);
    if (!source || (mode !== null && !TOOL_MODES.includes(mode))) return false;
    if (mode === null) source.settings.toolModes.delete(toolName);
    else source.settings.toolModes.set(toolName, mode);
    source.isSaved = true;
    changed();
    return true;
  }

  function setCallTimeout(newCallTimeoutMs) {
    chosenCallTimeoutMs = readCallTimeout(newCallTimeoutMs);
    changed();
  }

  function getSetup() {
    const servers = new Map(
      serverSources()
        .filter((source) => source.isSaved)
        .map((source) => [source.address, source.settings]),
    );
    return writeSetup({ servers, givenServers, local: localSettings, callTimeoutMs: chosenCallTimeoutMs });
  }

  function takeSetup(newSetup) {
    const { servers, local, callTimeoutMs: newCallTimeoutMs } = readSetup(newSetup, { givenServers, acceptsServers });
    chosenCallTimeoutMs = newCallTimeoutMs;
    const unsaved = [];
    for (const source of serverSources()) {
      if (servers.has(source.address)) continue;
      if (source.upstream.owner()) unsaved.push(source);
      else sources.delete(source.id);
    }
    const aliases = new Set([...servers.values()].map((settings) => settings.alias));
    for (const source of unsaved) {
      source.settings = newServerSettings(source.address, source.settings.alias, aliases);
      aliases.add(source.settings.alias);
    }
    for (const [address, settings] of servers) {
      const known = sources.get(`${SERVER_ID_PREFIX}${address}`);
      if (known) Object.assign(known, { settings, isSaved: true });
      else addServerSource(address, { settings });
    }
    localSettings = local;
    for (const source of sources.values()) {
      if (source.address) continue;
      if (!local.has(source.id)) local.set(source.id, source.newSettings());
      source.settings = local.get(source.id);
    }
  }

  function applySetup(newSetup) {
    takeSetup(newSetup);
    changed();
  }

  function destroy() {
    if (isDestroyed) return;
    isDestroyed = true;
    for (const eventListeners of listeners.values()) eventListeners.clear();
    calls.endSession();
    leaveInspector();
    for (const source of serverSources()) source.upstream.owner()?.close();
    sources.clear();
    entries = [];
  }

  takeSetup(setup);
  if (pageTools) addTools(PAGE_TOOLS_ID, pageTools);
  else changed();

  return {
    mountServers,
    connect,
    connectSaved,
    findServer,
    findInRegistry: (name, { registryUrl } = {}) => findInRegistry({ loadInspector, name, registryUrl }),
    addTools,
    removeSource,
    ready,
    tools: listTools,
    call: calls.call,
    cancel: calls.cancel,
    endSession: calls.endSession,
    sources: listSources,
    entries: () => entries.map(describeEntry),
    calls: calls.list,
    showTrace: (element, trace, { language = 'en' } = {}) => drawTrace({ loadInspector, element, trace, language }),
    setSource,
    setToolMode,
    setCallTimeout,
    getSetup,
    applySetup,
    on,
    destroy,
  };
}
