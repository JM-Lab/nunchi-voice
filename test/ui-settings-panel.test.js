import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findAdapter } from '../src/adapters/index.js';
import { PLATFORMS } from '../src/adapters/index.js';
import { createTranslator } from '../src/i18n/index.js';
import { defaultSettings } from '../src/lib/fields.js';
import { renderSettingsPanel } from '../src/ui/settings-panel.js';
import { findByText, installFakeDom, texts } from './helpers/fake-dom.js';

const dom = installFakeDom();
const translate = createTranslator('en');
const MIC_FIELDS = [{ key: 'echoCancellation', group: 'mic', type: 'boolean', default: true, liveUpdate: false }];

function render(overrides = {}) {
  const calls = [];
  const record =
    (name) =>
    (...args) =>
      calls.push([name, ...args.filter((arg) => !arg?.preventDefault)]);
  const adapter = findAdapter(overrides.adapterId ?? 'openai-realtime');
  const container = dom.container('aside');
  const props = {
    translate,
    platforms: PLATFORMS,
    platform: PLATFORMS.find((candidate) => candidate.id === 'openai'),
    adapterLabel: (adapterId) => translate(findAdapter(adapterId).labelKey),
    adapter,
    settings: { ...defaultSettings(adapter.fields), ...overrides.settings },
    micFields: MIC_FIELDS,
    micSettings: defaultSettings(MIC_FIELDS),
    sessionActive: false,
    applyMessage: null,
    keyState: { kind: 'missing', canEdit: true },
    presets: [],
    presetId: null,
    connectionMode: 'mock',
    commonKeys: ['instructions', 'language', 'prefixPaddingMs', 'silenceDurationMs'],
    isGroupOpen: () => true,
    onPlatformChange: record('platform'),
    onModelChange: record('model'),
    onSettingChange: record('setting'),
    onMicChange: record('mic'),
    onKeyOpen: record('keyOpen'),
    onApply: record('apply'),
    onPresetChoose: record('presetChoose'),
    onPresetSave: null,
    onGroupToggle: record('group'),
    ...overrides,
  };
  renderSettingsPanel(container, props);
  return { container, calls };
}

test('model settings come before personal settings and list models grouped by engine', () => {
  const { container } = render();
  assert.deepEqual(texts(container, 'h2'), ['Model settings', 'Microphone']);
  const groups = container.querySelectorAll('optgroup');
  assert.deepEqual(
    groups.map((group) => group.label),
    ['OpenAI Realtime', 'OpenAI GPT-Live'],
  );
  assert.deepEqual(texts(groups[1], 'option'), ['gpt-live-1.2', 'gpt-live-1.1', 'gpt-live-1']);
  assert.equal(container.querySelector('#model').value, '');
  assert.equal(container.querySelectorAll('option').find((option) => option.selected && option.value === 'gpt-realtime-2.1').value, 'gpt-realtime-2.1');
});

test('only the fields for the chosen turn detection are drawn and the model field stays hidden', () => {
  const serverVad = render().container;
  assert.ok(serverVad.querySelector('#field-silenceDurationMs'));
  assert.equal(serverVad.querySelector('#field-eagerness'), null);
  assert.equal(serverVad.querySelector('#field-model'), null);
  const semantic = render({ settings: { turnDetection: 'semantic_vad' } }).container;
  assert.ok(semantic.querySelector('#field-eagerness'));
  assert.equal(semantic.querySelector('#field-silenceDurationMs'), null);
});

test('a group whose only field repeats its title shows the title once', () => {
  const { container } = render();
  assert.equal(texts(container, 'h3').filter((title) => title === 'Voice').length, 1);
  assert.equal(container.querySelector('#field-voice').parentNode.parentNode.querySelector('label').querySelector('span').className, 'visually-hidden');
});

test('changing a field reports the coerced value', () => {
  const { container, calls } = render();
  container.querySelector('#field-silenceDurationMs').dispatch('change', { target: { value: '99999' } });
  container.querySelector('#field-createResponse').dispatch('change', { target: { checked: false } });
  container.querySelector('#model').dispatch('change', { target: { value: 'gpt-live-1' } });
  assert.deepEqual(calls, [
    ['setting', 'silenceDurationMs', 3000],
    ['setting', 'createResponse', false],
    ['model', 'gpt-live-1'],
  ]);
});

