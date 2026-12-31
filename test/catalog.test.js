import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ADAPTERS, findAdapter } from '../src/adapters/index.js';
import { MODEL_PRICES, PRICE_TABLE_DATE } from '../src/data/engines.js';
import { PLATFORMS } from '../src/adapters/index.js';
import { createCatalog } from '../src/lib/catalog.js';

const ADAPTER_IDS = ADAPTERS.map((adapter) => adapter.id);
const catalogWith = (overrides) => createCatalog({ overrides, builtInPlatforms: PLATFORMS, adapterIds: ADAPTER_IDS });
const modelIds = (platform) => platform.models.map((model) => model.id);

test('every model on a platform points at an adapter whose model list has it', () => {
  for (const platform of PLATFORMS) {
    for (const model of platform.models) {
      const modelField = findAdapter(model.adapterId).fields.find((field) => field.key === 'model');
      assert.ok(modelField.options.includes(model.id), `${platform.id}/${model.id}`);
    }
  }
});

test('choosing a model picks its adapter and an unknown model falls back to the first', () => {
  const catalog = catalogWith();
  assert.equal(catalog.findModel('openai', 'gpt-live-1').adapterId, 'openai-live');
  assert.equal(catalog.findModel('openai', 'gpt-realtime-2.1-mini').adapterId, 'openai-realtime');
  assert.equal(catalog.findModel('openai', null).id, 'gpt-realtime-2.1');
  assert.equal(catalog.findModel('missing-platform', null).id, 'gemini-4-live', 'google comes first because it has a free tier');
  assert.equal(catalog.hasPlatform('missing-platform'), false);
});

test('a host can choose and order the platforms, and a list with nothing known keeps them all', () => {
  assert.deepEqual(
    catalogWith({ platforms: ['openai', 'google', 'openai'] }).platforms.map((platform) => platform.id),
    ['openai', 'google'],
  );
  assert.deepEqual(
    catalogWith({ platforms: ['openai', 'xai'] }).platforms.map((platform) => platform.id),
    ['openai'],
  );
  assert.deepEqual(
    catalogWith({ platforms: ['xai'] }).platforms.map((platform) => platform.id),
    ['google', 'openai'],
  );
  assert.equal(catalogWith({ platforms: ['openai'] }).freeKeyUrl, null, 'no platform left with a free tier');
});

test('a host model list replaces the built-in one and keeps only models with a known engine', () => {
  const catalog = catalogWith({
    models: {
      google: ['gemini-3.9-live', 'gemini-3.8-live', 'gemini-3.9-live', { id: '  ' }],
      openai: [
        'gpt-realtime-3',
        { id: 'gpt-live-2', adapterId: 'openai-live' },
        { id: 'gpt-x', adapterId: 'made-up' },
        { id: 'gemini-x', adapterId: 'gemini-live' },
        'gpt-realtime-2.1-mini',
      ],
    },
  });
  const google = catalog.findPlatform('google');
  assert.deepEqual(modelIds(google), ['gemini-3.9-live', 'gemini-3.8-live']);
  assert.equal(google.models[0].adapterId, 'gemini-live', 'a platform with one engine takes new model names');
  const openai = catalog.findPlatform('openai');
  assert.deepEqual(
    modelIds(openai),
    ['gpt-live-2', 'gpt-realtime-2.1-mini'],
    'a new name needs its adapterId, and only an engine of that platform, so a key never goes to another company',
  );
  assert.deepEqual(catalog.modelIdsFor('gemini-live'), ['gemini-3.9-live', 'gemini-3.8-live']);
  assert.deepEqual(
    catalogWith({ models: { google: ['', null] } }).findPlatform('google').models,
    PLATFORMS[0].models,
    'nothing usable keeps the built-in list',
  );
});

test('only the engines of the chosen platforms count as in use', () => {
  assert.deepEqual(catalogWith({ platforms: ['google'] }).adapterIdsInUse(), ['gemini-live']);
  assert.deepEqual(catalogWith().adapterIdsInUse().sort(), [...ADAPTER_IDS].sort());
});

test('an injected price wins over the built-in table and an unknown model has none', () => {
  const custom = { audioInputPerMillion: 1, textInputPerMillion: 1, audioOutputPerMillion: 2, textOutputPerMillion: 2 };
  const catalog = catalogWith({ prices: { 'gemini-3.8-live': custom }, pricesDate: '2027-01-01' });
  const { prices, pricesDate } = catalog.priceBook.current();
  assert.deepEqual(prices['gemini-3.8-live'], custom);
  assert.deepEqual(prices['gpt-realtime-2.1'], MODEL_PRICES['gpt-realtime-2.1']);
  assert.equal(prices['made-up-model'], undefined);
  assert.equal(pricesDate, '2027-01-01');
  assert.equal(catalogWith().priceBook.current().pricesDate, PRICE_TABLE_DATE);
});
