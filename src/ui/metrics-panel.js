import { element } from './dom.js';
import { dollarsText, secondsText } from './format.js';

function toolRows(summary, translate) {
  return [
    ['metrics.toolCalls', String(summary.toolCalls)],
    ['metrics.averageToolTime', secondsText(summary.averageToolMs, translate)],
  ];
}

function metricRows(summary, cost, translate) {
  return [
    ['metrics.connect', secondsText(summary.connectMs, translate)],
    ['metrics.lastLatency', secondsText(summary.lastLatencyMs, translate)],
    ['metrics.averageLatency', secondsText(summary.averageLatencyMs, translate)],
    ['metrics.firstTranscript', secondsText(summary.averageFirstTranscriptMs, translate)],
    ['metrics.botTurns', String(summary.botTurns)],
    ['metrics.interruptions', String(summary.interruptions)],
    ['metrics.sessionTime', secondsText(summary.sessionSeconds * 1000, translate, 1)],
    ['metrics.contextRatio', typeof summary.contextRatio === 'number' ? `${Math.round(summary.contextRatio * 100)}%` : null],
    ['metrics.cost', dollarsText(cost)],
    ...(summary.toolCalls ? toolRows(summary, translate) : []),
  ];
}

export function renderMetricsPanel(container, { summary, cost, pricesDate, translate }) {
  const rows = metricRows(summary, cost, translate).flatMap(([labelKey, value]) => [
    element('dt', {}, translate(labelKey)),
    element('dd', {}, value ?? translate('metrics.empty')),
  ]);
  container.replaceChildren(
    element('h2', {}, translate('metrics.title')),
    element('dl', { className: 'metrics' }, rows),
    element('p', { className: 'hint' }, translate('metrics.costNote', { date: pricesDate })),
  );
}
