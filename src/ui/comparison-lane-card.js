import { element } from './dom.js';
import { MIDDLE_DOT, dollarsText, messageText, secondsText } from './format.js';
import { icon, iconButton, labelWithIcon } from './icons.js';

const NEAR_END_PX = 40;
const TURN_ICONS = { typed: 'keyboard', voice: 'mic' };

export function turnIcon(kind, translate) {
  return [icon(TURN_ICONS[kind]), element('span', { className: 'visually-hidden' }, translate(`compare.kind.${kind}`))];
}

function note(text, className = 'compare-note') {
  return text ? element('p', { className }, text) : null;
}

function delayText({ delayMs, sentAs }, translate) {
  const seconds = secondsText(delayMs, translate);
  return seconds ? translate(`compare.delay.${sentAs}`, { seconds }) : '';
}

function answerNodes(exchange, translate) {
  const { status, answer, error } = exchange;
  const isOpen = status === 'answering';
  return [
    answer || isOpen
      ? element(
          'div',
          { className: `bubble bot${isOpen ? ' partial' : ''}` },
          element('div', { className: 'text' }, answer || translate('compare.phase.answering')),
        )
      : null,
    status === 'done' ? note(delayText(exchange, translate)) : null,
    status === 'done' || isOpen ? null : element('p', { className: 'compare-note warn' }, translate(`compare.status.${status}`)),
    error ? note(messageText(error, translate), 'compare-note warn') : null,
  ];
}

function exchangeNode(exchange, translate) {
  const { turn } = exchange;
  return element('div', { className: 'compare-exchange' }, [
    element('div', { className: 'bubble user' }, element('div', { className: 'text' }, [...turnIcon(turn.kind, translate), turn.text])),
    note(exchange.isSentAsText ? translate('compare.sentAsText') : '', 'compare-note end'),
    note(exchange.heard ? translate('compare.heard', { text: exchange.heard }) : '', 'compare-note end'),
    ...answerNodes(exchange, translate),
    note(exchange.isFresh ? translate('compare.fresh') : ''),
  ]);
}

export function createComparisonLaneCard({ translate, profile, detail, debug, actions }) {
  const { name } = profile;
  const phaseBadge = element('span', { className: 'state' });
  const body = element('div', { className: 'compare-lane-body', tabIndex: 0, role: 'group', 'aria-label': name });
  const totals = element('span', { className: 'compare-totals' });
  const action = (iconName, labelKey, onClick) =>
    onClick ? iconButton(iconName, () => translate(labelKey, { name }), { onClick: () => onClick(profile) }) : null;
  const editButton = action('pencil', 'compare.editProfile', actions.onEdit);
  const talkButton = action('chat', 'compare.openInTalk', actions.onOpenInTalk);
  const presetButton = action('save', 'compare.saveAsPreset', actions.onSaveAsPreset);
  const removeButton = action('close', 'compare.removeProfile', actions.onRemove);
  let followsEnd = true;
  body.addEventListener('scroll', () => {
    followsEnd = body.scrollHeight - body.scrollTop - body.clientHeight < NEAR_END_PX;
  });
  const root = element('article', { className: 'compare-lane', 'aria-label': name }, [
    element('header', { className: 'compare-lane-head' }, [
      element('div', { className: 'compare-lane-name' }, [element('h3', {}, name), element('p', { className: 'compare-note' }, detail)]),
      phaseBadge,
    ]),
    element('div', { className: 'compare-lane-main' }, [body, ...debug.parts]),
    element('footer', { className: 'compare-lane-foot' }, [
      totals,
      element('span', { className: 'compare-lane-actions' }, [editButton, talkButton, presetButton, removeButton]),
    ]),
  ]);

  function showPhase(phase) {
    phaseBadge.textContent = translate(`compare.phase.${phase}`);
    phaseBadge.dataset.state = phase;
    root.dataset.phase = phase;
  }

  function showTotals({ averages, cost }) {
    const averageTexts = Object.entries(averages)
      .filter(([, delayMs]) => delayMs !== null)
      .map(([kind, delayMs]) => translate(`compare.averageShort.${kind}`, { seconds: secondsText(delayMs, translate) }));
    totals.textContent = [...averageTexts, dollarsText(cost, translate)].filter(Boolean).join(MIDDLE_DOT);
  }

  function update({ lane, phase, isMissing, isLocked, isCurrentProfile, isLatestRun, debugView }) {
    const { exchanges, joinedTurn } = lane;
    showPhase(phase);
    showTotals(lane);
    body.replaceChildren(
      ...[
        isMissing ? note(translate('compare.modelGone', { model: profile.settings.model }), 'compare-note warn') : null,
        joinedTurn ? note(translate('compare.joined', { turn: joinedTurn })) : null,
        ...exchanges.map((exchange) => exchangeNode(exchange, translate)),
        exchanges.length || isMissing ? null : note(translate('compare.emptyLane')),
      ].filter(Boolean),
    );
    debug.show({ ...debugView, isShown: isLatestRun && (debugView.isAlwaysShown || debug.hasEvents()) });
    if (followsEnd) body.scrollTop = body.scrollHeight;
    for (const button of [editButton, removeButton]) button.hidden = !isCurrentProfile;
    for (const button of [editButton, removeButton, talkButton]) button.disabled = isLocked;
    talkButton.disabled ||= isMissing;
    if (presetButton) presetButton.disabled = isMissing;
  }

  return { profile, root, update, focus: () => body.focus({ preventScroll: true }) };
}

export function addProfileButton(translate, onClick, className) {
  return element(
    'button',
    { type: 'button', className, onClick },
    labelWithIcon('plus', () => translate('compare.addProfile')),
  );
}