test('during a session the model is locked, restart badges show and an apply button appears', () => {
  const { container, calls } = render({ sessionActive: true, applyMessage: 'Applied with session.update.' });
  assert.equal(container.querySelector('#model').disabled, true);
  const voiceGroup = container.querySelectorAll('details').find((section) => section.dataset.group === 'voice');
  assert.match(voiceGroup.querySelector('summary').textContent, /^Voicenext session$/);
  assert.doesNotMatch(voiceGroup.querySelector('label').textContent, /next session/);
  const silenceLabel = container.querySelector('#field-silenceDurationMs').parentNode.querySelector('label');
  assert.doesNotMatch(silenceLabel.textContent, /next session/);
  findByText(container, 'button', 'Apply to session').dispatch('click');
  assert.deepEqual(calls, [['apply']]);
  assert.ok(findByText(container, 'p', 'Applied with session.update.'));
});

test('an engine that cannot change a running session shows one note instead of badges and an apply button', () => {
  const { container } = render({ adapterId: 'openai-live', sessionActive: true });
  assert.deepEqual(
    texts(container, 'span').filter((text) => text === 'next session'),
    [],
  );
  assert.deepEqual(texts(container.querySelector('.apply-row'), 'p'), [
    'This engine reads settings when a session starts. Stop and start again to use your changes.',
  ]);
  assert.equal(findByText(container, 'button', 'Apply to session'), null);
  assert.equal(render({ adapterId: 'openai-live' }).container.querySelector('.apply-row'), null);
});

test('a missing key shows an add button that says so and that opens the key dialog', () => {
  const { container, calls } = render();
  const keyField = container.querySelector('.key-field');
  assert.match(keyField.querySelector('.label').textContent, /^OpenAI API key$/);
  const addButton = container.querySelector('#key-button');
  assert.equal(addButton.textContent, 'Add keyno key');
  assert.equal(addButton.getAttribute('aria-label'), 'Add a OpenAI key');
  assert.equal(addButton.querySelector('svg').dataset.icon, 'key');
  assert.ok(addButton.classList.contains('needs-key'));
  assert.equal(
    container.querySelector('#key-help').textContent,
    'The key is not used in demo mode. Your key goes straight from this browser to OpenAI, and nowhere else.',
  );
  addButton.dispatch('click');
  assert.deepEqual(calls, [['keyOpen']]);
  assert.ok(!container.querySelectorAll('input').some((input) => input.type === 'password'), 'the key is never typed into the settings panel');
});

test('a saved key shows only its last four characters, and a host key cannot be changed here', () => {
  const stored = render({ keyState: { kind: 'stored', lastFour: '9xyz', canEdit: true }, connectionMode: 'live' }).container;
  assert.equal(stored.querySelector('#key-button').textContent, 'ends in 9xyzkey set');
  assert.equal(stored.querySelector('#key-button').getAttribute('aria-label'), 'Change or clear the OpenAI key');
  assert.equal(stored.querySelector('#key-help').textContent, 'Your key goes straight from this browser to OpenAI, and nowhere else.');
  assert.equal(
    render({ keyState: { kind: 'stored', lastFour: '9xyz', canEdit: true }, keyLocked: true }).container.querySelector('#key-button').disabled,
    true,
  );
  assert.equal(
    render({ keyState: { kind: 'stored', lastFour: '9xyz', canEdit: true }, sessionActive: true, keyLocked: false }).container.querySelector('#key-button')
      .disabled,
    false,
    'a failed session leaves the key open to change',
  );
  const injected = render({ keyState: { kind: 'injected', canEdit: false } }).container;
  assert.equal(injected.querySelector('#key-button'), null);
  assert.ok(texts(injected, 'span').includes('Provided by this page'));
  assert.equal(injected.querySelector('#key-help').textContent, 'The key is not used in demo mode.');
  assert.equal(
    render({ keyState: { kind: 'injected', canEdit: false }, connectionMode: 'live' }).container.querySelector('#key-help'),
    null,
    'where a host key goes is up to the page',
  );
  const forbidden = render({ keyState: { kind: 'missing', canEdit: false } }).container;
  assert.equal(forbidden.querySelector('#key-button'), null);
  assert.ok(texts(forbidden, 'span').includes('This page provides the keys, and it has none for OpenAI.'));
});

