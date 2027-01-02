import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ADAPTERS, PLATFORMS } from '../src/adapters/index.js';
import { createTranslator } from '../src/i18n/index.js';
import { createCatalog } from '../src/lib/catalog.js';
import { createMetrics } from '../src/lib/metrics.js';
import { createSetup } from '../src/lib/setup.js';
import { createComparisonScreen } from '../src/playground/comparison-screen.js';
import { createBrowserDatabase } from '../src/storage/browser-database.js';
import { CLIPS, COMPARISONS, createComparisonStore } from '../src/storage/comparison-store.js';
import { installFakeAudio } from './helpers/fake-audio.js';
import { settle } from './helpers/fake-browser.js';
import { findByText, installFakeDom, texts } from './helpers/fake-dom.js';
import { createFakeIndexedDB } from './helpers/fake-indexed-db.js';
import { installFakeRecording } from './helpers/fake-recording.js';
import { createManualClock } from './helpers/manual-clock.js';

const dom = installFakeDom();
installFakeAudio();
const translate = createTranslator('en');
const catalog = createCatalog({ overrides: {}, builtInPlatforms: PLATFORMS, adapterIds: ADAPTERS.map(({ id }) => id) });
const newSetup = () => createSetup({ builtInAdapters: ADAPTERS, catalog, fieldOverrides: {}, microphoneFields: [], storedMicrophone: {} });

function fakeRunnerFactory(seen, answers) {
  return ({ onEvent: hearEvent, onRaw, onCost, onEnd, sessionAudio }) => {
    const onEvent = (event) => hearEvent(event, createMetrics().summary());
    let state = 'idle';
    let engine = null;
    let dollars = 0.01;
    function end() {
      state = 'closed';
      sessionAudio.end();
      onEnd(null);
    }
    return {
      isActive: () => ['ready', 'closing'].includes(state),
      state: () => state,
      cost: () => dollars,
      costParts: () => [{ missing: engine.settings.model === 'gemini-4-live' ? ['otherInputPerMillion'] : [] }],
      start: (started) => {
        engine = started;
        seen.usageIds.push(started.usageIds);
        seen.emit = onEvent;
        seen.starts.push([engine.settings.model, engine.connectionMode]);
        state = 'ready';
        sessionAudio.beginPcmPlayback();
        onRaw({ direction: 'client', message: { type: 'session.start' }, at: 0 });
        onEvent({ type: 'state', state });
      },
      stop: ({ immediate = false } = {}) => {
        if (state === 'ready' && answers.sayGoodbye && !immediate) {
          state = 'closing';
          seen.goodbyes.push(() => {
            dollars = 0.14;
            onCost(dollars);
            end();
          });
          return;
        }
        if (['ready', 'closing'].includes(state)) end();
      },
      sendText: (text) => {
        seen.typed.push([engine.settings.model, text]);
        if (answers.areHeld) return true;
        queueMicrotask(() => {
          onEvent({ type: 'bot.final', turnId: text, text: `${engine.settings.model} heard ${text}` });
          onCost(0.01);
        });
        return true;
      },
    };
  };
}

