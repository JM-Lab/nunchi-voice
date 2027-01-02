import { element, focusedIn, setWords } from '../ui/dom.js';
import { labelWithIcon } from '../ui/icons.js';

const SCREEN_ICONS = { conversation: 'chat', comparison: 'columns', usage: 'chart' };

export function createScreenSwitch({ parts, translate, loaders, isConversationBusy, onSwitch }) {
  const names = ['conversation', ...Object.keys(loaders)];
  const areas = { conversation: [parts.panels, parts.tabs], comparison: [parts.comparison], usage: [parts.usage] };
  const buttons = names.map((name) =>
    element(
      'button',
      { type: 'button', dataset: { screen: name }, onClick: () => select(name) },
      labelWithIcon(SCREEN_ICONS[name], () => translate(`screen.${name}`)),
    ),
  );
  const loading = {};
  const loaded = {};
  let screen = 'conversation';

  const isBlocked = (name) => name === 'comparison' && isConversationBusy();
  const isTalkingElsewhere = (name) => name === 'conversation' && screen !== name && isConversationBusy();

  function titleOf(name) {
    if (isBlocked(name)) return 'screen.stopFirst';
    return isTalkingElsewhere(name) ? 'screen.stillTalking' : `screen.${name}`;
  }

  function render() {
    parts.screenSwitch.hidden = names.length < 2;
    for (const button of buttons) {
      const name = button.dataset.screen;
      setWords(button, 'title', () => translate(titleOf(name)));
      button.disabled = isBlocked(name);
      button.dataset.live = String(isTalkingElsewhere(name));
      button.setAttribute('aria-pressed', String(name === screen));
    }
    for (const [name, nodes] of Object.entries(areas)) for (const node of nodes) node.hidden = name !== screen;
  }

  function showNote(name, key) {
    areas[name][0].replaceChildren(element('p', { className: 'empty', role: 'status' }, () => translate(key)));
  }

  async function load(name, target) {
    showNote(name, 'screen.loading');
    try {
      loaded[name] = await loaders[name](target);
    } catch (error) {
      delete loading[name];
      globalThis.reportError?.(error);
      showNote(name, 'screen.loadFailed');
    }
  }

  async function select(name, target = null) {
    if (!names.includes(name) || name === screen || isBlocked(name)) return;
    const pressed = focusedIn(parts.scope);
    loaded[screen]?.leave();
    screen = name;
    render();
    onSwitch();
    if (pressed && !parts.screenSwitch.contains(pressed)) buttons[names.indexOf(name)].focus();
    if (name === 'conversation') return;
    loading[name] ??= load(name, target);
    await loading[name];
    if (name === screen) loaded[name]?.show(target);
  }

  setWords(parts.screenSwitch, 'aria-label', () => translate('screen.label'));
  parts.screenSwitch.replaceChildren(...buttons);

  return {
    render,
    select,
    screen: () => screen,
    comparison: () => loaded.comparison ?? null,
    isBusy: () => loaded.comparison?.isBusy() ?? false,
    close: () => {
      loaded[screen]?.leave();
      screen = null;
    },
  };
}
