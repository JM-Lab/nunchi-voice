import { OTHER_MODELS, startOfKey, unitOfKey } from '../lib/usage-summary.js';
import { element } from './dom.js';
import { countText, dollarsText } from './format.js';
import { durationText } from './history-panel.js';

const HOUR_SECONDS = 3600;
const MINUTE_SECONDS = 60;
const ROUND_STEPS = [1, 2, 2.5, 5, 10];
const MOST_LABELS = { hour: 4, day: 6, month: 4 };
const TICK_SHARES = [0, 0.5, 1];
const ARROW_STEPS = { ArrowLeft: -1, ArrowRight: 1 };
const AXIS_DATES = { hour: { hour: 'numeric' }, day: { month: 'numeric', day: 'numeric' }, month: { year: 'numeric', month: 'short' } };
const FULL_DATES = {
  hour: { month: 'long', day: 'numeric', hour: 'numeric' },
  day: { month: 'long', day: 'numeric', weekday: 'long' },
  month: { year: 'numeric', month: 'long' },
};
const RANGE_DATES = {
  hour: { month: 'short', day: 'numeric', hour: 'numeric' },
  day: { month: 'short', day: 'numeric' },
  month: { year: 'numeric', month: 'short' },
};
const TIME_UNITS = [
  { seconds: HOUR_SECONDS, labelKey: 'usage.axisHours' },
  { seconds: MINUTE_SECONDS, labelKey: 'usage.axisMinutes' },
  { seconds: 1, labelKey: 'usage.axisSeconds' },
];
const axisDollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 0, maximumSignificantDigits: 3 });
const axisTokens = new Intl.NumberFormat('en-US', { notation: 'compact', maximumSignificantDigits: 3 });

export function timeText(seconds, translate) {
  if (seconds === null) return null;
  if (seconds < HOUR_SECONDS) return durationText(seconds * 1000, translate);
  const minutes = Math.floor(seconds / MINUTE_SECONDS);
  return translate('usage.hours', { hours: Math.floor(minutes / MINUTE_SECONDS), minutes: minutes % MINUTE_SECONDS });
}

export function tokensText(tokens) {
  return tokens === null ? null : countText(tokens);
}

const MEASURES = [
  {
    name: 'dollars',
    labelKey: 'metrics.cost',
    text: (totals, translate) => dollarsText(totals, translate),
    scale: () => ({ per: 1, tickText: axisDollars.format }),
  },
  { name: 'tokens', labelKey: 'usage.tokens', text: ({ tokens }) => tokensText(tokens), scale: () => ({ per: 1, tickText: axisTokens.format }) },
  {
    name: 'seconds',
    labelKey: 'usage.time',
    text: ({ seconds }, translate) => timeText(seconds, translate),
    scale: (highest, translate) => {
      const unit = TIME_UNITS.find(({ seconds }) => highest >= seconds) ?? TIME_UNITS.at(-1);
      return { per: unit.seconds, tickText: (count) => translate(unit.labelKey, { count }) };
    },
  },
];

export function roundTop(value) {
  const power = 10 ** Math.floor(Math.log10(value));
  return ROUND_STEPS.find((step) => step * power >= value) * power;
}

function emptyMeasure(measure, translate) {
  const { tickText } = measure.scale(0, translate);
  return { ...measure, top: 1, ticks: TICK_SHARES.map((share) => ({ share, text: share === 0 ? tickText(0) : '' })) };
}

function shownMeasures({ rows, buckets }, translate) {
  if (!rows.length) return MEASURES.map((measure) => emptyMeasure(measure, translate));
  return MEASURES.map((measure) => ({ ...measure, highest: Math.max(...buckets.map((bucket) => bucket[measure.name] ?? 0)) }))
    .filter(({ highest }) => highest > 0)
    .map((measure) => {
      const { per, tickText } = measure.scale(measure.highest, translate);
      const top = roundTop(measure.highest / per);
      return { ...measure, top: top * per, ticks: TICK_SHARES.map((share) => ({ share, text: tickText(share * top) })) };
    });
}

function percent(share) {
  return `${share * 100}%`;
}

function swatch(color) {
  return element('span', { className: `usage-swatch model-color-${color}`, 'aria-hidden': 'true' });
}

export function modelName({ color, model }) {
  return [swatch(color), model];
}

function scales(measures, translate) {
  return element(
    'div',
    { className: 'usage-scales', 'aria-hidden': 'true' },
    measures.map(({ name, labelKey, ticks }) =>
      element('div', { className: `usage-plot ${name}` }, [
        element('span', { className: 'usage-plot-title' }, translate(labelKey)),
        ...ticks.map(({ share, text }) => element('span', { className: 'usage-tick', style: `bottom: ${percent(share)}` }, element('span', {}, text))),
      ]),
    ),
  );
}

function stack({ name, top }, bucket) {
  const segments = bucket.models.filter((model) => model[name] > 0);
  return element(
    'span',
    { className: `usage-plot ${name}` },
    element(
      'span',
      { className: 'usage-stack' },
      segments.map((model) => element('span', { className: `usage-segment model-color-${model.color}`, style: `height: ${percent(model[name] / top)}` })),
    ),
  );
}

export function dateText({ start }, unit, translate, formats = FULL_DATES) {
  return new Intl.DateTimeFormat(translate.language, formats[unit]).format(start);
}

export function rangeText({ from, to }, translate) {
  const unit = unitOfKey(from);
  const text = (key, formats) => dateText({ start: startOfKey(key) }, unit, translate, formats);
  return from === to ? text(from) : translate('usage.range', { from: text(from, RANGE_DATES), to: text(to, RANGE_DATES) });
}