async function openScreen({
  indexedDB = createFakeIndexedDB(),
  keys = ['google', 'openai'],
  mode = 'live',
  comparisonId = null,
  canSavePreset = true,
  width = 390,
  split = {},
} = {}) {
  const clock = createManualClock();
  const seen = { starts: [], typed: [], keyAsks: [], presets: [], opened: [], busy: 0, splits: [], usageIds: [], goodbyes: [] };
  const answers = { areHeld: false, sayGoodbye: false };
  const choice = { mode };
  const container = dom.element('main');
  container.clientWidth = width;
  const dialogElement = dom.element('dialog');
  dom.body.append(container, dialogElement);
  const runners = fakeRunnerFactory(seen, answers);
  const screen = createComparisonScreen({
    container,
    dialogElement,
    translate,
    idFor: (name) => `test-${name}`,
    listening: {},
    store: createComparisonStore({ database: createBrowserDatabase({ indexedDB, name: 'screen-test', version: 1, tableNames: [COMPARISONS, CLIPS] }) }),
    catalog,
    credentials: {
      has: (platformId) => keys.includes(platformId),
      needsServer: () => false,
      keyState: () => ({ canEdit: true, hasKey: false }),
    },
    createSetup: newSetup,
    currentSettings: newSetup().snapshot,
    presets: () => seen.presets.map((preset) => ({ id: preset.name, name: preset.name, snapshot: preset })),
    connectionMode: () => choice.mode,
    createRunner: (handlers) => runners(handlers),
    openMicrophone: globalThis.navigator?.mediaDevices?.getUserMedia,
    formatDate: () => 'today',
    adapterLabel: (adapterId) => adapterId,
    askForKey: (ask) => seen.keyAsks.push([ask.platform.id, ask.isForQuestion]),
    onOpenInTalk: (settings) => seen.opened.push(settings.model),
    onSavePreset: canSavePreset ? (preset) => seen.presets.push(preset) : null,
    onBusy: () => {
      seen.busy += 1;
    },
    splits: { read: () => split, write: (shares) => seen.splits.push({ ...shares }) },
    newId: () => crypto.randomUUID(),
    clock,
  });
  await screen.open(comparisonId);
  screen.show();

  const button = (label, within = container) => findByText(within, 'button', label);
  const press = (label, within) => button(label, within).dispatch('click');
  const input = () => container.querySelector('.composer').querySelector('input');

  async function add(platformId, model, name = null) {
    press('Add profile');
    const control = (id) => dialogElement.querySelector(`#test-profile-${id}`);
    control('platform').dispatch('change', { target: { value: platformId } });
    control('model').dispatch('change', { target: { value: model } });
    if (name) {
      control('name').value = name;
      control('name').dispatch('input');
    }
    dialogElement.querySelector('form').dispatch('submit');
    await settle();
  }

  async function finishAnswers(count) {
    for (let i = 0; i < count; i++) {
      await settle();
      clock.advance(4000);
      await settle();
    }
  }

  async function ask(text, answering) {
    input().value = text;
    input().dispatch('input');
    container.querySelector('.composer').dispatch('submit');
    await finishAnswers(answering);
  }

  return {
    screen,
    seen,
    answers,
    choice,
    keys,
    clock,
    indexedDB,
    container,
    dialogElement,
    button,
    press,
    input,
    add,
    ask,
    finishAnswers,
    laneNames: () => container.querySelectorAll('.compare-lane').map((lane) => lane.querySelector('h3').textContent),
    laneBubbles: () => container.querySelectorAll('.compare-lane').map((lane) => texts(lane, '.bubble')),
    problem: () => container.querySelector('.composer-area').querySelectorAll('.hint')[0].textContent,
    status: () => container.querySelector('.compare-status-text').textContent,
    fold: (className) => container.querySelector(className),
    script: () => texts(container, '.compare-script-text'),
  };
}

test('a question goes to every profile in turn, and everything comes back after a reload', async () => {
  const page = await openScreen();
  assert.match(page.container.textContent, /Add the models you want to compare/);
  await page.add('google', 'gemini-4-live');
  await page.add('openai', 'gpt-realtime-2.1', 'Friendly');
  assert.deepEqual(page.laneNames(), ['gemini-4-live', 'Friendly']);
  await page.ask('Are you open?', 2);
  assert.deepEqual(page.seen.typed, [
    ['gemini-4-live', 'Are you open?'],
    ['gpt-realtime-2.1', 'Are you open?'],
  ]);
  assert.match(page.laneBubbles()[1][1], /gpt-realtime-2.1 heard Are you open/);
  assert.equal(page.input().value, '');
  assert.equal(page.screen.isBusy(), false);
  await page.ask('And Sunday?', 2);
  assert.equal(page.seen.starts.length, 2, 'the connections stay');
  assert.equal(page.script().length, 2);

  const again = await openScreen({ indexedDB: page.indexedDB, comparisonId: page.screen.comparisonId() });
  assert.deepEqual(again.laneNames(), ['gemini-4-live', 'Friendly']);
  assert.equal(again.laneBubbles()[0].length, 4);
  assert.match(again.container.querySelector('table').textContent, /\$0.01/);
  assert.equal(again.container.querySelector('table').textContent.match(/or more/g).length, 1, 'only the profile with a price missing');
  assert.equal(page.indexedDB.dump().includes('sk-'), false);
});

