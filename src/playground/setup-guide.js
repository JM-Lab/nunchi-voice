import { renderSetupGuide } from '../ui/setup-guide-panel.js';

const REGISTRY_PROBLEMS = { NOT_LISTED: 'notListed', RETIRED: 'retired', NO_ADDRESS: 'noAddress' };
const SETTLED_STATES = ['ready', 'notListed', 'retired', 'noAddress', 'turnedOff'];

export function createSetupGuide({ container, translate, link, servers: serverScreen, usesRegistry, registryUrl, situation, actions, onLeave }) {
  const servers = (link?.servers ?? []).map((server) => ({ ...server, name: '', headerNames: [], problem: null, isConnecting: false }));
  let isOpen = link !== null;
  const registered = new Map();

  function stateOf(server) {
    if (!serverScreen || (server.registryName && !usesRegistry)) return 'turnedOff';
    if (server.isConnecting) return 'connecting';
    if (server.problem) return server.problem;
    if (!server.url) return 'looking';
    const { phase = 'idle' } = serverScreen.find(server.url) ?? {};
    return phase === 'idle' ? 'ask' : phase;
  }

  function describe(server) {
    const source = server.url ? serverScreen?.find(server.url) : null;
    return {
      state: stateOf(server),
      name: server.name || server.registryName || new URL(server.url).host,
      url: server.url ?? '',
      headerNames: server.headerNames,
      detail: source?.detail ?? '',
      toolCount: source?.toolCount ?? 0,
      onConnect: () => connect(server),
      onLookUp: () => lookUp(server),
      onOpen: () => actions.openServer(serverScreen.find(server.url)?.id ?? server.url),
    };
  }

  function render() {
    const now = situation();
    container.hidden = !isOpen || !now.canSetUp;
    if (container.hidden) {
      container.replaceChildren();
      return;
    }
    const shownServers = servers.map(describe);
    renderSetupGuide(container, {
      translate,
      modelLine: now.modelLine,
      missingModel: now.missingModel,
      platform: now.platform,
      keyState: now.keyState,
      servers: shownServers,
      canStart: now.keyState === 'ready',
      isReady: now.keyState === 'ready' && shownServers.every(({ state }) => SETTLED_STATES.includes(state)),
      onKey: actions.askForKey,
      onStart: actions.start,
      onClose: () => {
        leave();
        actions.closed();
      },
    });
  }

  async function lookUp(server) {
    server.problem = null;
    render();
    try {
      const { name, url, headerNames } = await serverScreen.findInRegistry(server.registryName, { registryUrl });
      Object.assign(server, { name, url, headerNames });
      registered.set(url, server.registryName);
    } catch (error) {
      server.problem = REGISTRY_PROBLEMS[error.code] ?? 'noRegistry';
    }
    render();
  }

  async function connect(server) {
    Object.assign(server, { problem: null, isConnecting: true });
    render();
    let isHere = false;
    try {
      isHere = await serverScreen.connect(server.url);
    } catch {
      server.problem = 'notLoaded';
    }
    server.isConnecting = false;
    render();
    if (!isHere && !server.problem) actions.openServer(server.url);
  }

  function leave() {
    if (!isOpen) return;
    isOpen = false;
    onLeave();
    render();
  }

  for (const server of servers) if (stateOf(server) === 'looking') lookUp(server);

  return {
    render,
    leave,
    isShown: () => isOpen && situation().canSetUp,
    registryNameOf: (url) => registered.get(url) ?? null,
  };
}
