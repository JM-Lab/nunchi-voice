import { confirmDelete } from './confirm-delete.js';
import { element } from './dom.js';
import { countText } from './format.js';
import { createSessionList } from './session-list.js';

export function createSessionsPanel(container, { translate, formatDate, maxRecords, onToggle, onSearch, onOnlyErrors, onMore, clearing }) {
  const status = element('span', { className: 'sessions-status', role: 'status' });
  const onlyErrorsButton = element('button', { type: 'button', className: 'ghost', onClick: onOnlyErrors }, () => translate('sessions.onlyErrors'));
  const goneNote = element('p', { className: 'hint strong' }, () => translate('sessions.gone'));
  const rows = element('ol', { className: 'sessions' });
  const noMatch = element('p', { className: 'hint' }, () => translate('sessions.none'));
  const moreButton = element('button', { type: 'button', className: 'ghost', onClick: onMore }, () => translate('sessions.more'));
  const clearBox = element('div', { className: 'usage-actions' });
  const list = createSessionList(rows, { translate, formatDate, onToggle });

  container.replaceChildren(
    element('div', { className: 'usage-head' }, [element('h2', {}, () => translate('sessions.title')), status]),
    element('div', { className: 'sessions-toolbar' }, [
      element('input', {
        type: 'search',
        placeholder: () => translate('sessions.search'),
        'aria-label': () => translate('sessions.search'),
        onInput: (event) => onSearch(event.target.value),
      }),
      onlyErrorsButton,
    ]),
    goneNote,
    rows,
    noMatch,
    moreButton,
    element('p', { className: 'hint' }, () => translate('sessions.notice', { count: countText(maxRecords) })),
    clearBox,
  );

  function render({ sessions, shownCount, openId, openNode, isSearching, isGone, onlyErrors, hasRecords, isAskingToClear }) {
    status.textContent = isSearching ? translate('sessions.searching') : translate('sessions.count', { count: countText(sessions.length) });
    onlyErrorsButton.setAttribute('aria-pressed', String(onlyErrors));
    goneNote.hidden = !isGone;
    list.render(sessions.slice(0, shownCount), { openId, openNode });
    noMatch.hidden = sessions.length > 0;
    moreButton.hidden = sessions.length <= shownCount;
    clearBox.replaceChildren(
      ...(hasRecords
        ? [
            confirmDelete({
              translate,
              name: 'clear-records',
              labelKey: 'sessions.clear',
              questionKey: 'sessions.confirmClear',
              isAsking: isAskingToClear,
              ...clearing,
            }),
          ]
        : []),
    );
  }

  return { render, nodeOf: list.nodeOf };
}