test('a missing key is asked for once the question is sent, and the question goes out after it is saved', async () => {
  const page = await openScreen({ keys: ['google'] });
  await page.ask('Hello', 0);
  assert.equal(page.problem(), translate('compare.needProfile'));
  await page.add('openai', 'gpt-live-1.2');
  await page.ask('Hello', 0);
  assert.deepEqual(page.seen.keyAsks, [['openai', true]]);
  assert.equal(page.input().value, 'Hello', 'the question is kept');
  page.keys.push('openai');
  page.screen.continueAfterKey();
  await page.finishAnswers(1);
  assert.equal(page.laneBubbles()[0].length, 2);
  await page.ask('   ', 0);
  assert.equal(page.problem(), translate('compare.emptyQuestion'));
});

test('running the script again keeps the earlier run, and a changed profile leaves its old answers there', async () => {
  const page = await openScreen();
  await page.add('google', 'gemini-4-live');
  await page.ask('One', 1);
  page.press('Edit gemini-4-live');
  page.dialogElement.querySelector('#test-profile-model').dispatch('change', { target: { value: 'gemini-live-1' } });
  page.dialogElement.querySelector('form').dispatch('submit');
  await settle();
  assert.deepEqual(page.laneBubbles(), [[]], 'the changed profile has not answered yet');
  page.press('Run again');
  await page.finishAnswers(1);
  const runs = page.container.querySelector('#test-comparison-run').querySelectorAll('option');
  assert.equal(runs.length, 2);
  assert.match(page.laneBubbles()[0][1], /gemini-live-1 heard One/);
  page.container.querySelector('#test-comparison-run').dispatch('change', { target: { value: runs[0].value } });
  assert.match(page.laneBubbles()[0][1], /gemini-4-live heard One/);
  await page.ask('Two', 1);
  assert.equal(page.laneBubbles()[0].length, 4, 'a new question goes to the latest run');
});

test('stopping ends the turn, leaving ends the connections, and idle ones are said to have ended', async () => {
  const page = await openScreen();
  await page.add('google', 'gemini-4-live');
  await page.add('openai', 'gpt-live-1.2');
  page.answers.areHeld = true;
  await page.ask('Hello', 0);
  assert.equal(page.screen.isBusy(), true);
  assert.match(page.status(), /Turn 1, gemini-4-live \(1 of 2\)/);
  assert.equal(page.button('New comparison').disabled, true);
  page.press('Stop');
  await settle();
  assert.equal(page.screen.isBusy(), false);
  assert.match(page.container.textContent, /skipped/);
  page.answers.areHeld = false;
  await page.ask('Again', 2);
  page.clock.advance(180_000);
  assert.equal(page.status(), translate('compare.idleEnded'));
  page.screen.leave();
  await settle();
  assert.equal(page.clock.pendingCount(), 0);
});

test('comparisons are named, copied without their results, and deleted after a question', async () => {
  const page = await openScreen();
  await page.add('google', 'gemini-4-live');
  await page.ask('One', 1);
  page.press('Rename');
  const naming = page.container.querySelector('.compare-naming');
  naming.querySelector('input').value = 'Prices';
  naming.dispatch('submit');
  page.press('Copy this comparison, with its script and profiles');
  await settle();
  const names = () => texts(page.container.querySelector('#test-comparison'), 'option');
  assert.deepEqual(names(), ['Copy of Prices', 'Prices']);
  assert.deepEqual([page.script().length, page.laneBubbles()], [1, [[]]]);
  page.press('Delete this comparison');
  assert.match(page.container.textContent, /Delete "Copy of Prices"/);
  page.press('Delete');
  await settle();
  assert.deepEqual(names(), ['Prices']);
  assert.equal(page.laneBubbles()[0].length, 2);
  page.press('New comparison');
  await settle();
  assert.deepEqual(names(), ['Comparison 2', 'Prices']);
});

test('a profile opens in Talk and is saved as a preset with its model, and a double is pointed out', async () => {
  const page = await openScreen();
  await page.add('google', 'gemini-4-live');
  page.press('Open gemini-4-live in Talk');
  assert.deepEqual(page.seen.opened, ['gemini-4-live']);
  page.press('Save gemini-4-live as a preset with its model');
  const [preset] = page.seen.presets;
  assert.deepEqual([preset.name, preset.keepsModel, preset.model, preset.platformId], ['gemini-4-live', true, 'gemini-4-live', 'google']);
  page.press('Save gemini-4-live as a preset with its model');
  assert.equal(page.seen.presets[1].name, 'gemini-4-live 2', 'the earlier preset is not replaced');
  assert.match(page.status(), /gemini-4-live 2/);
  page.press('Add profile');
  assert.match(page.dialogElement.textContent, /gemini-4-live already has the same model and settings/);
  assert.equal(page.dialogElement.querySelector('#test-profile-name').value, 'gemini-4-live 2');
  const plain = await openScreen({ canSavePreset: false });
  await plain.add('google', 'gemini-4-live');
  assert.equal(plain.button('Save gemini-4-live as a preset with its model'), null);
});

