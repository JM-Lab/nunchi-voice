function createFakeServer(details) {
  return { key: details.url, name: 'Fake', url: '', state: 'idle', open: false, needAuth: false, error: '', asking: 0, tools: [], ...details };
}

export function createFakeInspector(serverDetails = []) {
  const servers = serverDetails.map(createFakeServer);
  const requests = [];
  const mounted = { options: null, destroyed: false, opened: [], connected: [], traces: [], languages: [] };
  let root = null;
  let connectedState = 'connected';
  let answerRequest = async (toolName, args) => ({ content: [{ type: 'text', text: `${toolName} ${JSON.stringify(args)}` }] });

  const find = (keyOrAddress) => servers.find((server) => server.key === keyOrAddress || server.url === keyOrAddress);
  const tell = () => root?.dispatchEvent(new Event('mcpi:change'));

  function change(key, patch) {
    Object.assign(find(key), patch);
    tell();
  }

  function mount(element, options) {
    root = element;
    mounted.options = options;
    return {
      servers: () => servers.map((server) => ({ ...server, tools: server.state === 'connected' ? structuredClone(server.tools) : [] })),
      open: (key, where) => mounted.opened.push([key, where]) > 0,
      connect: async (keyOrAddress) => {
        mounted.connected.push(keyOrAddress);
        if (!find(keyOrAddress)) servers.push(createFakeServer({ url: keyOrAddress }));
        change(keyOrAddress, { state: 'connecting' });
        await Promise.resolve();
        change(keyOrAddress, { state: connectedState });
      },
      request: (key, method, params, requestOptions) => {
        requests.push({ key, method, params, signal: requestOptions.signal, timeout: requestOptions.timeout });
        requestOptions.onTrace?.({ events: [{ type: 'http', seq: requests.length }] });
        return answerRequest(params.name, params.arguments);
      },
      setLang: (language) => mounted.languages.push([language, { ...options.ui }]),
      destroy: () => {
        mounted.destroyed = true;
      },
    };
  }

  function debugView(trace, options) {
    const view = { trace, options, shown: [], destroyed: false };
    mounted.traces.push(view);
    return {
      el: `trace of ${trace.events.length}`,
      show: (seq) => view.shown.push(seq),
      setLang: (language) => (view.options.lang = language),
      destroy: () => {
        view.destroyed = true;
      },
    };
  }

  return {
    loadInspector: async () => ({ mount, debugView, isActive: (entry) => !entry.retired, registryCard: ({ card }) => card ?? null }),
    mounted,
    requests,
    change,
    remove: (key) => {
      servers.splice(servers.indexOf(find(key)), 1);
      tell();
    },
    failConnecting: () => {
      connectedState = 'failed';
    },
    add: (details) => {
      servers.push(createFakeServer(details));
      tell();
    },
    answerWith: (answer) => {
      answerRequest = answer;
    },
  };
}

export function createFakeElement() {
  const element = new EventTarget();
  const attributes = new Map();
  const before = [];
  return Object.assign(element, {
    attributes,
    stylesheets: before,
    ownerDocument: { createElement: () => ({ remove: () => before.pop() }) },
    before: (node) => before.push(node),
    setAttribute: (name, value) => attributes.set(name, value),
    removeAttribute: (name) => attributes.delete(name),
  });
}
