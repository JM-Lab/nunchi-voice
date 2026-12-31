import { turnIcon } from './comparison-lane-card.js';
import { element, replaceKeepingFocus } from './dom.js';
import { MIDDLE_DOT, dollarsText, secondsText } from './format.js';
import { iconButton, labelWithIcon } from './icons.js';

function scriptItem(turn, index, { translate, isLocked, onRemoveTurn }) {
  const kindText = [translate(`compare.kind.${turn.kind}`), secondsText(turn.clipMs, translate, 1)].filter(Boolean).join(MIDDLE_DOT);
  const text = element('div', { className: 'compare-script-text' }, [element('span', {}, turn.text), element('span', { className: 'compare-note' }, kindText)]);
  const removeButton = iconButton('close', translate('compare.removeTurn', { turn: index + 1 }), { disabled: isLocked, onClick: () => onRemoveTurn(turn) });
  return element('li', {}, element('div', {}, [text, removeButton]));
}

function scriptSection(props) {
  const { translate, script, isLocked, canRunAgain, onRunAgain } = props;
  if (!script.length) return null;
  return element('section', { className: 'block' }, [
    element('div', { className: 'compare-section-head' }, [
      element('h2', {}, translate('compare.script')),
      element('button', { type: 'button', disabled: isLocked || !canRunAgain, onClick: onRunAgain }, labelWithIcon('refresh', translate('compare.runAgain'))),
    ]),
    element(
      'ol',
      { className: 'compare-script' },
      script.map((turn, index) => scriptItem(turn, index, props)),
    ),
  ]);
}

function runPicker({ translate, idFor, runs, runId, isLocked, onChooseRun }) {
  if (runs.length < 2) return null;
  return element('div', { className: 'field' }, [
    element('label', { for: idFor('comparison-run') }, translate('compare.run')),
    element(
      'select',
      { id: idFor('comparison-run'), disabled: isLocked, onChange: (event) => onChooseRun(event.target.value) },
      runs.map(({ id, label }) => element('option', { value: id, selected: id === runId }, label)),
    ),
  ]);
}

function cellText(result, translate) {
  if (!result) return '';
  if (result.status !== 'done') return translate(`compare.status.${result.status}`);
  return secondsText(result.delayMs, translate) ?? translate('metrics.empty');
}

function averageCell(delayMs, translate) {
  return element('td', {}, secondsText(delayMs, translate) ?? '');
}

function summaryTable({ turns, rows }, translate) {
  const has = (kind) => rows.some(({ averages }) => averages[kind] !== null);
  const heading = (content) => element('th', { scope: 'col' }, content);
  return element('div', { className: 'compare-table' }, [
    element('table', {}, [
      element(
        'thead',
        {},
        element('tr', {}, [
          heading(translate('compare.profile')),
          ...turns.map((turn, index) => heading([String(index + 1), ...turnIcon(turn.kind, translate)])),
          has('typed') ? heading(translate('compare.averageTyped')) : null,
          has('voice') ? heading(translate('compare.averageVoice')) : null,
          heading(translate('metrics.cost')),
        ]),
      ),
      element(
        'tbody',
        {},
        rows.map(({ profile, cells, averages, cost }) =>
          element('tr', {}, [
            element('th', { scope: 'row' }, profile.name),
            ...cells.map((result) => element('td', {}, cellText(result, translate))),
            has('typed') ? averageCell(averages.typed, translate) : null,
            has('voice') ? averageCell(averages.voice, translate) : null,
            element('td', {}, dollarsText(cost, translate) ?? ''),
          ]),
        ),
      ),
    ]),
  ]);
}

export function renderComparisonReport(container, props) {
  const { translate, summary } = props;
  const hasResults = summary.turns.length > 0;
  replaceKeepingFocus(
    container,
    [
      scriptSection(props),
      hasResults
        ? element('section', { className: 'block' }, [element('h2', {}, translate('compare.results')), runPicker(props), summaryTable(summary, translate)])
        : null,
    ].filter(Boolean),
  );
}
