import { element } from '../ui/dom.js';
import { labelWithIcon } from '../ui/icons.js';

const SCREEN_ICONS = { conversation: 'chat', comparison: 'columns' };
const SCREENS = Object.keys(SCREEN_ICONS);

export function createScreenSwitch({ parts, translate, shown, loadComparison, isConversationBusy, onSwitch }) {
  const buttons = SCREENS.map((name) =>
    element(
      'button',
      { type: 'button', dataset: { screen: name }, onClick: () => select(name) },
      labelWithIcon(SCREEN_ICONS[name], translate(`screen.${name}`)),
    ),
  );
  let screen = 'conversation';
  let comparison = null;
  let loading = null;

  function render() {
    const isBusy = isConversationBusy();
    parts.screenSwitch.hidden = !shown;
    for (const button of buttons) {
      const name = button.dataset.screen;
      const isBlocked = isBusy && name === 'comparison';
      button.title = translate(isBlocked ? 'screen.stopFirst' : `screen.${name}`);
      button.disabled = isBlocked;
      button.setAttribute('aria-pressed', String(name === screen));
    }
    parts.panels.hidden = screen !== 'conversation';
    parts.tabs.hidden = screen !== 'conversation';
    parts.comparison.hidden = screen !== 'comparison';
  }

  function showNote(key) {
    parts.comparison.replaceChildren(element('p', { className: 'empty', role: 'status' }, translate(key)));
  }

  async function loadOnce(comparisonId) {
    showNote('compare.loading');
    try {
      const loaded = await loadComparison();
      await loaded.open(comparisonId);
      comparison = loaded;
    } catch (error) {
      loading = null;
      globalThis.reportError?.(error);
      showNote('compare.loadFailed');
    }
  }

  async function select(name, { comparisonId = null } = {}) {
    if (!shown || name === screen || (name === 'comparison' && isConversationBusy())) return;
    if (screen === 'comparison') comparison?.leave();
    screen = name;
    render();
    onSwitch(screen);
    if (name !== 'comparison') return;
    loading ??= loadOnce(comparisonId);
    await loading;
    comparison?.render();
  }

  parts.screenSwitch.setAttribute('aria-label', translate('screen.label'));
  parts.screenSwitch.replaceChildren(...buttons);

  return {
    render,
    select,
    screen: () => screen,
    comparison: () => comparison,
    isBusy: () => comparison?.isBusy() ?? false,
    leave: () => comparison?.leave(),
  };
}
