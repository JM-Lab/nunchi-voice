import { safeAddress } from './address.js';
import { aliasFromAddress, cleanAlias, freeAlias } from './names.js';
import { SOURCE_APPROVALS, TOOL_MODES } from './policy.js';
import { isPlainObject } from './values.js';

const MIN_CALL_TIMEOUT_MS = 1000;
const MAX_CALL_TIMEOUT_MS = 600_000;

export function readCallTimeout(candidate) {
  if (!Number.isFinite(candidate)) return null;
  return Math.min(MAX_CALL_TIMEOUT_MS, Math.max(MIN_CALL_TIMEOUT_MS, Math.round(candidate)));
}

function readToolModes(candidate) {
  const modes = Object.entries(isPlainObject(candidate) ? candidate : {});
  return new Map(modes.filter(([, mode]) => TOOL_MODES.includes(mode)));
}

function readSettings(candidate, defaultApproval) {
  const given = isPlainObject(candidate) ? candidate : {};
  return {
    enabled: given.enabled !== false,
    approval: SOURCE_APPROVALS.includes(given.approval) ? given.approval : defaultApproval,
    toolModes: readToolModes(given.tools),
  };
}

export function newServerSettings(address, alias, takenAliases) {
  return { ...readSettings({}, 'hint'), alias: freeAlias(cleanAlias(alias) || aliasFromAddress(address), takenAliases) };
}

export function newLocalSettings({ approval, enabled } = {}) {
  return readSettings({ approval, enabled }, 'auto');
}

export function readSetup(candidate, { givenServers = new Map(), acceptsServers = true } = {}) {
  const given = isPlainObject(candidate) ? candidate : {};
  const servers = new Map();
  const takenAliases = new Set();
  for (const server of Array.isArray(given.servers) ? given.servers : []) {
    const address = safeAddress(server?.url);
    if (!address || servers.has(address)) continue;
    if (!givenServers.has(address) && (server.isGiven === true || !acceptsServers)) continue;
    const alias = freeAlias(cleanAlias(server.alias) || aliasFromAddress(address), takenAliases);
    takenAliases.add(alias);
    servers.set(address, { ...readSettings(server, 'hint'), alias });
  }
  for (const [address, { name }] of givenServers) {
    if (servers.has(address)) continue;
    const settings = newServerSettings(address, name, takenAliases);
    takenAliases.add(settings.alias);
    servers.set(address, settings);
  }
  const local = new Map(Object.entries(isPlainObject(given.local) ? given.local : {}).map(([id, settings]) => [id, readSettings(settings, 'auto')]));
  return { servers, local, callTimeoutMs: readCallTimeout(given.callTimeoutMs) };
}

function writeSettings({ enabled, approval, toolModes }) {
  return { enabled, approval, tools: Object.fromEntries(toolModes) };
}

export function writeSetup({ servers, givenServers = new Map(), local, callTimeoutMs }) {
  return {
    servers: [...servers].map(([url, settings]) => ({
      url,
      alias: settings.alias,
      ...(givenServers.has(url) ? { isGiven: true } : {}),
      ...writeSettings(settings),
    })),
    local: Object.fromEntries([...local].map(([id, settings]) => [id, writeSettings(settings)])),
    callTimeoutMs,
  };
}
