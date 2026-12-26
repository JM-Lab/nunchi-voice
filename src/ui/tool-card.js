import { element } from './dom.js';
import { secondsText } from './format.js';
import { icon } from './icons.js';

const SETTLED_STATES = ['done', 'failed', 'declined', 'cancelled'];
const DECISIONS = [
  { decision: 'once', className: 'primary' },
  { decision: 'session', className: '' },
  { decision: 'deny', className: 'ghost' },
];

function shownText(value) {
  return typeof value === 'string' ? value : JSON.stringify(value ?? '', null, 2);
}

function textBlock(label) {
  const text = element('pre', { className: 'tool-text' });
  const root = element('div', { hidden: true }, [element('div', { className: 'tool-label' }, label), text]);
  return {
    root,
    show: (value) => {
      text.textContent = shownText(value);
      root.hidden = false;
    },
  };
}

export function createToolCard({ translate, name, args, onDecide = () => {} }) {
  const stateText = element('span', { role: 'status' });
  const sourceText = element('span', { className: 'tool-source' });
  const argsBlock = textBlock(translate('tool.arguments'));
  const resultBlock = textBlock(translate('tool.result'));
  const decisionRow = element('div', { className: 'tool-decision', hidden: true }, DECISIONS.map(({ decision, className }) => (
    element('button', { type: 'button', className, onClick: () => onDecide(decision) }, translate(`tool.decide.${decision}`))
  )));
  const details = element('details', { className: 'tool-details' }, [element('summary', {}, translate('tool.details')), argsBlock.root, resultBlock.root]);
  const root = element('article', { className: 'tool-card', part: 'tool-card' }, [
    element('div', { className: 'tool-head' }, [icon('wrench'), element('span', { className: 'tool-name' }, name), sourceText, stateText]),
    decisionRow,
    details,
  ]);
  let isSettled = false;

  function showState(state, durationMs) {
    const time = secondsText(durationMs, translate);
    root.dataset.state = state;
    stateText.className = ['done', 'running'].includes(state) ? 'tag' : 'tag warn';
    stateText.textContent = [translate(`tool.state.${state}`), time].filter(Boolean).join(' ');
  }

  function update({ state, waitingFor = null, sourceLabel = '', durationMs = null, output }) {
    if (sourceLabel) sourceText.textContent = sourceLabel;
    if (output !== undefined) resultBlock.show(output);
    if (isSettled) return;
    isSettled = SETTLED_STATES.includes(state);
    showState(state, isSettled ? durationMs : null);
    decisionRow.hidden = waitingFor !== 'approval';
    if (waitingFor === 'approval') details.open = true;
  }

  argsBlock.show(args);
  return { root, update, isSettled: () => isSettled };
}