test('a preset chosen in the profile dialog fills the settings, and one changed by hand is no longer that preset', async () => {
  const { seen, dialogElement, laneNames, press, button } = await openScreen();
  const settings = newSetup();
  settings.selectPlatform('openai');
  settings.selectModel('gpt-realtime-2.1');
  settings.change('instructions', 'Be brief.');
  seen.presets.push({ name: 'Short answers', ...settings.snapshot() });
  const control = (id) => dialogElement.querySelector(`#test-profile-${id}`);
  const chosen = (id) =>
    control(id)
      .querySelectorAll('option')
      .find((option) => option.selected).value;
  press('Add profile');
  control('preset').dispatch('change', { target: { value: 'Short answers' } });
  assert.deepEqual([chosen('preset'), chosen('platform'), control('name').value], ['Short answers', 'openai', 'gpt-realtime-2.1']);
  assert.equal(control('field-instructions').value, 'Be brief.');
  control('preset').value = chosen('preset');
  control('field-instructions').dispatch('input', { target: { value: 'Be calm.' } });
  assert.equal(control('preset').value, '');
  dialogElement.querySelector('form').dispatch('submit');
  await settle();
  assert.deepEqual(laneNames(), ['gpt-realtime-2.1']);
  button('Edit gpt-realtime-2.1').dispatch('click');
  assert.equal(control('field-instructions').value, 'Be calm.');
});

test('a profile without a name is not added until it has one', async () => {
  const { dialogElement, laneNames, press } = await openScreen();
  const nameField = () => dialogElement.querySelector('#test-profile-name');
  press('Add profile');
  nameField().value = '  ';
  nameField().dispatch('input');
  dialogElement.querySelector('form').dispatch('submit');
  assert.equal(dialogElement.querySelector('#test-profile-error').textContent, translate('compare.profileNameEmpty'));
  assert.deepEqual([dialogElement.open, laneNames()], [true, []]);
  nameField().value = 'Calm';
  nameField().dispatch('input');
  dialogElement.querySelector('form').dispatch('submit');
  await settle();
  assert.deepEqual([dialogElement.open, laneNames()], [false, ['Calm']]);
});

test('a recorded question is kept as a clip, and removing its turn after a run keeps it for that run', async () => {
  const fake = installFakeRecording({ bytes: Array.from({ length: 24_000 }, (unused, index) => (index > 6000 && index < 18_000 ? 200 : 0)) });
  const page = await openScreen({ mode: 'mock' });
  await page.add('google', 'gemini-4-live');
  page.press('Record a question');
  await settle();
  fake.recording.lastWords = 'Are you open?';
  page.press('Finish recording');
  await settle();
  assert.equal(page.input().value, 'Are you open?');
  await page.ask('Are you open now?', 1);
  assert.deepEqual(page.seen.typed, [['gemini-4-live', 'Are you open now?']], 'a line without a microphone gets the words');
  assert.match(page.laneBubbles()[0][0], /Are you open now/);
  assert.match(page.container.textContent, /Sent as text/);
  assert.match(page.script()[0], /recorded · 0.\ds/);
  page.press('Remove turn 1');
  await settle();
  assert.equal(page.script().length, 0);
  assert.equal(page.laneBubbles()[0].length, 2);
  assert.match(page.indexedDB.dump(), /audio\/webm/);
});

test('nothing runs while a question is being recorded, and leaving keeps the question that was written', async () => {
  installFakeRecording();
  const page = await openScreen();
  await page.add('google', 'gemini-4-live');
  await page.ask('One', 1);
  page.input().value = 'Next question';
  page.input().dispatch('input');
  page.press('Record a question');
  await settle();
  assert.equal(page.button('Run again').disabled, true);
  page.press('Run again');
  assert.equal(page.screen.isBusy(), false);
  page.screen.leave();
  assert.equal(page.input().value, 'Next question');
  assert.equal(page.button('Run again').disabled, false);
});

