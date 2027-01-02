import { element } from './dom.js';
import { say } from './words.js';

export function createProfileDialog(dialog, { translate, idFor, onName, onConfirm, onClose }) {
  const titleId = idFor('profile-title');
  const errorId = idFor('profile-error');
  const title = element('h2', { id: titleId });
  const nameInput = element('input', {
    id: idFor('profile-name'),
    type: 'text',
    maxLength: 60,
    'aria-describedby': errorId,
    onInput: () => onName(nameInput.value),
  });
  const error = element('p', { id: errorId, className: 'hint strong', role: 'alert' });
  const settings = element('div', { className: 'profile-settings' });
  const note = element('p', { className: 'hint', role: 'status' });
  const confirmButton = element('button', { type: 'submit', className: 'primary' });
  const form = element(
    'form',
    {
      className: 'profile-form',
      noValidate: true,
      onSubmit: (event) => {
        event.preventDefault();
        onConfirm();
      },
    },
    [
      title,
      element('div', { className: 'field' }, [element('label', { for: idFor('profile-name') }, () => translate('compare.profileName')), nameInput, error]),
      settings,
      element('div', { className: 'profile-actions' }, [
        note,
        element('button', { type: 'button', className: 'ghost', onClick: close }, () => translate('control.cancel')),
        confirmButton,
      ]),
    ],
  );

  function close() {
    if (dialog.open) dialog.close();
  }

  dialog.setAttribute('aria-labelledby', titleId);
  dialog.replaceChildren(form);
  dialog.addEventListener('close', (event) => event.target === dialog && !dialog.open && onClose());

  return {
    settings,
    close,
    isOpen: () => dialog.open,
    open: ({ isNew, name }) => {
      say(title, () => translate(isNew ? 'compare.addTitle' : 'compare.editTitle'));
      say(confirmButton, () => translate(isNew ? 'compare.addConfirmed' : 'preset.saveNamed'));
      nameInput.value = name;
      error.textContent = '';
      settings.scrollTop = 0;
      if (!dialog.open) dialog.showModal();
    },
    setName: (name) => {
      nameInput.value = name;
    },
    showNote: (words) => say(note, words),
    refuseName: (words) => {
      say(error, words);
      nameInput.focus?.();
    },
  };
}