test('presets sit above the platform, apply when chosen, and saving hands the settings to the host', () => {
  const presets = [
    { id: 'calm', name: 'Calm' },
    { id: 'fast', name: 'Fast' },
  ];
  const { container, calls } = render({ presets, presetId: 'fast', onPresetSave: () => calls.push(['presetSave']) });
  const picker = container.querySelector('#preset');
  assert.deepEqual(texts(picker, 'option'), ['Choose a preset', 'Calm', 'Fast']);
  assert.equal(picker.querySelectorAll('option').find((option) => option.selected).value, 'fast');
  const blockChildren = container.querySelector('.preset-field').parentNode.childNodes;
  assert.equal(
    blockChildren.indexOf(container.querySelector('.preset-field')) + 1,
    blockChildren.indexOf(container.querySelector('.picker')),
    'the preset row sits right above platform and model',
  );
  picker.dispatch('change', { target: { value: 'calm' } });
  picker.dispatch('change', { target: { value: '' } });
  findByText(container, 'button', 'Save these settings as a preset').dispatch('click');
  assert.deepEqual(calls, [['presetChoose', 'calm'], ['presetSave']]);
  assert.equal(render({ presets, sessionActive: true }).container.querySelector('#preset').disabled, true);
});

test('saving asks for a name in place, which enter hands on and escape or the close button drops', () => {
  const { container, calls } = render({
    presets: [{ id: 'calm', name: 'Calm' }],
    typedPresetName: 'Pi',
    onPresetType: (name) => calls.push(['type', name]),
    onPresetSave: () => {},
    onPresetName: (name) => calls.push(['name', name]),
    onPresetNameCancel: () => calls.push(['cancel']),
  });
  const form = container.querySelector('form');
  assert.equal(findByText(container, 'button', 'Save these settings as a preset').getAttribute('aria-expanded'), 'true');
  const nameInput = container.querySelector('#preset-name');
  assert.equal(nameInput.value, 'Pi', 'what was typed is still there when the panel is drawn again');
  nameInput.value = 'Pirate';
  nameInput.dispatch('input');
  form.dispatch('submit', { preventDefault: () => {} });
  form.dispatch('keydown', { key: 'Escape', stopPropagation: () => {} });
  form.dispatch('keydown', { key: 'Enter', stopPropagation: () => {} });
  findByText(form, 'button', 'Cancel').dispatch('click');
  assert.deepEqual(calls, [['type', 'Pirate'], ['name', 'Pirate'], ['cancel'], ['cancel']]);
  assert.equal(
    render({ presets: [{ id: 'calm', name: 'Calm' }], onPresetSave: () => {} }).container.querySelector('form'),
    null,
    'no name form until save is pressed',
  );
});

test('a delete button shows only when the chosen preset can be deleted, and is off during a session', () => {
  const presets = [{ id: 'calm', name: 'Calm' }];
  assert.equal(findByText(render({ presets }).container, 'button', 'Delete this preset'), null);
  const { container, calls } = render({ presets, presetId: 'calm', onPresetDelete: () => calls.push(['delete']) });
  findByText(container, 'button', 'Delete this preset').dispatch('click');
  assert.deepEqual(calls, [['delete']]);
  assert.equal(
    findByText(render({ presets, presetId: 'calm', sessionActive: true, onPresetDelete: () => {} }).container, 'button', 'Delete this preset').disabled,
    true,
  );
});

test('common settings this engine does not use are named once, and kept', () => {
  const { container } = render({ adapterId: 'openai-live', unusedCommonKeys: ['language'] });
  assert.deepEqual(
    texts(container, '.hint').filter((text) => text.includes('does not use')),
    ['OpenAI GPT-Live does not use these common settings: Language (empty = auto). They are kept for the other engines.'],
  );
  assert.equal(
    texts(render().container, '.hint').some((text) => text.includes('does not use')),
    false,
  );
});

test('without host presets or a save handler there is no preset row', () => {
  assert.equal(render().container.querySelector('.preset-field'), null);
  const saveOnly = render({ onPresetSave: () => {} }).container;
  assert.equal(saveOnly.querySelector('#preset'), null);
  assert.ok(findByText(saveOnly, 'button', 'Save these settings as a preset'));
});

