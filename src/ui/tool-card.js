import { element } from './dom.js';
import { secondsText } from './format.js';
import { icon, iconButton } from './icons.js';
import { say, wordsOf } from './words.js';

const SETTLED_STATES = ['done', 'failed', 'declined', 'cancelled', 'asked'];
const ANSWER_HINTS = { voice: 'tool.sayIt', button: 'tool.buttonOnly', yesOrNo: 'tool.yesOrNo' };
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

export function shownText(value) {
  const content = typeof value === 'string' ? readJson(value) : (value ?? '');
  return typeof content === 'object' ? JSON.stringify(content, null, 2) : String(value);
}

export function decisionButtons({ translate, pressGuard, onDecide }) {
  const decide = (press, decision) => pressGuard.counts(press) && onDecide(decision);
  const onKeydown = (press) => press.repeat && press.preventDefault();
  return DECISIONS.map(({ decision, className }) =>
    element('button', { type: 'button', className, onClick: (press) => decide(press, decision), onKeydown }, () => translate(`tool.decide.${decision}`)),
  );
}

export function answerHintText(answerHint, translate) {
  return ANSWER_HINTS[answerHint] ? translate(ANSWER_HINTS[answerHint]) : '';
}

function approvalText({ by, decision, words }, translate) {
  if (by === 'button') return translate(`tool.byButton.${decision}`);
  if (decision === 'once') return translate('tool.allowedBy', { words });
  return words ? translate('tool.notRunBy', { words }) : translate('tool.notRun');
}

export function needsDecision({ waitingFor, isQuestionOpen }) {
  return waitingFor === 'approval' || isQuestionOpen === true;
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
  const root = element('details', { className: 'tool-trace', hidden: true }, [element('summary', {}, () => translate('tool.trace')), body]);
  let trace = null;
  let isDrawn = false;

  async function draw() {
    if (!root.open || isDrawn || !trace) return;
    isDrawn = true;
    try {
      await onShowTrace(body, trace);
    } catch {
      say(body, () => translate('tool.traceFailed'));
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

export function createToolCard({ translate, name, args, pressGuard, onDecide = () => {}, onOpenServer = () => {}, onShowTrace = () => {} }) {
  const stateText = element('span', { role: 'status' });
  const sourceText = element('span', { className: 'tool-source' });
  const argsBlock = textBlock(() => translate('tool.arguments'));
  const resultBlock = textBlock(() => translate('tool.result'));
  const wire = traceBlock({ translate, onShowTrace });
  const openButton = iconButton('panels', () => translate('tool.openServer'), { className: 'ghost icon-button tool-open', onClick: () => onOpenServer() });
  const decisionRow = element('div', { className: 'tool-decision', hidden: true }, decisionButtons({ translate, pressGuard, onDecide }));
  const note = element('p', { className: 'tool-note', hidden: true });
  const shownName = element('span', { className: 'tool-name', title: name }, name);
  const root = element('article', { className: 'tool-card', part: 'tool-card' }, [
    element('div', { className: 'tool-head' }, [icon('wrench'), shownName, sourceText, stateText, openButton]),
    note,
    decisionRow,
    element('div', { className: 'tool-values' }, [argsBlock.root, resultBlock.root]),
    wire.root,
  ]);
  let isSettled = false;
  let shown = { isQuestionOpen: false, answerHint: null, approval: null };

  function showState(state, durationMs) {
    root.dataset.state = state;
    stateText.className = ['done', 'running'].includes(state) ? 'tag' : 'tag warn';
    say(stateText, () => [translate(`tool.state.${state}`), secondsText(durationMs, translate)].filter(Boolean).join(' '));
  }

  function showNote(words) {
    say(note, words);
    note.hidden = !wordsOf(words);
  }

  function showApproval(waitingFor) {
    const { isQuestionOpen, answerHint, approval } = shown;
    const isUndecided = needsDecision({ waitingFor, isQuestionOpen });
    if (isUndecided && decisionRow.hidden) pressGuard.restart();
    decisionRow.hidden = !isUndecided;
    if (isUndecided) showNote(() => answerHintText(answerHint, translate));
    else showNote(approval ? () => approvalText(approval, translate) : '');
  }

  function update({
    state,
    toolName = null,
    waitingFor = null,
    isQuestionOpen = shown.isQuestionOpen,
    answerHint = shown.answerHint,
    approval = shown.approval,
    sourceLabel = '',
    durationMs = null,
    output,
    trace,
    reason = null,
    isServerTool = false,
  }) {
    if (toolName && !name.endsWith(toolName)) shownName.textContent = toolName;
    if (sourceLabel) say(sourceText, sourceLabel);
    if (isServerTool) openButton.hidden = false;
    if (output !== undefined) resultBlock.show(output);
    if (trace) wire.give(trace);
    if (state === 'failed' && reason && reason !== 'toolError') wire.open();
    shown = { isQuestionOpen, answerHint, approval };
    showApproval(waitingFor);
    if (isSettled) return;
    isSettled = SETTLED_STATES.includes(state);
    showState(state, isSettled ? durationMs : null);
  }

  openButton.hidden = true;
  argsBlock.show(args);
  return { root, update, isSettled: () => isSettled };
}
