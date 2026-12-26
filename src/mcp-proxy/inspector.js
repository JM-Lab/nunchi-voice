import { codedError } from './values.js';

const QUIET_OPTIONS = {
  share: false,
  icons: false,
  history: false,
  appFrame: false,
  syncUrl: false,
  openFirst: false,
};

export async function loadFromInspector(loadInspector, exportName) {
  if (typeof loadInspector !== 'function') throw codedError('NO_INSPECTOR', 'Give createMcpProxy a loadInspector function to reach MCP servers.');
  const module = await loadInspector();
  if (typeof module?.[exportName] !== 'function') throw codedError('NO_INSPECTOR', `loadInspector gave no ${exportName}.`);
  return module[exportName];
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
  const inspector = mount(element, { ...QUIET_OPTIONS, ...options });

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
    destroy,
  };
}
