import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PLATFORMS } from '../src/adapters/index.js';
import { createTranslator } from '../src/i18n/index.js';
import { createKeyDialog } from '../src/ui/key-dialog.js';
import { findByText, installFakeDom } from './helpers/fake-dom.js';

const dom = installFakeDom();
const translate = createTranslator('en');
const GOOGLE = PLATFORMS.find((platform) => platform.id === 'google');
const OPENAI = PLATFORMS.find((platform) => platform.id === 'openai');

function setup() {
  const calls = [];
  const dialog = dom.container('dialog');
  const keyDialog = createKeyDialog(dialog, {
    translate,
    idFor: (name) => `test-${name}`,
    onSave: (entry) => calls.push(['save', entry]),
    onClear: () => calls.push(['clear']),
    onCancel: () => calls.push(['cancel']),
  });
  const input = dialog.querySelector('#test-key-input');
  const warning = () => dialog.querySelector('.warn').textContent;
  return { calls, dialog, keyDialog, input, warning };
}

test('the dialog asks for one platform key in a password field and explains where it goes', () => {
  const { dialog, keyDialog, input } = setup();
  keyDialog.open({ platform: GOOGLE, platformLabel: 'Google', hasKey: false });
  assert.equal(dialog.open, true);
  assert.equal(dialog.querySelector('#test-key-title').textContent, 'Google API key');
  assert.equal(dialog.getAttribute('aria-labelledby'), 'test-key-title');
  assert.equal(input.type, 'password');
  assert.equal(input.autocomplete, 'off');
  assert.equal(input.value, '');
  assert.equal(input.placeholder, GOOGLE.keyPlaceholder);
  const destination = dialog.querySelector('.key-destination').textContent;
  assert.equal(destination, 'Sent only to Google, and gone when you close this tab.');
  assert.equal(dialog.querySelector('a').textContent, 'Get a key');
  assert.equal(dialog.querySelector('a').getAttribute('href'), GOOGLE.keyPageUrl);
  assert.equal(
    dialog.querySelectorAll('input').some((field) => field.type === 'checkbox'),
    false,
    'nothing offers to keep the key longer',
  );
  assert.equal(dialog.querySelector('.key-clear').hidden, true);
});

test('saving needs a key, warns about a key that looks like another company, and hands it over', () => {
  const { calls, dialog, keyDialog, input, warning } = setup();
  keyDialog.open({ platform: GOOGLE, platformLabel: 'Google', hasKey: false });
  findByText(dialog, 'button', 'Save').dispatch('click');
  assert.equal(warning(), 'Paste a key first.');
  assert.deepEqual(calls, []);
  input.value = 'sk-proj-123';
  input.dispatch('input');
  assert.equal(warning(), 'Google keys usually start with AQ., AIza. Check that this is the right key.');
  input.value = '  AIzaRealKey  ';
  input.dispatch('input');
  assert.equal(warning(), '');
  let prevented = false;
  input.dispatch('keydown', {
    key: 'Enter',
    preventDefault: () => {
      prevented = true;
    },
  });
  assert.deepEqual(calls, [['save', { value: 'AIzaRealKey' }]]);
  assert.equal(prevented, true, 'the same enter must not also press the button that gets focus next');
});

test('with a saved key the field stays empty, saving it as it is works, and the key can be cleared', () => {
  const { calls, dialog, keyDialog, input } = setup();
  keyDialog.open({ platform: OPENAI, platformLabel: 'OpenAI', hasKey: true });
  assert.equal(input.value, '', 'a saved key is never shown again');
  assert.equal(input.placeholder, 'Paste a new key to replace the saved one');
  assert.equal(dialog.querySelector('a').getAttribute('href'), OPENAI.keyPageUrl);
  findByText(dialog, 'button', 'Save').dispatch('click');
  const clearButton = dialog.querySelector('.key-clear');
  assert.equal(clearButton.hidden, false);
  clearButton.dispatch('click');
  assert.deepEqual(calls, [['save', { value: '' }], ['clear']]);
});

test('cancel and escape both cancel, and closing wipes the field and returns focus', () => {
  const { calls, dialog, keyDialog, input } = setup();
  const focused = [];
  const opener = dom.element('button');
  opener.focus = () => focused.push('opener');
  keyDialog.open({ platform: GOOGLE, platformLabel: 'Google', hasKey: false, returnFocus: () => opener });
  findByText(dialog, 'button', 'Cancel').dispatch('click');
  let prevented = false;
  dialog.dispatch('cancel', {
    preventDefault: () => {
      prevented = true;
    },
  });
  assert.deepEqual(calls, [['cancel'], ['cancel']]);
  assert.equal(prevented, true, 'escape is handled here so the cancel can be recorded');
  input.value = 'AIzaTyped';
  keyDialog.close();
  assert.equal(dialog.open, false);
  assert.equal(input.value, '');
  assert.deepEqual(focused, ['opener']);
  assert.equal(keyDialog.isOpen(), false);
});

test('a close the browser makes on its own counts as cancel, but closing from code does not', () => {
  const { calls, dialog, keyDialog } = setup();
  keyDialog.open({ platform: GOOGLE, platformLabel: 'Google', hasKey: false });
  dialog.close();
  assert.deepEqual(calls, [['cancel']]);
  keyDialog.open({ platform: GOOGLE, platformLabel: 'Google', hasKey: false });
  keyDialog.close();
  assert.deepEqual(calls, [['cancel']]);
});

test('a close event that arrives late, after the dialog was closed from code and opened again, does not cancel the new one', () => {
  const { calls, dialog, keyDialog } = setup();
  const closeNow = dialog.close.bind(dialog);
  keyDialog.open({ platform: GOOGLE, platformLabel: 'Google', hasKey: false });
  dialog.close = () => {
    dialog.open = false;
  };
  keyDialog.close();
  dialog.close = closeNow;
  keyDialog.open({ platform: GOOGLE, platformLabel: 'Google', hasKey: false });
  dialog.dispatch('close');
  assert.deepEqual(calls, []);
  assert.equal(dialog.open, true);
  dialog.dispatch('close');
  assert.deepEqual(calls, [['cancel']]);
});

test('a warning can be shown while the dialog stays open, and enter while composing does not save', () => {
  const { calls, keyDialog, input, warning, dialog } = setup();
  keyDialog.open({ platform: GOOGLE, platformLabel: 'Google', hasKey: false });
  input.value = 'AIzaKey';
  input.dispatch('keydown', { key: 'Enter', isComposing: true });
  assert.deepEqual(calls, []);
  keyDialog.warn('Could not store it.');
  assert.equal(warning(), 'Could not store it.');
  assert.equal(dialog.open, true);
  assert.equal(input.getAttribute('spellcheck'), 'false');
  assert.equal(input.getAttribute('data-1p-ignore'), '');
});