test('a locked field keeps its value, cannot be changed and says it is fixed', () => {
  const adapter = findAdapter('openai-realtime');
  const lockedAdapter = { ...adapter, fields: adapter.fields.map((field) => (field.key === 'instructions' ? { ...field, locked: true } : field)) };
  const { container } = render({ adapter: lockedAdapter, settings: { instructions: 'Be brief.' } });
  const prompt = container.querySelector('#field-instructions');
  assert.equal(prompt.disabled, true);
  assert.equal(prompt.value, 'Be brief.');
  assert.match(prompt.parentNode.querySelector('label').textContent, /System prompt.*fixed/);
  assert.equal(container.querySelector('#field-voice').disabled, false);
});

test('the key sits right under the platform and model, before the settings', () => {
  const { container } = render();
  const picker = container.querySelector('.picker');
  assert.ok(picker.querySelector('#platform') && picker.querySelector('#model') && picker.querySelector('#key-button'));
});

test('settings common to every voice api come first, then the ones only this engine has', () => {
  const { container } = render();
  assert.deepEqual(texts(container, '.subhead'), ['Common to all voice APIs', 'OpenAI Realtime only']);
  const groupOrder = container.querySelectorAll('details').map((section) => section.dataset.group);
  assert.deepEqual(
    groupOrder.slice(0, 4),
    ['prompt', 'turn', 'language', 'voice'],
    'the prompt, pauses and language are common; the voice belongs to the engine',
  );
  assert.equal(groupOrder.filter((group) => group === 'turn').length, 2, "common pauses and the engine's own turn detection sit apart");
});

test('groups fold, start folded when asked and report when they are opened', () => {
  const { container, calls } = render({ isGroupOpen: (group) => group === 'voice' });
  const sections = container.querySelectorAll('details');
  assert.equal(sections.find((section) => section.dataset.group === 'voice').open, true);
  const turn = sections.find((section) => section.dataset.group === 'turn');
  assert.equal(turn.open, false);
  turn.open = true;
  turn.dispatch('toggle');
  assert.deepEqual(calls, [['group', 'common.turn', true]], 'the common pauses have a fold of their own');
});

test('a slider shows its number next to it and reports it as a number while it moves', () => {
  const { container, calls } = render();
  const slider = container.querySelector('#field-outputSpeed');
  const shown = () => container.querySelectorAll('.range-value').find((output) => output.parentNode === slider.parentNode).textContent;
  assert.equal(slider.type, 'range');
  assert.equal(shown(), '1');
  slider.dispatch('input', { target: { value: '1.25' } });
  assert.equal(shown(), '1.25');
  slider.dispatch('input', { target: { value: '9' } });
  assert.deepEqual(
    calls,
    [
      ['setting', 'outputSpeed', 1.25],
      ['setting', 'outputSpeed', 1.5],
    ],
    'a value past the end is held at the end',
  );
});

test('every setting explains itself behind an icon, and nothing is spelled out under the fields', () => {
  for (const adapterId of ['openai-realtime', 'openai-live', 'gemini-live']) {
    const { container } = render({ adapterId, presets: [{ id: 'calm', name: 'Calm' }] });
    const fieldIds = container
      .querySelectorAll('div')
      .flatMap((row) => row.children)
      .map((node) => node.id)
      .filter((id) => id.startsWith('field-'));
    assert.ok(fieldIds.length > 5, adapterId);
    for (const fieldId of fieldIds) {
      const helpId = `${fieldId.slice('field-'.length)}-help`;
      assert.ok(container.querySelector(`#${helpId}-button`), `${helpId} icon on ${adapterId}`);
      assert.ok(container.querySelector(`#${helpId}`).textContent.length > 20, `${helpId} text on ${adapterId}`);
    }
    assert.ok(container.querySelector('#preset-help-button') && container.querySelector('#mic-help-button'));
    assert.deepEqual(texts(container, '.hint'), [], adapterId);
  }
});

test('an engine that uses a shared setting its own way explains it its own way', () => {
  const languageHelp = (adapterId) => render({ adapterId }).container.querySelector('#language-help').textContent;
  assert.match(languageHelp('gemini-live'), /accent of the voice/);
  assert.match(languageHelp('openai-realtime'), /your speech is transcribed in/);
});

const ORDER_SERVER = {
  id: 'mcp:shop',
  kind: 'mcp',
  label: 'Shop',
  url: 'https://shop.example/mcp',
  alias: 'shop',
  enabled: true,
  approval: 'hint',
  phase: 'ready',
  toolCount: 2,
  offeredCount: 1,
};
const orderEntry = (name, details) => ({
  sourceId: ORDER_SERVER.id,
  sentName: `shop__${name}`,
  chosenMode: null,
  defaultMode: 'ask',
  tool: { name, description: '' },
  ...details,
});

