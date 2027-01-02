import { element } from './dom.js';
import { iconButton } from './icons.js';
import { say } from './words.js';

export function createMcpDialog(dialog, { translate, idFor, returnFocus }) {
  const titleId = idFor('mcp-title');
  const note = element('p', { className: 'hint', role: 'status' });
  const screen = element('div', { className: 'mcp-screen' });
  const offered = element('p', { className: 'hint mcp-offered', role: 'status' });

  function close() {
    if (dialog.open) dialog.close();
  }

  dialog.setAttribute('aria-labelledby', titleId);
  dialog.replaceChildren(
    element('div', { className: 'mcp-head' }, [
      element('h2', { id: titleId }, () => translate('mcp.title')),
      offered,
      iconButton('close', () => translate('control.close'), { onClick: close }),
    ]),
    element('div', { className: 'mcp-body' }, [note, screen]),
  );
  dialog.addEventListener('close', (event) => {
    const focused = dialog.getRootNode?.().activeElement;
    if (event.target === dialog && (!focused || focused === document.body)) returnFocus()?.focus?.();
  });

  function showNote(words) {
    say(note, words);
    note.hidden = !words;
  }

  function open() {
    if (!dialog.open) dialog.showModal();
  }

  showNote('');
  return {
    screen,
    open,
    close,
    showNote,
    showOffered: (count) => {
      say(offered, () => translate(count === 1 ? 'mcp.offeredOne' : 'mcp.offered', { count }));
    },
    isOpen: () => dialog.open,
  };
}
