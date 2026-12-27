import { element } from './dom.js';
import { labelWithIcon } from './icons.js';

function keyNotice(platform, platformLabel, translate) {
  return [
    translate('settings.keyNotice', { platform: platformLabel }),
    ' ',
    translate(platform.freeTier ? 'settings.keyNoteFreeTier' : 'settings.keyNotePaid', { platform: platformLabel }),
    ' ',
    element(
      'a',
      { href: platform.keyPageUrl, target: '_blank', rel: 'noopener noreferrer' },
      translate(platform.freeTier ? 'settings.getFreeKey' : 'settings.getKey'),
    ),
  ];
}

function looksLikeAnotherKey(value, prefixes = []) {
  return Boolean(value) && prefixes.length > 0 && !prefixes.some((prefix) => value.startsWith(prefix));
}

export function createKeyDialog(dialog, { translate, idFor, onSave, onClear, onCancel }) {
  const titleId = idFor('key-title');
  const inputId = idFor('key-input');
  const rememberId = idFor('key-remember');
  const reasonId = idFor('key-reason');
  const title = element('h2', { id: titleId });
  const reasonLine = element('p', { id: reasonId, className: 'key-reason' });
  const notice = element('p', { className: 'hint key-notice' });
  const input = element('input', {
    id: inputId,
    type: 'password',
    autocomplete: 'off',
    autocapitalize: 'off',
    enterKeyHint: 'done',
    'data-1p-ignore': true,
    'data-lpignore': 'true',
    'data-bwignore': true,
    'data-form-type': 'other',
  });
  const warning = element('p', { className: 'hint warn', role: 'status', 'aria-live': 'polite' });
  const remember = element('input', { id: rememberId, type: 'checkbox' });
  const clearButton = element(
    'button',
    { type: 'button', className: 'ghost key-clear', onClick: () => onClear() },
    labelWithIcon('trash', translate('settings.clearKey')),
  );
  const cancelButton = element('button', { type: 'button', className: 'ghost', onClick: () => onCancel() }, translate('control.cancel'));
  const saveButton = element('button', { type: 'button', className: 'primary', onClick: save }, labelWithIcon('check', translate('key.save')));
  let current = null;
  let closeEventsFromCode = 0;

  input.setAttribute('spellcheck', 'false');
  dialog.setAttribute('aria-labelledby', titleId);
  dialog.setAttribute('aria-describedby', reasonId);
  dialog.replaceChildren(
    title,
    reasonLine,
    element('label', { for: inputId, className: 'visually-hidden' }, translate('key.inputLabel')),
    input,
    warning,
    element('div', { className: 'field-inline key-remember' }, [element('label', { for: rememberId }, translate('settings.rememberKey')), remember]),
    element('div', { className: 'key-actions' }, [clearButton, element('span', { className: 'spacer' }), cancelButton, saveButton]),
    notice,
  );
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault?.();
    onCancel();
  });
  dialog.addEventListener('close', () => {
    if (closeEventsFromCode > 0) {
      closeEventsFromCode -= 1;
      return;
    }
    if (current) onCancel();
  });
  input.addEventListener('input', showPrefixWarning);
  input.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' || event.isComposing) return;
    event.preventDefault?.();
    save();
  });

  function showPrefixWarning() {
    const value = input.value.trim();
    warning.textContent = looksLikeAnotherKey(value, current.platform.keyPrefixes)
      ? translate('key.prefixWarning', { platform: current.platformLabel, prefixes: current.platform.keyPrefixes.join(', ') })
      : '';
  }

  function save() {
    const value = input.value.trim();
    if (!value && !current.hasKey) {
      warning.textContent = translate('key.empty');
      input.focus?.();
      return;
    }
    onSave({ value, remember: remember.checked });
  }

  function open({ platform, platformLabel, hasKey, remembered, reason = '', returnFocus = null }) {
    current = { platform, platformLabel, hasKey, returnFocus };
    title.textContent = translate('settings.apiKey', { platform: platformLabel });
    reasonLine.textContent = reason;
    reasonLine.hidden = !reason;
    notice.replaceChildren(...keyNotice(platform, platformLabel, translate));
    input.value = '';
    input.placeholder = hasKey ? translate('key.replacePlaceholder') : platform.keyPlaceholder;
    warning.textContent = '';
    remember.checked = remembered;
    clearButton.hidden = !hasKey;
    if (!dialog.open) dialog.showModal();
    input.focus?.();
  }

  function close() {
    const returnFocus = current?.returnFocus;
    current = null;
    input.value = '';
    if (dialog.open) {
      closeEventsFromCode += 1;
      dialog.close();
    }
    (typeof returnFocus === 'function' ? returnFocus() : returnFocus)?.focus?.();
  }

  function warn(text) {
    warning.textContent = text;
  }

  return { open, close, warn, isOpen: () => dialog.open };
}