test('a refusal goes away with its cause', async () => {
  const page = await openScreen();
  await page.ask('Hello', 0);
  assert.equal(page.problem(), translate('compare.needProfile'));
  await page.add('google', 'gemini-4-live');
  assert.equal(page.problem(), '');
  await page.ask('Hello', 1);
  page.keys.length = 0;
  page.screen.changeConnection();
  page.press('Run again');
  assert.deepEqual(page.seen.keyAsks, [['google', true]]);
});

test('a renamed profile keeps its connection and still shows the words as they come', async () => {
  const page = await openScreen();
  await page.add('google', 'gemini-4-live');
  await page.ask('One', 1);
  page.press('Edit gemini-4-live');
  page.dialogElement.querySelector('#test-profile-name').value = 'Fast';
  page.dialogElement.querySelector('form').dispatch('submit');
  await settle();
  page.answers.areHeld = true;
  await page.ask('Two', 0);
  await settle();
  assert.equal(page.seen.starts.length, 1);
  page.seen.emit({ type: 'bot.partial', turnId: 'later', delta: 'So far' });
  assert.match(page.laneBubbles()[0].at(-1), /So far/);
  page.screen.leave();
});

test('two tabs on one comparison keep what each of them added', async () => {
  const first = await openScreen();
  await first.add('google', 'gemini-4-live');
  await first.ask('Seed', 1);
  const second = await openScreen({ indexedDB: first.indexedDB });
  await first.ask('From the first tab', 1);
  await second.ask('From the second tab', 1);
  assert.equal(second.script().length, 3);
  const later = await openScreen({ indexedDB: first.indexedDB });
  assert.equal(later.script().length, 3);
});

test('a run made in another tab meanwhile is kept, and does not take the answers of this one', async () => {
  const first = await openScreen();
  await first.add('google', 'gemini-4-live');
  await first.ask('Seed', 1);
  const second = await openScreen({ indexedDB: first.indexedDB });
  second.press('Run again');
  await second.finishAnswers(1);
  first.press('Run again');
  await first.finishAnswers(1);
  assert.match(first.laneBubbles()[0][1], /heard Seed/);
  assert.match(first.container.querySelector('.compare-table').textContent, /\$0\.01/);
  const runs = first.indexedDB.rowsOf('screen-test', COMPARISONS)[0].runs;
  assert.equal(runs.length, 3);
  assert.deepEqual(
    runs.map(({ results, costs }) => [Object.keys(results).length, Object.keys(costs).length]),
    [
      [1, 1],
      [1, 1],
      [1, 1],
    ],
  );
});

test('what a connection reports as it says goodbye is counted for its own run, also after another comparison was opened', async () => {
  const page = await openScreen();
  await page.add('openai', 'gpt-live-1.2');
  await page.ask('One', 1);
  page.answers.sayGoodbye = true;
  page.press('Run again');
  await page.finishAnswers(1);
  page.seen.goodbyes.shift()();
  await settle();
  const costs = () => page.indexedDB.rowsOf('screen-test', COMPARISONS)[0].runs.map((run) => Object.values(run.costs)[0].dollars);
  assert.deepEqual(
    costs().map((dollars) => dollars.toFixed(2)),
    ['0.14', '0.01'],
  );
  assert.deepEqual(
    page.seen.usageIds.map(({ groupId }) => groupId),
    page.indexedDB.rowsOf('screen-test', COMPARISONS)[0].runs.map(({ id }) => id),
    'the usage of a session says which run it belongs to',
  );
  page.press('New comparison');
  await settle();
  page.seen.goodbyes.shift()();
  await settle();
  assert.deepEqual(
    costs().map((dollars) => dollars.toFixed(2)),
    ['0.14', '0.14'],
  );
  assert.deepEqual(page.laneNames(), [], 'the comparison on the screen stays');
});

test('a late cost stays when the same profile is already asked again in the same run', async () => {
  const page = await openScreen();
  await page.add('openai', 'gpt-live-1.2');
  await page.ask('One', 1);
  page.answers.sayGoodbye = true;
  for (const mode of ['mock', 'live']) {
    page.choice.mode = mode;
    page.screen.changeConnection();
  }
  await page.ask('Two', 0);
  page.seen.goodbyes.shift()();
  await page.finishAnswers(1);
  const [run] = page.indexedDB.rowsOf('screen-test', COMPARISONS)[0].runs;
  assert.equal(Object.values(run.costs)[0].dollars.toFixed(2), '0.15');
});

