import { element, focusedIn } from './dom.js';
import { icon, iconButton, labelWithIcon } from './icons.js';

const BUSY_STATES = ['looking', 'connecting'];
const STEP_ICONS = { done: 'check', busy: 'clock', next: 'info', problem: 'close' };
const SERVER_TEXTS = {
  looking: 'guide.looking',
  connecting: 'guide.connecting',
  ask: 'guide.ask',
  needsSignIn: 'guide.needsSignIn',
  failed: 'guide.failed',
  notLoaded: 'mcp.loadFailed',
  notListed: 'guide.notListed',
  retired: 'guide.retired',
  noAddress: 'guide.noAddress',
  noRegistry: 'guide.noRegistry',
  turnedOff: 'guide.turnedOff',
};

function actionButton({ name, iconName, text, onClick, isPrimary = false }) {
  const button = element('button', { type: 'button', className: isPrimary ? 'primary' : '', part: `guide-${name}`, onClick }, labelWithIcon(iconName, text));
  button.dataset.action = name;
  return button;
}

function step({ mark, title, value, lines = [], buttons = [] }) {
  return element('li', { className: 'guide-step', dataset: { mark } }, [
    icon(STEP_ICONS[mark]),
    element('div', { className: 'guide-step-body' }, [
      element('p', { className: 'guide-step-title' }, [element('span', { className: 'guide-step-name' }, title), element('strong', {}, value)]),
      ...lines.filter(Boolean).map((line) => element('p', { className: 'guide-line' }, line)),
      buttons.length ? element('div', { className: 'guide-buttons' }, buttons) : null,
    ]),
  ]);
}

function modelStep({ translate, modelLine, missingModel }) {
  return step({
    mark: missingModel ? 'problem' : 'done',
    title: translate('settings.model'),
    value: modelLine,
    lines: [missingModel ? translate('guide.modelMissing', { model: missingModel }) : null],
  });
}

function serverButtons(server, translate, name) {
  const open = { name: `open-${name}`, iconName: 'plug', onClick: server.onOpen };
  const connect = { name: `connect-${name}`, iconName: 'plug', onClick: server.onConnect };
  if (server.state === 'ask') return [{ ...connect, text: translate('guide.connect') }];
  if (server.state === 'needsSignIn') return [{ ...open, iconName: 'key', text: translate('guide.signIn') }];
  if (server.state === 'failed')
    return [
      { ...open, iconName: 'wrench', text: translate('guide.howToFix') },
      { ...connect, iconName: 'refresh', text: translate('guide.tryAgain') },
    ];
  const again = { ...connect, iconName: 'refresh', text: translate('guide.tryAgain') };
  if (server.state === 'notLoaded') return [again];
  return server.state === 'noRegistry' ? [{ ...again, onClick: server.onLookUp }] : [];
}

function toolCountText({ toolCount }, translate) {
  return translate(toolCount === 1 ? 'mcp.offeredOne' : 'mcp.offered', { count: toolCount });
}

function markOf({ state }) {
  if (state === 'ready') return 'done';
  if (BUSY_STATES.includes(state)) return 'busy';
  return ['ask', 'needsSignIn'].includes(state) ? 'next' : 'problem';
}

function serverStep(server, index, translate) {
  const { state, url, name, detail, headerNames } = server;
  return {
    mark: markOf(server),
    title: translate('guide.server'),
    value: name,
    lines: [
      url,
      state === 'ready' ? toolCountText(server, translate) : (state === 'failed' && detail) || translate(SERVER_TEXTS[state]),
      state === 'needsSignIn' && headerNames.length ? translate('guide.headers', { names: headerNames.join(', ') }) : null,
    ],
    buttons: serverButtons(server, translate, index),
  };
}

function keyStep({ translate, platform, keyState, onKey }) {
  const platformName = translate(platform.labelKey);
  const isMissing = keyState === 'missing';
  const texts = { ready: 'settings.keySet', noHostKey: 'error.noHostKey', needsServer: 'guide.needsHostServer' };
  const keyPage = element('a', { href: platform.keyPageUrl, target: '_blank', rel: 'noopener noreferrer' }, translate('settings.getKey'));
  return {
    mark: { ready: 'done', missing: 'next' }[keyState] ?? 'problem',
    title: translate('guide.key'),
    value: platformName,
    lines: [isMissing ? [translate('guide.keyNeeded'), ' ', keyPage] : translate(texts[keyState], { platform: platformName })],
    buttons: isMissing ? [{ name: 'key', iconName: 'key', text: translate('control.addKey'), onClick: onKey }] : [],
  };
}

function withOnePrimary(steps) {
  const next = steps.find(({ mark, buttons }) => mark === 'next' && buttons.length) ?? steps.find(({ buttons }) => buttons.length);
  return steps.map((each) => ({ ...each, buttons: each.buttons.map((button, index) => actionButton({ ...button, isPrimary: each === next && index === 0 })) }));
}

export function renderSetupGuide(container, props) {
  const { translate, servers, canStart, isReady, onStart, onClose } = props;
  const focusedAction = focusedIn(container)?.dataset.action ?? null;
  const steps = withOnePrimary([...servers.map((server, index) => serverStep(server, index, translate)), keyStep(props)]);
  const start = canStart
    ? actionButton({ name: 'start', iconName: 'play', text: translate(isReady ? 'control.start' : 'guide.startWithout'), onClick: onStart, isPrimary: isReady })
    : null;
  container.replaceChildren(
    ...[
      element('div', { className: 'guide-head' }, [
        element('h2', {}, translate('guide.title')),
        iconButton('close', translate('control.close'), { onClick: onClose, dataset: { action: 'close' } }),
      ]),
      element('ol', { className: 'guide-steps' }, [modelStep(props), ...steps.map(step)]),
      isReady && canStart ? element('p', { className: 'guide-line' }, translate('conversation.emptyReady')) : null,
      start ? element('div', { className: 'guide-buttons' }, start) : null,
    ].filter(Boolean),
  );
  if (!focusedAction) return;
  const buttons = container.querySelectorAll('button');
  const successor = [...buttons].find((button) => button.dataset.action === focusedAction) ?? container.querySelector('.primary') ?? buttons[0];
  successor?.focus({ preventScroll: true });
}
