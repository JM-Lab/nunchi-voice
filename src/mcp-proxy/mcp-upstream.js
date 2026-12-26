import { readTools } from './tools.js';
import { codedError } from './values.js';

const PHASES = { idle: 'idle', connecting: 'connecting', connected: 'ready', failed: 'failed' };
const NO_LIMIT = 0;
const isHttpsAddress = (candidate) => typeof candidate === 'string' && candidate.startsWith('https://');

export function createMcpUpstream({ address, name = '', icon = '' }) {
  let owner = null;
  let request = null;
  let server = {};
  let tools = [];

  function state() {
    const phase = PHASES[server.state] ?? 'idle';
    const needsSignIn = server.needAuth === true;
    return {
      phase: phase === 'failed' && needsSignIn ? 'needsSignIn' : phase,
      detail: typeof server.error === 'string' ? server.error : '',
      needsSignIn,
      asking: Number(server.asking) || 0,
    };
  }

  function read(seenServer) {
    server = seenServer;
    if (server.state === 'connected') tools = readTools(server.tools);
  }

  function attach(newOwner, sendRequest, seenServer) {
    owner = newOwner;
    request = sendRequest;
    read(seenServer);
  }

  function detach() {
    owner = null;
    request = null;
    server = {};
  }

  async function call(toolName, args, { signal, onTrace }) {
    if (!request) throw codedError('NOT_CONNECTED', 'Not connected');
    return request('tools/call', { name: toolName, arguments: args }, { signal, timeout: NO_LIMIT, onTrace });
  }

  return {
    kind: 'mcp',
    label: () => server.name || name || new URL(address).host,
    icon: () => [server.icon, icon].find(isHttpsAddress) ?? '',
    state,
    tools: () => tools,
    call,
    read,
    attach,
    detach,
    owner: () => owner,
  };
}
