import { confirmDelete } from './confirm-delete.js';
import { element, replaceKeepingScroll } from './dom.js';
import { MIDDLE_DOT, costText, countText, messageText } from './format.js';
import { iconButton } from './icons.js';

const MOST_SHOWN = 30;

export function durationText(durationMs, translate) {
  const totalSeconds = Math.round(durationMs / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return minutes ? translate('history.minutes', { minutes, seconds }) : translate('history.seconds', { seconds });
}

export function recordEngineText(record, engineLabel) {
  return `${engineLabel(record.adapterId)}${MIDDLE_DOT}${record.model}`;
}

function recordStats(record, translate) {
  const { summary, cost, costParts = [] } = record;
  return [
    durationText(record.durationMs, translate),
    translate(summary.botTurns === 1 ? 'history.oneReply' : 'history.replies', { count: summary.botTurns }),
    typeof summary.averageLatencyMs === 'number' ? translate('history.averageDelay', { seconds: (summary.averageLatencyMs / 1000).toFixed(2) }) : null,
    costText({ dollars: cost, parts: costParts }, translate),
  ]
    .filter(Boolean)
    .join(MIDDLE_DOT);
}

function recordItem(record, props) {
  const { translate, formatDate, engineLabel, sessionActive } = props;
  const firstWords = record.turns[0]?.text ?? messageText(record.notes[0] ?? '', translate);
  return element('li', { className: 'record' }, [
    element('button', { type: 'button', className: 'record-open', disabled: sessionActive, onClick: () => props.onOpen(record) }, [
      element('span', { className: 'record-title' }, [
        formatDate(record.startedAt),
        element('span', { className: 'badge' }, translate(`connection.${record.connectionMode}`)),
      ]),
      element('span', { className: 'record-detail' }, recordEngineText(record, engineLabel)),
      element('span', { className: 'record-detail' }, recordStats(record, translate)),
      firstWords ? element('span', { className: 'record-preview' }, firstWords) : null,
    ]),
    element('div', { className: 'record-actions' }, [
      iconButton('copy', translate('history.copy'), { onClick: () => props.onCopy(record) }),
      iconButton('trash', translate('history.delete'), { onClick: () => props.onDelete(record) }),
    ]),
  ]);
}

function clearControls({ translate, confirmingClear, onClear, onConfirmClear, onCancelClear }) {
  return confirmDelete({
    translate,
    name: 'clear-history',
    labelKey: 'history.clear',
    confirmKey: 'history.clearConfirmed',
    questionKey: 'history.confirmClear',
    isAsking: confirmingClear,
    onAsk: onClear,
    onConfirm: onConfirmClear,
    onCancel: onCancelClear,
  });
}

export function renderHistoryPanel(container, props) {
  const { translate, records, maxRecords, sessionActive, onShowAll } = props;
  replaceKeepingScroll(
    container,
    [
      element('div', { className: 'drawer-head' }, [
        element('h2', {}, translate('history.title')),
        iconButton('close', translate('control.close'), { onClick: props.onClose }),
      ]),
      element('p', { className: 'hint' }, translate('history.notice', { shown: MOST_SHOWN, count: countText(maxRecords) })),
      onShowAll ? element('button', { type: 'button', className: 'text-link', onClick: () => onShowAll() }, translate('history.all')) : null,
      sessionActive ? element('p', { className: 'hint strong' }, translate('history.stopFirst')) : null,
      records.length
        ? element(
            'ul',
            { className: 'records' },
            records.slice(0, MOST_SHOWN).map((record) => recordItem(record, props)),
          )
        : element('p', { className: 'empty' }, translate('history.empty')),
      records.length ? clearControls(props) : null,
    ].filter(Boolean),
  );
}