test('two tabs that ask within the same run keep the answers and the costs of both', async () => {
  const first = await openScreen();
  await first.add('google', 'gemini-4-live');
  await first.ask('Seed', 1);
  const second = await openScreen({ indexedDB: first.indexedDB });
  await first.ask('From the first tab', 1);
  await second.ask('From the second tab', 1);
  await first.ask('Once more', 1);
  const [comparison] = first.indexedDB.rowsOf('screen-test', COMPARISONS);
  const [run] = comparison.runs;
  assert.deepEqual([comparison.runs.length, run.turns.length, Object.keys(run.results).length], [1, 4, 4]);
  assert.equal(Object.values(run.costs)[0].dollars.toFixed(2), '0.02', 'the connection of each tab is counted once');
});

test('a connection that ends takes Disconnect away, and the tab shows who is answering', async () => {
  const page = await openScreen();
  await page.add('openai', 'gpt-live-1.2');
  page.answers.areHeld = true;
  await page.ask('One', 0);
  await settle();
  const tab = () => page.container.querySelector('.compare-tabs').querySelector('button');
  assert.equal(tab().dataset.phase, 'answering');
  page.answers.sayGoodbye = true;
  page.press('Disconnect');
  await settle();
  assert.deepEqual([tab().dataset.phase, page.container.querySelector('.compare-disconnect').hidden], ['idle', true]);
});

test('a profile added while an earlier run is shown appears at once', async () => {
  const page = await openScreen();
  await page.add('google', 'gemini-4-live');
  await page.ask('One', 1);
  page.press('Run again');
  await page.finishAnswers(1);
  const picker = page.container.querySelector('#test-comparison-run');
  picker.dispatch('change', { target: { value: picker.querySelectorAll('option')[0].value } });
  await page.add('openai', 'gpt-realtime-2.1');
  assert.deepEqual(page.laneNames(), ['gemini-4-live', 'gpt-realtime-2.1']);
});

test('a new comparison takes a name nobody has, and is still open after the page is mounted again', async () => {
  const page = await openScreen();
  await page.add('google', 'gemini-4-live');
  page.press('New comparison');
  await settle();
  await page.add('google', 'gemini-4-live');
  const picker = page.container.querySelector('#test-comparison');
  picker.dispatch('change', { target: { value: picker.querySelectorAll('option')[1].value } });
  await settle();
  page.press('Delete this comparison');
  page.press('Delete');
  await settle();
  page.press('New comparison');
  await settle();
  const names = (screen) => texts(screen.container.querySelector('#test-comparison'), 'option');
  assert.deepEqual(names(page), ['Comparison 3', 'Comparison 2']);
  const again = await openScreen({ indexedDB: page.indexedDB, comparisonId: page.screen.comparisonId() });
  assert.deepEqual([again.laneNames(), names(again).length], [[], 2]);
});

test('the keyboard stays where the next step is when a button goes away', async () => {
  const page = await openScreen();
  await page.add('google', 'gemini-4-live');
  await page.add('openai', 'gpt-realtime-2.1');
  await page.ask('One', 2);
  const focused = () => page.container.getRootNode().activeElement;
  const pressFocused = (label) => {
    page.button(label).focus();
    page.press(label);
  };
  page.answers.areHeld = true;
  pressFocused('Run again');
  await settle();
  assert.equal(focused(), page.button('Stop'));
  pressFocused('Skip');
  await settle();
  pressFocused('Skip');
  await settle();
  assert.equal(focused(), page.button('Send'));
  pressFocused('Remove gemini-4-live');
  assert.equal(focused(), page.container.querySelector('.compare-lane-body'));
  pressFocused('Remove gpt-realtime-2.1');
  assert.equal(focused(), page.container.querySelector('.compare-empty').querySelector('button'));
});

