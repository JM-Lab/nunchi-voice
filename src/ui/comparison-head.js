import { element, replaceKeepingFocus } from './dom.js';
import { iconButton, labelWithIcon } from './icons.js';

export function createComparisonHead(container, { translate, idFor, onChoose, onRename, onNew, onCopy, onDelete, onDisconnect }) {
  const disconnectButton = element(
    'button',
    {
      type: 'button',
      className: 'primary compare-disconnect',
      title: () => translate('compare.disconnect'),
      dataset: { active: 'true' },
      onClick: onDisconnect,
    },
    labelWithIcon('plug', () => translate('compare.disconnect')),
  );
  let mode = 'choosing';
  let shown = null;

  function setMode(next) {
    mode = next;
    render();
    const focusTarget = { choosing: 'select', naming: 'input', deleting: '.ghost' }[mode];
    container.querySelector(focusTarget)?.focus();
  }

  function choosing({ comparisons, current, isLocked }) {
    return [
      element(
        'select',
        { id: idFor('comparison'), 'aria-label': () => translate('compare.test'), disabled: isLocked, onChange: (event) => onChoose(event.target.value) },
        comparisons.map(({ id, name }) => element('option', { value: id, selected: id === current.id }, name)),
      ),
      iconButton('pencil', () => translate('compare.rename'), { onClick: () => setMode('naming') }),
      iconButton('plus', () => translate('compare.new'), { disabled: isLocked, onClick: onNew }),
      iconButton('copy', () => translate('compare.copy'), { disabled: isLocked, onClick: onCopy }),
      iconButton('trash', () => translate('compare.delete'), { disabled: isLocked, onClick: () => setMode('deleting') }),
    ];
  }

  function naming({ current }) {
    const input = element('input', { type: 'text', maxLength: 80, value: current.name, 'aria-label': () => translate('compare.nameLabel') });
    return element(
      'form',
      {
        className: 'compare-naming',
        onSubmit: (event) => {
          event.preventDefault();
          setMode('choosing');
          if (input.value.trim()) onRename(input.value.trim());
        },
        onKeydown: (event) => {
          if (event.key !== 'Escape') return;
          event.stopPropagation();
          setMode('choosing');
        },
      },
      [
        input,
        element(
          'button',
          { type: 'submit', className: 'icon-button', title: () => translate('preset.saveNamed') },
          labelWithIcon('check', () => translate('preset.saveNamed'), { textHidden: true }),
        ),
        iconButton('close', () => translate('control.cancel'), { onClick: () => setMode('choosing') }),
      ],
    );
  }

  function deleting({ current, isLocked }) {
    const confirm = () => {
      setMode('choosing');
      onDelete();
    };
    return element('div', { className: 'confirm-row', role: 'alert' }, [
      element('span', {}, () => translate('compare.confirmDelete', { name: current.name })),
      element(
        'button',
        { type: 'button', className: 'danger', disabled: isLocked, onClick: confirm },
        labelWithIcon('trash', () => translate('compare.deleteConfirmed')),
      ),
      element('button', { type: 'button', className: 'ghost', onClick: () => setMode('choosing') }, () => translate('control.cancel')),
    ]);
  }

  const looks = { choosing, naming, deleting };

  function render() {
    if (shown) replaceKeepingFocus(container, [looks[mode](shown)].flat());
  }

  function showConnected(isConnected) {
    disconnectButton.hidden = !isConnected;
  }

  return {
    disconnectButton,
    showConnected,
    update: (view) => {
      const isSameTest = shown?.current.id === view.current.id;
      shown = view;
      if (!isSameTest) mode = 'choosing';
      if (mode === 'choosing') render();
    },
  };
}
