import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SUPPORTED_LANGUAGES } from '../src/i18n/index.js';
import { mockContentFor } from '../src/i18n/mock-content.js';
import { createSampleTools } from '../src/lib/sample-tools.js';

const NOON_UTC = new Date('2026-12-26T12:00:00Z');

function runTool(name, args, options) {
  return createSampleTools(options)
    .find((tool) => tool.name === name)
    .run(args);
}

test('the clock answers for the zone it is asked about', () => {
  const answer = runTool('get_current_time', { timeZone: 'Asia/Seoul' }, { now: () => NOON_UTC });
  assert.equal(answer.timeZone, 'Asia/Seoul');
  assert.match(answer.localTime, /26 December 2026.*21:00:00/);
  assert.equal(answer.utc, NOON_UTC.toISOString());
  assert.throws(() => runTool('get_current_time', { timeZone: 'Nowhere/Town' }), RangeError);
});

test('dice stay inside their limits whatever the model asks for', () => {
  const highest = { random: () => 0.999 };
  assert.deepEqual(runTool('roll_dice', { count: 2 }, highest), { rolls: [6, 6], total: 12, sides: 6 });
  assert.equal(runTool('roll_dice', { count: 5000, sides: 1e9 }, highest).total, 1000);
  assert.deepEqual(runTool('roll_dice', { count: 'many', sides: null }, { random: () => 0 }), { rolls: [1], total: 1, sides: 6 });
});

test('the weather is the same every time, says it is a sample, and matches the demo line', () => {
  const weather = runTool('get_sample_weather', { city: 'Busan' });
  assert.deepEqual(runTool('get_sample_weather', { city: 'Busan' }), weather);
  assert.equal(weather.sample, true);
  assert.throws(() => runTool('get_sample_weather', {}), /city/);
  for (const language of SUPPORTED_LANGUAGES) {
    const { tool, args } = mockContentFor(language).toolScene;
    assert.deepEqual(runTool(tool, args), { city: 'Seoul', sky: 'clear', temperatureC: 21, sample: true }, language);
  }
});
