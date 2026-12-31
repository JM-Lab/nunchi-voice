import { MAX_HISTORY_RECORDS } from '../storage/history-store.js';
import { renderHistoryPanel } from '../ui/history-panel.js';
import { labelWithIcon } from '../ui/icons.js';

export function createHistoryDrawer({ parts, translate, historyStore, shown, formatDate, engineLabel, isSessionActive, onOpenRecord, onShowAll }) {
  let confirmingClear = false;

  function copyRecord(recordId) {
    const json = historyStore.read(recordId).then((record) => new Blob([JSON.stringify(record, null, 2)], { type: 'text/plain' }));
    navigator.clipboard?.write([new ClipboardItem({ 'text/plain': json })]).catch(() => {});
  }

  function confirmClear(confirming) {
    confirmingClear = confirming;
    render();
  }

  async function render() {
    if (!shown) return;
    const records = await historyStore.list();
    renderHistoryPanel(parts.history, {
      translate,
      records,
      maxRecords: MAX_HISTORY_RECORDS,
      sessionActive: isSessionActive(),
      confirmingClear,
      formatDate,
      engineLabel,
      onShowAll,
      onOpen: (record) => onOpenRecord(record.id),
      onCopy: (record) => copyRecord(record.id),
      onDelete: (record) => {
        historyStore.remove(record.id);
        render();
      },
      onClear: () => confirmClear(true),
      onConfirmClear: () => {
        historyStore.clear();
        confirmClear(false);
      },
      onCancelClear: () => confirmClear(false),
      onClose: () => setOpen(false),
    });
  }

  function setOpen(open) {
    confirmingClear = false;
    parts.history.hidden = !open;
    parts.historyToggle.setAttribute('aria-expanded', String(open));
    if (open) render();
  }

  function renderToggle() {
    parts.historyToggle.replaceChildren(...labelWithIcon('clock', translate('history.title'), { textHidden: true }));
    parts.historyToggle.title = translate('history.title');
    parts.historyToggle.hidden = !shown;
  }

  parts.historyToggle.addEventListener('click', () => setOpen(parts.history.hidden));

  return { render, renderToggle, setOpen };
}
