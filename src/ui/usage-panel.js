import { confirmDelete } from './confirm-delete.js';
import { element } from './dom.js';
import { MIDDLE_DOT, dollarsText } from './format.js';
import { labelWithIcon } from './icons.js';
import { modelName, timeText, tokensText, usageChart } from './usage-chart.js';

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

function modelButton(line, { selectedModel, onModel }) {
  return element(
    'button',
    {
      type: 'button',
      className: 'usage-model',
      dataset: { control: `model ${line.part} ${line.model}` },
      'aria-pressed': String(line.model === selectedModel),
      onClick: () => onModel(line.model),
    },
    modelName(line),
  );
}

function noModelRow(translate) {
  return element('tr', {}, element('td', { className: 'usage-no-model', colSpan: TABLE_COLUMNS.length + 1 }, translate('usage.noModel')));
}

function table(props) {
  const { summary, translate } = props;
  const heading = (labelKey) => element('th', { scope: 'col' }, translate(labelKey));
  const row = (line) =>
    element('tr', {}, [
      element('th', { scope: 'row' }, [modelButton(line, props), element('small', {}, translate(`cost.${line.part}`))]),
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

function unusedPeriod({ translate, onPeriod }) {
  const wholeButton = element(
    'button',
    { type: 'button', className: 'ghost', dataset: { control: 'all' }, onClick: () => onPeriod('all') },
    translate('usage.showAll'),
  );
  return emptyState(translate('usage.nothingInPeriod'), null, wholeButton);
}

function emptyNotice(props) {
  if (props.summary.rows.length) return null;
  return props.latest ? unusedPeriod(props) : neverUsed(props);
}

export function renderUsagePanel(container, props) {
  const { translate, latest, isPersistent, summary, period, pointedAt, onPoint, selectedDate, onDate, onSaveCsv } = props;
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
      tiles(summary.totals, translate),
      usageChart({
        summary,
        translate,
        periodText: translate(PERIOD_LABELS[period]),
        pointedAt,
        onPoint,
        selectedDate,
        onDate,
        notice: emptyNotice(props),
      }),
      table(props),
      latest ? element('div', { className: 'usage-actions' }, [saveButton, clearControls(props)]) : null,
    ].filter(Boolean),
  );
  const newTable = tableIn(container);
  if (newTable) newTable.scrollLeft = scrolledSideways;
}