test('the events and the results stay folded while the models answer, and open once every one has', async () => {
  const page = await openScreen();
  await page.add('google', 'gemini-4-live');
  assert.deepEqual([page.fold('.compare-report').hidden, page.fold('.compare-debug').hidden], [true, true], 'there is nothing to show yet');
  page.answers.areHeld = true;
  await page.ask('One', 0);
  await settle();
  const isOpen = () => [page.fold('.compare-report').open, page.fold('.compare-debug').open];
  assert.deepEqual([page.fold('.compare-report').hidden, page.fold('.compare-debug').hidden], [false, false]);
  assert.deepEqual(isOpen(), [false, false]);
  page.press('Skip');
  await page.finishAnswers(1);
  assert.deepEqual(isOpen(), [true, true]);
  assert.match(page.fold('.compare-debug').textContent, /session\.start/);
  assert.match(page.fold('.compare-debug').textContent, /Connection time/);
});

test('what is folded by hand stays folded, and an earlier run shows no events of the latest one', async () => {
  const page = await openScreen();
  await page.add('google', 'gemini-4-live');
  await page.ask('One', 1);
  page.fold('.compare-debug').querySelector('summary').dispatch('click');
  assert.equal(page.fold('.compare-debug').open, false);
  await page.ask('Two', 1);
  assert.deepEqual([page.fold('.compare-debug').open, page.fold('.compare-report').open], [false, true]);
  page.press('Run again');
  await page.finishAnswers(2);
  assert.equal(page.fold('.compare-debug').hidden, false);
  const picker = page.container.querySelector('#test-comparison-run');
  picker.dispatch('change', { target: { value: picker.querySelectorAll('option')[0].value } });
  assert.equal(page.fold('.compare-debug').hidden, true);
});

test('with room for several lanes the events stay open from the start, and the bottom keeps the size it was given', async () => {
  const page = await openScreen({ width: 1200, split: { debug: 60, report: 'wide' } });
  await page.add('google', 'gemini-4-live');
  const debug = page.fold('.compare-debug');
  assert.deepEqual([debug.hidden, debug.open], [false, true]);
  assert.match(debug.textContent, /No events yet/);
  page.answers.areHeld = true;
  await page.ask('One', 0);
  await settle();
  assert.deepEqual([debug.hidden, debug.open, page.fold('.compare-report').open], [false, true, true]);
  const sizes = page.fold('.compare-scroll').style;
  assert.deepEqual([sizes['--debug-share'], sizes['--report-share']], ['60%', '25%']);
  const handle = page.fold('.compare-lane').querySelector('.split-handle');
  page.fold('.compare-lane-main').box = { bottom: 550, height: 400 };
  debug.box = { bottom: 500, height: 200 };
  handle.dispatch('pointermove', { clientY: 100 });
  assert.equal(sizes['--debug-share'], '60%', 'nothing moves before it is held');
  handle.dispatch('pointerdown', { pointerId: 1 });
  handle.dispatch('pointermove', { clientY: 400 });
  assert.equal(sizes['--debug-share'], '25%');
  handle.dispatch('pointermove', { clientY: 0 });
  handle.dispatch('pointerup');
  assert.deepEqual(page.seen.splits, [{ debug: 80, report: 25 }]);
  handle.dispatch('keydown', { key: 'ArrowDown' });
  assert.equal(page.seen.splits.at(-1).debug, 75);
  page.screen.leave();
});

test('the demo says how to get an answer and has a question ready, and the live API does not', async () => {
  const page = await openScreen({ mode: 'mock' });
  assert.match(page.container.textContent, /to get a demo answer/);
  assert.equal(page.input().value, translate('compare.demoQuestion'));
  page.choice.mode = 'live';
  page.screen.changeConnection();
  assert.equal(page.input().value, '');
  assert.match(page.container.textContent, /Add the models you want to compare/);
  page.choice.mode = 'mock';
  page.screen.changeConnection();
  await page.add('google', 'gemini-4-live');
  page.input().value = '';
  page.input().dispatch('input');
  page.screen.show();
  assert.equal(page.input().value, '', 'a question that was cleared does not come back');
  await page.ask('Mine', 1);
  assert.equal(page.input().value, '');
});

test('disconnect sits in the top row and also ends an answer that is under way', async () => {
  const page = await openScreen();
  await page.add('google', 'gemini-4-live');
  const disconnect = () => page.container.querySelector('.compare-bar').querySelector('.compare-disconnect');
  assert.equal(disconnect().hidden, true);
  page.answers.areHeld = true;
  await page.ask('One', 0);
  await settle();
  assert.equal(disconnect().hidden, false);
  disconnect().dispatch('click');
  await settle();
  assert.equal(disconnect().hidden, true);
  assert.equal(page.fold('.compare-report').open, true);
});