export function modelButton({ line, name = line.model, control, selectedModel, onModel }) {
  return element(
    'button',
    {
      type: 'button',
      className: 'usage-model',
      dataset: { control },
      'aria-pressed': String(line.model === selectedModel),
      onClick: () => onModel(line.model),
    },
    modelName({ color: line.color, model: name }),
  );
}

export function dimmedClass({ model }, selectedModel) {
  return selectedModel && model !== selectedModel ? 'dimmed' : '';
}

export function usageChart({ summary, translate, periodText, pointedAt, onPoint, onRange, selectedModel, onModel, notice = null }) {
  const { unit, buckets, models } = summary;
  const measures = shownMeasures(summary, translate);
  const labelEvery = Math.ceil(buckets.length / MOST_LABELS[unit]);
  const firstLabel = unit === 'hour' ? 0 : (buckets.length - 1) % labelEvery;
  const heading = element('h3');
  const costs = models.map(() => element('span', { className: 'usage-value' }));
  const pointedTotals = element('dl', { className: 'metrics' });
  const readout = element('div', { className: 'usage-readout' }, [
    heading,
    element(
      'ul',
      { className: 'usage-legend' },
      models.map((line, position) => element('li', { className: dimmedClass(line, selectedModel) }, [legendName(line), costs[position]])),
    ),
    pointedTotals,
  ]);
  const summaryOf = (bucket) => measures.map(({ labelKey, text }) => `${translate(labelKey)} ${text(bucket, translate) ?? translate('metrics.empty')}`);
  const drag = { from: null, isPressed: false, reached: null };
  const columns = buckets.map((bucket, index) =>
    element(
      'button',
      {
        type: 'button',
        className: 'usage-bucket',
        dataset: { control: `bucket ${bucket.key}` },
        'aria-label': `${dateText(bucket, unit, translate)}: ${summaryOf(bucket).join(', ')}`,
        onPointerdown: (event) => press(event, index),
        onPointerenter: () => {
          point(index);
          if (drag.isPressed) mark(index);
        },
        onFocus: () => point(index),
        onClick: () => pick(index),
        onBlur: () => point(-1),
        onKeydown: (event) => walk(event, index),
      },
      [
        ...measures.map((measure) => stack(measure, bucket)),
        element('span', { className: 'usage-bucket-date' }, index % labelEvery === firstLabel ? dateText(bucket, unit, translate, AXIS_DATES) : ''),
      ],
    ),
  );

  function legendName(line) {
    if (line.color === OTHER_MODELS) return element('span', { className: 'usage-model' }, modelName({ ...line, model: translate('usage.otherModels') }));
    return modelButton({ line, control: `legend ${line.model}`, selectedModel, onModel });
  }

  function mark(index) {
    drag.reached = index;
    const [first, last] = [drag.from ?? index, index].sort((earlier, later) => earlier - later);
    columns.forEach((column, position) => column.classList.toggle('picked', drag.from !== null && position >= first && position <= last));
  }

  function letGo() {
    Object.assign(drag, { from: null, isPressed: false });
    mark(null);
  }

  function press(event, index) {
    if (event.button) return;
    if (event.target.hasPointerCapture?.(event.pointerId)) event.target.releasePointerCapture(event.pointerId);
    Object.assign(drag, { from: index, isPressed: true });
    mark(index);
  }

  function pick(index) {
    const [first, last] = [drag.from ?? index, index].sort((earlier, later) => earlier - later);
    letGo();
    onRange({ from: buckets[first].key, to: buckets[last].key });
  }

  function release() {
    const { from, isPressed, reached } = drag;
    drag.isPressed = false;
    if (isPressed && reached !== from) pick(reached);
  }

  function walk(event, index) {
    if (event.key === 'Escape') return letGo();
    const next = index + ARROW_STEPS[event.key];
    if (!columns[next]) return;
    drag.from = event.shiftKey ? (drag.from ?? index) : null;
    columns[next].focus();
    mark(next);
  }

  function renderReadout(pointed) {
    heading.textContent = pointed ? dateText(pointed, unit, translate) : periodText;
    models.forEach(({ color }, position) => {
      const shown = pointed ? pointed.models.find((candidate) => candidate.color === color) : models[position];
      costs[position].textContent = dollarsText(shown ?? {}, translate) ?? translate('metrics.empty');
    });
    pointedTotals.replaceChildren(
      ...(pointed
        ? measures.flatMap(({ labelKey, text }) => [
            element('dt', {}, translate(labelKey)),
            element('dd', {}, text(pointed, translate) ?? translate('metrics.empty')),
          ])
        : []),
    );
  }

  function point(index) {
    columns.forEach((column, position) => {
      column.classList.toggle('pointed', position === index);
      column.tabIndex = position === (index < 0 ? columns.length - 1 : index) ? 0 : -1;
    });
    renderReadout(buckets[index]);
    onPoint(buckets[index]?.key ?? null);
  }

  function leave() {
    if (drag.isPressed) letGo();
    point(columns.indexOf(readout.getRootNode().activeElement));
  }

  point(buckets.findIndex((bucket) => bucket.key === pointedAt));

  return element('div', { className: 'usage-overview' }, [
    element('div', { className: 'usage-chart', role: 'group', 'aria-label': translate('usage.chart') }, [
      scales(measures, translate),
      element('div', { className: 'usage-buckets', onPointerup: release, onPointerleave: leave, onPointercancel: letGo }, columns),
      notice,
    ]),
    readout,
  ]);
}
