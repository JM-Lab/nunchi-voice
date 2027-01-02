import { amountsLeftOut, tokensUsed } from '../lib/cost.js';
import { element } from './dom.js';
import { costText, countText, secondsText } from './format.js';

function toolRows(summary, translate) {
  return [
    ['metrics.toolCalls', String(summary.toolCalls)],
    ['metrics.averageToolTime', secondsText(summary.averageToolMs, translate)],
  ];
}

function tokenRows(costParts) {
  return [
    ['metrics.inputTokens', tokensUsed(costParts, 'input')],
    ['metrics.outputTokens', tokensUsed(costParts, 'output')],
  ]
    .filter(([, count]) => count !== null)
    .map(([labelKey, count]) => [labelKey, countText(count)]);
}

function versionText({ pricesDate, pricesId }) {
  return [pricesDate, pricesDate && pricesId ? `(${pricesId})` : pricesId].filter(Boolean).join(' ');
}

function lineName({ part, model }, translate) {
  return `${translate(`cost.${part}`)} ${model}`;
}

function costLines(costParts, translate) {
  if (costParts.length < 2) return [];
  const latest = costParts.at(-1);
  const voiceFirst = costParts.toSorted((first, second) => (second.part === 'voice') - (first.part === 'voice'));
  return voiceFirst.flatMap((line) => [
    element('dt', { className: 'cost-part' }, [
      lineName(line, translate),
      line.pricesId === latest.pricesId ? null : element('small', {}, translate('metrics.earlierPrices', { version: versionText(line) })),
    ]),
    element('dd', { className: 'cost-part' }, costText({ dollars: line.dollars, parts: [line] }, translate) ?? translate('metrics.empty')),
  ]);
}

function leftOutTexts(costParts, translate) {
  const modelsWithoutPrice = costParts.filter(({ price, missing }) => !price && missing.length).map((line) => lineName(line, translate));
  const counts = {};
  for (const line of costParts.filter(({ price }) => price))
    for (const [rateName, quantity] of Object.entries(amountsLeftOut(line))) counts[rateName] = (counts[rateName] ?? 0) + quantity;
  const amounts = Object.entries(counts).map(([rateName, count]) => translate(`leftOut.${rateName}`, { count: countText(count) }));
  return [...new Set(modelsWithoutPrice), ...amounts];
}

function costNotes({ cost, costParts, priceTable, translate }) {
  const items = leftOutTexts(costParts, translate).join(', ');
  const countedWith = costParts.at(-1) ?? priceTable;
  const version = countedWith ? versionText(countedWith) : '';
  return [
    items ? element('p', { className: 'hint' }, translate(cost === null ? 'metrics.noPrice' : 'metrics.leftOut', { items })) : null,
    version ? element('p', { className: 'hint price-table' }, translate('metrics.priceTable', { version })) : null,
  ].filter(Boolean);
}

function metricRows(summary, translate) {
  return [
    ['metrics.connect', secondsText(summary.connectMs, translate)],
    ['metrics.lastLatency', secondsText(summary.lastLatencyMs, translate)],
    ['metrics.averageLatency', secondsText(summary.averageLatencyMs, translate)],
    ['metrics.firstTranscript', secondsText(summary.averageFirstTranscriptMs, translate)],
    ['metrics.botTurns', String(summary.botTurns)],
    ['metrics.interruptions', String(summary.interruptions)],
    ['metrics.sessionTime', secondsText(summary.sessionSeconds * 1000, translate, 1)],
    ['metrics.contextRatio', typeof summary.contextRatio === 'number' ? `${Math.round(summary.contextRatio * 100)}%` : null],
  ];
}

function rowElements(rows, translate) {
  return rows.flatMap(([labelKey, value]) => [element('dt', {}, translate(labelKey)), element('dd', {}, value ?? translate('metrics.empty'))]);
}

export function metricsList({ summary, translate, hiddenLabelKeys = [] }) {
  const rows = metricRows(summary, translate).filter(([labelKey]) => !hiddenLabelKeys.includes(labelKey));
  return element('dl', { className: 'metrics' }, rowElements(rows, translate));
}

export function renderMetricsPanel(container, { summary, cost, costParts = [], priceTable = null, onOpenUsage = null, translate }) {
  const costTotal = costText({ dollars: cost, parts: costParts }, translate);
  const costLink =
    onOpenUsage &&
    element(
      'button',
      { type: 'button', className: 'text-link', title: translate('usage.open'), onClick: onOpenUsage },
      costTotal ?? translate('metrics.empty'),
    );
  container.replaceChildren(
    element('h2', {}, translate('metrics.title')),
    element('dl', { className: 'metrics' }, [
      ...rowElements([...metricRows(summary, translate), ['metrics.cost', costLink ?? costTotal]], translate),
      ...costLines(costParts, translate),
      ...rowElements([...tokenRows(costParts), ...(summary.toolCalls ? toolRows(summary, translate) : [])], translate),
    ]),
    ...costNotes({ cost, costParts, priceTable, translate }),
  );
}
