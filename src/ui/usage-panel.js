import { confirmDelete } from './confirm-delete.js';
import { element } from './dom.js';
import { MIDDLE_DOT, dollarsText, timeText, tokensText } from './format.js';
import { labelWithIcon } from './icons.js';
import { dimmedClass, modelButton, usageChart } from './usage-chart.js';

const PERIOD_LABELS = { today: 'usage.today', week: 'usage.week', month: 'usage.month', all: 'usage.all' };
const TOTALS = [
  ['metrics.cost', (totals, translate) => dollarsText(totals, translate)],
  ['usage.time', ({ seconds }, translate) => timeText(seconds, translate)],
  ['usage.tokens', ({ tokens }) => tokensText(tokens)],
  ['usage.perMinute', (totals, translate) => perMinuteText(totals, translate)],
];
const TABLE_COLUMNS = [
  ['metrics.cost', (line, translate) => dollarsText(line, translate)],
  ['usage.perMinute', (line, translate) => perMinuteText(line, translate)],
  ['usage.time', ({ seconds }, translate) => timeText(seconds, translate)],
  ['metrics.inputTokens', ({ inputTokens }) => tokensText(inputTokens)],
  ['metrics.outputTokens', ({ outputTokens }) => tokensText(outputTokens)],
  ['usage.sessions', ({ sessions }) => String(sessions)],
];

function perMinuteText({ dollarsPerMinute, isPartial }, translate) {
  return dollarsText({ dollars: dollarsPerMinute, isPartial }, translate);
}

function latestLine({ latest, formatDate, translate }) {
  const details = [latest.model, timeText(latest.seconds, translate), dollarsText(latest, translate), formatDate(latest.updatedAt)].filter(Boolean);
  return element('p', { className: 'usage-latest' }, [element('strong', {}, translate('usage.latest')), ' ', details.join(MIDDLE_DOT)]);
}

function tiles(totals, translate) {
  return element(
    'dl',
    { className: 'usage-tiles' },
    TOTALS.map(([labelKey, text]) =>
      element('div', {}, [element('dt', {}, translate(labelKey)), element('dd', {}, text(totals, translate) ?? translate('metrics.empty'))]),
    ),
  );
}

function noModelRow(translate) {
  return element('tr', {}, element('td', { className: 'usage-no-model', colSpan: TABLE_COLUMNS.length + 1 }, translate('usage.noModel')));
}

function table(props) {
  const { summary, translate, selectedModel, onModel } = props;
  const heading = (labelKey) => element('th', { scope: 'col' }, translate(labelKey));
  const row = (line) =>
    element('tr', { className: dimmedClass(line, selectedModel) }, [
      element('th', { scope: 'row' }, [
        modelButton({ line, control: `model ${line.part} ${line.model}`, selectedModel, onModel }),
        element('small', {}, translate(`cost.${line.part}`)),
      ]),
      ...TABLE_COLUMNS.map(([, text]) => element('td', {}, text(line, translate) ?? translate('metrics.empty'))),
    ]);
  return element(
    'div',
    { className: 'usage-table', dataset: { control: 'table' }, tabIndex: 0, role: 'region', 'aria-label': translate('usage.table') },
    element('table', {}, [
      element('thead', {}, element('tr', {}, ['usage.model', ...TABLE_COLUMNS.map(([labelKey]) => labelKey)].map(heading))),
      element('tbody', {}, summary.table.length ? summary.table.map(row) : noModelRow(translate)),
    ]),
  );
}

function tableIn(container) {
  return container.querySelector('.usage-table');
}

function clearControls({ translate, confirmingClear, onClear, onConfirmClear, onCancelClear }) {
  return confirmDelete({
    translate,
    name: 'clear',
    labelKey: 'usage.clear',
    questionKey: 'usage.confirmClear',
    isAsking: confirmingClear,
    onAsk: onClear,
    onConfirm: onConfirmClear,
    onCancel: onCancelClear,
  });
}

function periodSwitch({ translate, periods, period, onPeriod }) {
  const button = (name) =>
    element(
      'button',
      { type: 'button', dataset: { control: name }, 'aria-pressed': String(name === period), onClick: () => onPeriod(name) },
      translate(PERIOD_LABELS[name]),
    );
  return element('div', { className: 'segmented', role: 'group', 'aria-label': translate('usage.period') }, periods.map(button));
}

function filterRow({ translate, rangeText, selectedModel, onBack, onModel, onReset }) {
  if (!rangeText && !selectedModel) return null;
  const button = (control, onClick, label, title = null) =>
    element('button', { type: 'button', className: 'ghost', dataset: { control }, title, onClick }, label);
  return element('div', { className: 'usage-filters', role: 'group', 'aria-label': translate('usage.filters') }, [
    rangeText ? button('back', onBack, labelWithIcon('back', translate('usage.back'))) : null,
    rangeText ? element('strong', {}, rangeText) : null,
    selectedModel
      ? button('drop-model', () => onModel(selectedModel), labelWithIcon('close', selectedModel), translate('sessions.dropFilter', { name: selectedModel }))
      : null,
    button('reset', onReset, translate('usage.reset')),
  ]);
}

function emptyState(title, body, action) {
  return element('div', { className: 'usage-empty' }, element('div', {}, [element('h2', {}, title), body ? element('p', {}, body) : null, action]));
}

function neverUsed({ translate, onStart }) {
  const startButton =
    onStart &&
    element(
      'button',
      { type: 'button', className: 'primary', dataset: { control: 'start' }, onClick: onStart },
      labelWithIcon('chat', translate('usage.start')),
    );
  return emptyState(translate('usage.emptyTitle'), translate('usage.empty'), startButton);
}

function unusedPeriod({ translate, rangeText, selectedModel, onPeriod, onReset }) {
  const isFiltered = rangeText || selectedModel;
  const wayOut = element(
    'button',
    { type: 'button', className: 'ghost', dataset: { control: 'all' }, onClick: isFiltered ? onReset : () => onPeriod('all') },
    translate(isFiltered ? 'usage.reset' : 'usage.showAll'),
  );
  return emptyState(translate('usage.nothingInPeriod'), null, wayOut);
}

function emptyNotice(props) {
  if (props.summary.rows.length) return null;
  return props.latest ? unusedPeriod(props) : neverUsed(props);
}

export function renderUsagePanel(container, props) {
  const { translate, latest, isPersistent, summary, period, rangeText, pointedAt, onPoint, onRange, selectedModel, onModel, onSaveCsv } = props;
  const saveButton = element(
    'button',
    { type: 'button', className: 'ghost', dataset: { control: 'save-csv' }, disabled: !summary.rows.length, onClick: onSaveCsv },
    translate('usage.saveCsv'),
  );
  const scrolledSideways = tableIn(container)?.scrollLeft ?? 0;
  container.replaceChildren(
    ...[
      element('header', { className: 'usage-head' }, [element('h1', {}, translate('usage.title')), periodSwitch(props)]),
      isPersistent ? null : element('p', { className: 'hint strong' }, translate('usage.notKept')),
      latest ? latestLine(props) : null,
      filterRow(props),
      tiles(summary.totals, translate),
      usageChart({
        summary,
        translate,
        periodText: rangeText ?? translate(PERIOD_LABELS[period]),
        pointedAt,
        onPoint,
        onRange,
        selectedModel,
        onModel,
        notice: emptyNotice(props),
      }),
      table(props),
      latest ? element('div', { className: 'usage-actions' }, [saveButton, clearControls(props)]) : null,
    ].filter(Boolean),
  );
  const newTable = tableIn(container);
  if (newTable) newTable.scrollLeft = scrolledSideways;
}
