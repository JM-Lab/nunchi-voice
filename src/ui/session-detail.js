import { element } from './dom.js';
import { createEventLogPanel } from './event-log-panel.js';
import { messageText } from './format.js';
import { labelWithIcon } from './icons.js';

export function createSessionDetail({ translate, recordUrl, onDelete }) {
  const node = element('div', { className: 'session-detail' });
  let log = null;
  let shownEvents = 0;

  function open(record) {
    const logBody = element('div', { className: 'event-log' });
    log = createEventLogPanel(logBody, { translate, isSaved: true });
    node.replaceChildren(
      ...record.notes.slice(1).map((note) => element('p', { className: 'session-error' }, messageText(note, translate))),
      element('div', { className: 'session-actions' }, [
        recordUrl ? element('a', { href: recordUrl }, translate('sessions.openRecord')) : null,
        element('button', { type: 'button', className: 'ghost', onClick: onDelete }, labelWithIcon('trash', translate('sessions.deleteRecord'))),
      ]),
      logBody,
    );
  }

  function show(record) {
    if (!record) {
      log = null;
      shownEvents = 0;
      node.replaceChildren(element('p', { className: 'hint' }, translate('sessions.logGone')));
      return;
    }
    if (!log) open(record);
    const eventTotal = (record.droppedEvents ?? 0) + record.events.length;
    if (eventTotal > shownEvents) log.add(record.events.slice(shownEvents - eventTotal));
    shownEvents = eventTotal;
  }

  return { node, show };
}