function renderToolsOptions(record = () => () => {}) {
  return {
    sources: [ORDER_SERVER],
    entries: [orderEntry('order_status'), orderEntry('order_cancel', { chosenMode: 'off' })],
    offeredCount: 1,
    isSourceOpen: () => true,
    onSourceFold: () => {},
    onSourceChange: record('source'),
    onToolMode: record('mode'),
    onServersOpen: () => {},
  };
}

function renderTools(overrides) {
  const changes = [];
  const record =
    (name) =>
    (...args) =>
      changes.push([name, ...args]);
  const { container } = render({ tools: renderToolsOptions(record), ...overrides });
  const field = (name) => container.descendants().find((node) => node.id.endsWith(name));
  return { container, field, changes };
}

test('each tool of a server is set to its default, run, ask or off', () => {
  const { container, field, changes } = renderTools();
  assert.ok(findByText(container, 'span', '1 of 2 tools'));
  assert.deepEqual(
    field('tools-server-0-mode-0').children.map((option) => option.textContent),
    ['Default (Ask first)', 'Run at once', 'Ask first', 'Off'],
  );
  assert.equal(field('tools-server-0-mode-1').children.find((option) => option.selected).value, 'off');
  field('tools-server-0-mode-0').dispatch('change', { target: { value: 'auto' } });
  field('tools-server-0-mode-1').dispatch('change', { target: { value: 'default' } });
  field('tools-server-0-alias').dispatch('change', { target: { value: 'store' } });
  field('tools-server-0-approval').dispatch('change', { target: { value: 'ask' } });
  assert.deepEqual(changes, [
    ['mode', 'mcp:shop', 'order_status', 'auto'],
    ['mode', 'mcp:shop', 'order_cancel', null],
    ['source', 'mcp:shop', { alias: 'store' }],
    ['source', 'mcp:shop', { approval: 'ask' }],
  ]);
});

test('a tool shows what its server marks it as, and a tool that is off is told apart', () => {
  const entries = [
    orderEntry('order_status', { defaultMode: 'auto', tool: { name: 'order_status', description: '', annotations: { readOnlyHint: true } } }),
    orderEntry('order_cancel', { tool: { name: 'order_cancel', description: '', annotations: { readOnlyHint: false } } }),
    orderEntry('order_delete', { chosenMode: 'off', tool: { name: 'order_delete', description: '', annotations: { destructiveHint: true } } }),
  ];
  const { container } = render({ tools: { ...renderToolsOptions(), entries } });
  const rows = container.querySelectorAll('.tool-mode');
  assert.deepEqual(
    rows.map((row) => [row.dataset.kind, row.dataset.mode]),
    [
      ['readOnly', 'auto'],
      ['write', 'ask'],
      ['destructive', 'off'],
    ],
  );
  assert.deepEqual(
    rows.map((row) => row.querySelector('svg').dataset.icon),
    ['eye', 'pencil', 'trash'],
  );
  assert.ok(findByText(rows[2], 'span', 'Marked destructive: it may delete or overwrite'), 'the mark has words for a screen reader');
});

test('a server is a card with its picture, or the initials of its name where it has none or it does not load', () => {
  const cardOf = (server) => render({ tools: { ...renderToolsOptions(), sources: [server] } }).container.querySelector('.source-card');
  const plain = cardOf(ORDER_SERVER);
  assert.deepEqual([plain.dataset.phase, plain.dataset.on], ['ready', 'true']);
  assert.equal(plain.querySelector('.source-avatar').textContent, 'Sh');
  assert.ok(findByText(plain, 'span', 'shop.example'), 'the host is under a name that is not the host');
  const pictured = cardOf({ ...ORDER_SERVER, icon: 'https://shop.example/icon.png' });
  const avatar = pictured.querySelector('.source-avatar');
  const picture = avatar.querySelector('img');
  assert.equal(picture.getAttribute('src'), 'https://shop.example/icon.png');
  picture.dispatch('error');
  assert.equal(avatar.textContent, 'Sh');
  assert.equal(avatar.querySelector('img'), null);
});

test('tool settings are fixed while a session runs', () => {
  const { field } = renderTools({ sessionActive: true });
  for (const name of ['mode-0', 'alias', 'approval']) assert.equal(field(`tools-server-0-${name}`).disabled, true, name);
});
