import { element } from './dom.js';
import { secondsText } from './format.js';
import { icon, iconButton } from './icons.js';

const SETTLED_STATES = ['done', 'failed', 'declined', 'cancelled'];
const DECISIONS = [
  { decision: 'once', className: 'primary' },
  { decision: 'session', className: '' },
  { decision: 'deny', className: 'ghost' },
];

function readJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function shownText(value) {
  const content = typeof value === 'string' ? readJson(value) : value ?? '';
  return typeof content === 'object' ? JSON.stringify(content, null, 2) : String(value);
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

function traceBlock({ translate, onShowTrace }) {
  const body = element('div', { className: 'tool-trace-body' });
  const root = element('details', { className: 'tool-trace', hidden: true }, [element('summary', {}, translate('tool.trace')), body]);
  let trace = null;
  let isDrawn = false;

  async function draw() {
    if (!root.open || isDrawn || !trace) return;
    isDrawn = true;
    try {
      await onShowTrace(body, trace);
    } catch {
      body.textContent = translate('tool.traceFailed');
    }
  }

  root.addEventListener('toggle', draw);
  return {
    root,
    give: (newTrace) => {
      trace = newTrace;
      root.hidden = false;
      draw();
    },
    open: () => {
      root.open = true;
      draw();
    },
  };
}

export function createToolCard({ translate, name, args, onDecide = () => {}, onOpenServer = () => {}, onShowTrace = () => {} }) {
  const stateText = element('span', { role: 'status' });
  const sourceText = element('span', { className: 'tool-source' });
  const argsBlock = textBlock(translate('tool.arguments'));
  const resultBlock = textBlock(translate('tool.result'));
  const wire = traceBlock({ translate, onShowTrace });
  const openButton = iconButton('panels', translate('tool.openServer'), { className: 'ghost icon-button tool-open', onClick: () => onOpenServer() });
  const decisionRow = element('div', { className: 'tool-decision', hidden: true }, DECISIONS.map(({ decision, className }) => (
    element('button', { type: 'button', className, onClick: () => onDecide(decision) }, translate(`tool.decide.${decision}`))
  )));
  const root = element('article', { className: 'tool-card', part: 'tool-card' }, [
    element('div', { className: 'tool-head' }, [icon('wrench'), element('span', { className: 'tool-name' }, name), sourceText, stateText, openButton]),
    decisionRow,
    element('div', { className: 'tool-values' }, [argsBlock.root, resultBlock.root]),
    wire.root,
  ]);
  let isSettled = false;

  function showState(state, durationMs) {
    const time = secondsText(durationMs, translate);
    root.dataset.state = state;
    stateText.className = ['done', 'running'].includes(state) ? 'tag' : 'tag warn';
    stateText.textContent = [translate(`tool.state.${state}`), time].filter(Boolean).join(' ');
  }

  function update({ state, waitingFor = null, sourceLabel = '', durationMs = null, output, trace, reason = null, isServerTool = false }) {
    if (sourceLabel) sourceText.textContent = sourceLabel;
    if (isServerTool) openButton.hidden = false;
    if (output !== undefined) resultBlock.show(output);
    if (trace) wire.give(trace);
    if (state === 'failed' && reason && reason !== 'toolError') wire.open();
    if (isSettled) return;
    isSettled = SETTLED_STATES.includes(state);
    showState(state, isSettled ? durationMs : null);
    decisionRow.hidden = waitingFor !== 'approval';
  }

  openButton.hidden = true;
  argsBlock.show(args);
  return { root, update, isSettled: () => isSettled };
}
