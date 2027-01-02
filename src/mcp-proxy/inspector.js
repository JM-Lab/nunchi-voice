import { codedError } from './values.js';

const QUIET_OPTIONS = {
  share: false,
  icons: false,
  history: false,
  appFrame: false,
  syncUrl: false,
  readUrl: false,
  openFirst: false,
};

export async function loadFromInspector(loadInspector, exportName) {
  if (typeof loadInspector !== 'function') throw codedError('NO_INSPECTOR', 'Give createMcpProxy a loadInspector function to reach MCP servers.');
  const module = await loadInspector();
  if (typeof module?.[exportName] !== 'function') throw codedError('NO_INSPECTOR', `loadInspector gave no ${exportName}.`);
  return module[exportName];
}

export async function drawTrace({ loadInspector, element, trace, language }) {
  const debugView = await loadFromInspector(loadInspector, 'debugView');
  const view = debugView(trace, { lang: language, root: element });
  const request = trace.events.find((event) => event.type === 'http') ?? trace.events[0];
  if (request) view.show(request.seq);
  element.replaceChildren(view.el);
  return { destroy: view.destroy, setLanguage: (newLanguage) => view.setLang?.(newLanguage) };
}

export function mountInspector({ mount, element, theme, stylesheetUrl, options, onChange }) {
  const stylesheet = stylesheetUrl ? element.ownerDocument.createElement('link') : null;
  if (stylesheet) {
    stylesheet.rel = 'stylesheet';
    stylesheet.href = stylesheetUrl;
    element.before(stylesheet);
  }

  function setTheme(newTheme) {
    if (newTheme === 'light' || newTheme === 'dark') element.setAttribute('data-mcpi-theme', newTheme);
    else element.removeAttribute('data-mcpi-theme');
  }

  setTheme(theme);
  element.addEventListener('mcpi:change', onChange);
  const ui = { ...options.ui };
  const inspector = mount(element, { ...QUIET_OPTIONS, ...options, ui });

  function setLanguage(newLanguage, words = {}) {
    for (const key of Object.keys(ui)) delete ui[key];
    Object.assign(ui, words);
    inspector.setLang?.(newLanguage);
  }

  function destroy() {
    element.removeEventListener('mcpi:change', onChange);
    inspector.destroy();
    stylesheet?.remove();
  }

  return {
    servers: () => inspector.servers(),
    connect: (keyOrAddress) => inspector.connect(keyOrAddress),
    open: (keyOrAddress, where) => inspector.open(keyOrAddress, where),
    request: (...args) => inspector.request(...args),
    setTheme,
    setLanguage,
    destroy,
  };
}
