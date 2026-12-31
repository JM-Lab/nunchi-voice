import { element, placeChildren } from './dom.js';
import { MIDDLE_DOT, countText, dollarsText, messageText } from './format.js';
import { durationText } from './history-panel.js';

function badge(text, className = '') {
  return element('span', { className: `badge ${className}` }, text);
}

function lineParts({ startedAt, model, isDemo, errors, seconds, eventCount, ...cost }, { translate, formatDate }) {
  const facts = [
    seconds === null ? null : durationText(seconds * 1000, translate),
    eventCount === null ? translate('sessions.noLog') : translate('sessions.events', { count: countText(eventCount) }),
    dollarsText(cost, translate),
  ];
  return [
    element('span', { className: 'session-start' }, formatDate(startedAt)),
    element('span', { className: 'listed-model' }, [
      model,
      isDemo ? badge(translate('connection.mock')) : null,
      errors.length ? badge(translate('sessions.error'), 'error') : null,
    ]),
    element('span', { className: 'session-facts' }, facts.filter(Boolean).join(MIDDLE_DOT)),
    errors.length ? element('span', { className: 'session-error' }, messageText(errors[0], translate)) : null,
  ].filter(Boolean);
}

export function createSessionList(container, { translate, formatDate, onToggle }) {
  const items = new Map();

  function itemFor({ id }) {
    if (!items.has(id)) {
      const line = element('button', { type: 'button', className: 'session-line', onClick: () => onToggle(id) });
      items.set(id, { line, node: element('li', { className: 'session' }, line) });
    }
    return items.get(id);
  }

  function render(sessions, { openId, openNode }) {
    for (const id of items.keys()) if (!sessions.some((session) => session.id === id)) items.delete(id);
    const nodes = sessions.map((session) => {
      const { line, node } = itemFor(session);
      const isOpen = session.id === openId;
      line.setAttribute('aria-expanded', String(isOpen));
      line.replaceChildren(...lineParts(session, { translate, formatDate }));
      placeChildren(node, isOpen ? [line, openNode] : [line]);
      return node;
    });
    placeChildren(container, nodes);
  }

  return { render, nodeOf: (id) => items.get(id)?.node ?? null };
}
