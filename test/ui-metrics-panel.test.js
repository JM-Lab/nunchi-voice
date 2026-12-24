import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTranslator } from '../src/i18n/index.js';
import { createMetrics } from '../src/lib/metrics.js';
import { renderMetricsPanel } from '../src/ui/metrics-panel.js';
import { installFakeDom, texts } from './helpers/fake-dom.js';

const dom = installFakeDom();
const translate = createTranslator('en');

function valueFor(container, label) {
  const labels = texts(container, 'dt');
  return texts(container, 'dd')[labels.indexOf(label)];
}

test('an idle session shows dashes and zero counts', () => {
  const container = dom.container('div');
  renderMetricsPanel(container, { summary: createMetrics().summary(), cost: null, pricesDate: '2026-11-24', translate });
  assert.equal(valueFor(container, 'Connection time'), '-');
  assert.equal(valueFor(container, 'Replies'), '0');
  assert.equal(valueFor(container, 'Cost estimate'), '-');
  assert.match(texts(container, 'p')[0], /2026-11-24/);
});

test('recorded events turn into seconds, percent and dollars', () => {
  const metrics = createMetrics();
  [
    { type: 'state', state: 'ready', at: 430 },
    { type: 'vad.start', at: 1000 },
    { type: 'user.partial', at: 1780 },
    { type: 'vad.stop', at: 2000 },
    { type: 'audio.out.start', turnId: 'r1', at: 2640 },
    { type: 'interrupted', turnId: 'r1', at: 3000 },
    { type: 'usage', usage: { contextRatio: 0.16 }, at: 3100 },
  ].forEach((event) => metrics.record(event));
  const container = dom.container('div');
  renderMetricsPanel(container, { summary: metrics.summary(), cost: 0.0123456, pricesDate: '2026-11-24', translate });
  assert.equal(valueFor(container, 'Connection time'), '0.43s');
  assert.equal(valueFor(container, 'Last reply delay'), '0.64s');
  assert.equal(valueFor(container, 'Time to first transcript'), '0.78s');
  assert.equal(valueFor(container, 'Interruptions'), '1');
  assert.equal(valueFor(container, 'Context used'), '16%');
  assert.equal(valueFor(container, 'Cost estimate'), '$0.0123');
  assert.equal(valueFor(container, 'Session time'), '3.1s');
});
