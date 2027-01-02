import { element, setWords } from './dom.js';
import { isPlainObject } from '../lib/plain-object.js';
import { isQuietEntry, shortenLongStrings } from '../lib/raw-log.js';
import { iconButton, labelWithIcon } from './icons.js';
import { rewrite } from './words.js';

const MAX_ROWS = 3000;
const AUDIO_PREVIEW = { over: 96, keep: 24 };
const PREVIEW_TEXT_DEPTH = 3;
const COPIED_NOTE_MS = 1200;
const NAME_WORDS = /[^._]+[._]?|[._]/g;

function messageLabel(message) {
  if (typeof message.type === 'string') return message.type;
  const [topKey] = Object.keys(message);
  if (!topKey) return '{}';
  const inner = message[topKey];
  const innerKeys = isPlainObject(inner) ? Object.keys(inner) : [];
  return innerKeys.length === 1 ? `${topKey}.${innerKeys[0]}` : topKey;
}

function breakableLabel(label) {
  const words = label.match(NAME_WORDS) ?? [];
  return words.flatMap((word) => [word, element('wbr')]);
}

function findText(value, depth) {
  if (!isPlainObject(value) || depth < 0) return '';
  if (typeof value.text === 'string') return value.text;
  for (const inner of Object.values(value)) {
    const found = findText(inner, depth - 1);
    if (found) return found;
  }
  return '';
}

function previewText(entry) {
  const { message } = entry;
  if (entry.audio) return '';
  if (typeof message.delta === 'string') return message.delta;
  if (typeof message.transcript === 'string') return message.transcript;
  if (message.type === 'http.request') return `${message.method} ${message.path}`;
  if (typeof message.url === 'string') return message.url;
  return findText(message, PREVIEW_TEXT_DEPTH);
}

export function createEventLogPanel(container, { translate, isSaved = false, keepsQuiet = true }) {
  const entries = [];
  const filters = { text: '', direction: 'all', hideAudio: true };
  const list = element('ol', { className: 'log-rows' });
  const emptyNote = element('p', { className: 'empty' }, () => translate('log.empty'));
  const copyButton = iconButton('copy', () => translate('log.copy'));

  function showCopyState(iconName, label) {
    copyButton.replaceChildren(...labelWithIcon(iconName, label, { textHidden: true }));
    setWords(copyButton, 'title', label);
  }

  function matches(entry) {
    if (filters.direction !== 'all' && entry.direction !== filters.direction) return false;
    if (filters.hideAudio && isQuietEntry(entry)) return false;
    return messageLabel(entry.message).toLowerCase().includes(filters.text);
  }

  function refreshVisibility() {
    for (const entry of entries) entry.row.hidden = !matches(entry);
  }

  function toggleDetail(entry) {
    if (entry.detail) {
      entry.detail.remove();
      entry.detail = null;
      return;
    }
    entry.detail = element(
      'pre',
      { className: 'log-json' },
      JSON.stringify(entry.audio ? shortenLongStrings(entry.message, AUDIO_PREVIEW) : entry.message, null, 2),
    );
    entry.row.append(entry.detail);
  }

  function addRow({ direction, message, at, audio = false }) {
    const arrow = direction === 'client' ? '↑' : '↓';
    const row = element('li', { className: `log-row ${direction}` });
    const entry = { direction, message, at, audio, row, detail: null };
    row.append(
      element('button', { type: 'button', className: 'log-line', onClick: () => toggleDetail(entry) }, [
        element('span', { className: 'log-time' }, `+${(at / 1000).toFixed(3)}s`),
        element('span', { className: 'log-arrow' }, arrow),
        element('span', { className: 'log-type' }, breakableLabel(messageLabel(message))),
        element('span', { className: 'log-preview' }, previewText(entry)),
      ]),
    );
    row.hidden = !matches(entry);
    entries.push(entry);
    list.append(row);
    if (entries.length > MAX_ROWS) entries.shift().row.remove();
    return row;
  }

  function scrollToEnd() {
    list.scrollTop = list.scrollHeight;
  }

  function append(entry) {
    if (!keepsQuiet && isQuietEntry(entry)) return;
    emptyNote.remove();
    if (!addRow(entry).hidden) scrollToEnd();
  }

  function add(savedEntries) {
    if (savedEntries.length) emptyNote.remove();
    savedEntries.forEach(addRow);
  }

  function reset() {
    entries.length = 0;
    list.replaceChildren();
    rewrite(emptyNote);
    list.before(emptyNote);
  }

  copyButton.addEventListener('click', async () => {
    const visible = entries.filter(matches).map(({ direction, message, at }) => ({ direction, at, message }));
    const copied = navigator.clipboard
      ? await navigator.clipboard.writeText(JSON.stringify(visible, null, 2)).then(
          () => true,
          () => false,
        )
      : false;
    showCopyState(copied ? 'check' : 'copy', () => translate(copied ? 'log.copied' : 'log.copyFailed'));
    setTimeout(() => showCopyState('copy', () => translate('log.copy')), COPIED_NOTE_MS);
  });

  const hideAudioCheck = element('label', { className: 'inline-check' }, [
    element('input', {
      type: 'checkbox',
      checked: true,
      onChange: (event) => {
        filters.hideAudio = event.target.checked;
        refreshVisibility();
      },
    }),
    () => translate('log.hideAudio'),
  ]);
  const toolbar = element('div', { className: 'log-toolbar' }, [
    element('input', {
      type: 'search',
      placeholder: () => translate('log.filter'),
      onInput: (event) => {
        filters.text = event.target.value.trim().toLowerCase();
        refreshVisibility();
      },
    }),
    element(
      'select',
      {
        onChange: (event) => {
          filters.direction = event.target.value;
          refreshVisibility();
        },
      },
      [
        element('option', { value: 'all' }, () => translate('log.directionAll')),
        element('option', { value: 'client' }, () => translate('log.directionClient')),
        element('option', { value: 'server' }, () => translate('log.directionServer')),
      ],
    ),
    keepsQuiet ? hideAudioCheck : null,
    element('div', { className: 'log-actions' }, [copyButton, isSaved ? null : iconButton('trash', () => translate('log.clear'), { onClick: reset })]),
  ]);

  container.replaceChildren(
    element('h2', {}, () => translate('log.title')),
    toolbar,
    emptyNote,
    list,
  );
  return { append, add, reset, scrollToEnd };
}
