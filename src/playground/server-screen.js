const CONNECT_TIMEOUT_MS = 5000;

export function createServerScreen({ proxy, element, options, speech, theme }) {
  let mounting = null;
  let shownTheme = theme;

  function mounted() {
    mounting ??= proxy.mountServers(element, { ...options, ...speech(), theme: shownTheme }).catch((error) => {
      mounting = null;
      throw error;
    });
    return mounting;
  }

  function servers() {
    return proxy.sources().filter((source) => source.kind === 'mcp' && source.enabled);
  }

  function isWaiting() {
    return servers().some((server) => ['idle', 'failed', 'connecting'].includes(server.phase));
  }

  async function connectSaved() {
    await mounted();
    proxy.connectSaved().catch(() => {});
    await proxy.ready({ timeoutMs: CONNECT_TIMEOUT_MS });
    return servers()
      .filter((server) => server.phase !== 'ready')
      .map((server) => server.label);
  }

  async function open(sourceId = null, place = undefined) {
    const screen = await mounted();
    if (sourceId) screen.open(sourceId, place);
  }

  async function connect(url) {
    const screen = await mounted();
    await screen.connect(url);
    const server = proxy.findServer(url);
    if (server && !server.enabled) proxy.setSource(server.id, { enabled: true });
    return Boolean(server);
  }

  async function finishSignIn() {
    await mounted();
    return proxy.sources().find((source) => source.phase === 'connecting') ?? null;
  }

  async function setTheme(newTheme) {
    shownTheme = newTheme;
    if (mounting) (await mounting).setTheme(newTheme);
  }

  async function respeak() {
    const screen = await mounting?.catch(() => null);
    const { lang, ui } = speech();
    screen?.setLanguage(lang, ui);
  }

  return {
    open,
    connect,
    find: proxy.findServer,
    findInRegistry: proxy.findInRegistry,
    isWaiting,
    connectSaved,
    finishSignIn,
    setTheme,
    respeak,
    isMounted: () => mounting !== null,
  };
}
