import { element } from './dom.js';
import { labelWithIcon } from './icons.js';

function looksLikeAnotherKey(value, prefixes = []) {
  return Boolean(value) && prefixes.length > 0 && !prefixes.some((prefix) => value.startsWith(prefix));
}

export function createKeyDialog(dialog, { translate, idFor, onSave, onClear, onCancel }) {
  const titleId = idFor('key-title');
  const inputId = idFor('key-input');
  const reasonId = idFor('key-reason');
  const title = element('h2', { id: titleId });
  const reasonLine = element('p', { id: reasonId, className: 'key-reason' });
  const keyPageLink = element('a', { className: 'key-page', target: '_blank', rel: 'noopener noreferrer' }, translate('settings.getKey'));
  const destination = element('p', { className: 'hint key-destination' });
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
    element('div', { className: 'key-head' }, [title, keyPageLink]),
    reasonLine,
    element('label', { for: inputId, className: 'visually-hidden' }, translate('key.inputLabel')),
    input,
    warning,
    destination,
    element('div', { className: 'key-actions' }, [clearButton, element('span', { className: 'spacer' }), cancelButton, saveButton]),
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
    onSave({ value });
  }

  function open({ platform, platformLabel, hasKey, reason = '', returnFocus = null }) {
    current = { platform, platformLabel, hasKey, returnFocus };
    title.textContent = translate('settings.apiKey', { platform: platformLabel });
    reasonLine.textContent = reason;
    reasonLine.hidden = !reason;
    keyPageLink.setAttribute('href', platform.keyPageUrl);
    destination.textContent = translate('key.destination', { platform: platformLabel });
    input.value = '';
    input.placeholder = hasKey ? translate('key.replacePlaceholder') : platform.keyPlaceholder;
    warning.textContent = '';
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
