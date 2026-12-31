import { APP_NAME } from '../lib/meta.js';
import { usageCsv } from '../lib/usage-csv.js';
import { filterSessions, joinSessions } from '../lib/usage-sessions.js';
import { USAGE_PERIODS, dateKey, latestSession, summarizeUsage } from '../lib/usage-summary.js';
import { MAX_HISTORY_RECORDS } from '../storage/history-store.js';
import { element, placeChildren } from '../ui/dom.js';
import { createSessionDetail } from '../ui/session-detail.js';
import { createSessionsPanel } from '../ui/sessions-panel.js';
import { dateText } from '../ui/usage-chart.js';
import { renderUsagePanel } from '../ui/usage-panel.js';

const YEAR_FIRST_LANGUAGE = 'sv-SE';
const DEFAULT_PERIOD = 'week';
const SESSIONS_AT_ONCE = 20;
const SEARCH_WAIT_MS = 250;
const NO_FILTERS = { date: null, model: null, onlyErrors: false };

function readView({ period, date, model, onlyErrors, session }) {
  const text = (value) => (typeof value === 'string' && value ? value : null);
  return {
    period: USAGE_PERIODS.includes(period) ? period : DEFAULT_PERIOD,
    date: text(date),
    model: text(model),
    onlyErrors: onlyErrors === true,
    session: text(session),
  };
}

export function createUsageScreen(
  container,
  {
    translate,
    usageStore,
    historyStore,
    saveFile,
    view: givenView = {},
    onViewChange = () => {},
    canOpenRecord = () => true,
    onOpenRecord = null,
    onStart = null,
    now = () => new Date(),
  },
) {
  const view = {
    ...readView(givenView ?? {}),
    rows: [],
    records: [],
    isPersistent: true,
    pointedAt: null,
    asking: null,
    text: '',
    foundIds: null,
    isSearching: false,
    shownCount: SESSIONS_AT_ONCE,
    isGone: false,
  };
  const dateFormatter = new Intl.DateTimeFormat(translate.language, { dateStyle: 'medium', timeStyle: 'short' });
  const formatDate = (isoDate) => dateFormatter.format(new Date(isoDate));
  const summaryBox = element('div', { className: 'usage-summary' });
  const sessionsBox = element('section', { className: 'usage-sessions' });
  let detail = null;
  let searchTimer = null;
  let isLoaded = false;
  let isClosed = false;

  const sessionsPanel = createSessionsPanel(sessionsBox, {
    translate,
    formatDate,
    maxRecords: MAX_HISTORY_RECORDS,
    onToggle: toggleSession,
    onSearch: search,
    onOnlyErrors: () => choose({ onlyErrors: !view.onlyErrors }),
    onMore: () => change({ shownCount: view.shownCount + SESSIONS_AT_ONCE }),
    onDropFilter: (name) => choose({ [name]: null, pointedAt: null }),
    clearing: {
      onAsk: () => change({ asking: 'records' }),
      onCancel: () => change({ asking: null }),
      onConfirm: () => clear(historyStore),
    },
  });

  function change(values) {
    Object.assign(view, values);
    render();
  }

  function tellView() {
    const { period, date, model, onlyErrors, session } = view;
    onViewChange({ period, date, model, onlyErrors, session });
  }

  function closeHiddenSession() {
    if (currentPeriod().sessions.some(({ id }) => id === view.session)) return;
    view.session = null;
    detail = null;
  }

  function choose(values) {
    Object.assign(view, { shownCount: SESSIONS_AT_ONCE, isGone: false, ...values });
    closeHiddenSession();
    render();
    tellView();
  }

  async function clear(store) {
    view.asking = null;
    await store.clear();
    await refresh();
  }

  function saveCsv(rows) {
    saveFile({ name: `${APP_NAME}-usage-${now().toLocaleDateString(YEAR_FIRST_LANGUAGE)}.csv`, type: 'text/csv', text: usageCsv(rows) });
  }

  function currentPeriod() {
    const summary = summarizeUsage(view.rows, { period: view.period, now: now() });
    const selected = summary.buckets.find(({ key }) => key === view.date) ?? null;
    const wholePeriod = view.period === 'all' ? null : summary.buckets.map(({ key }) => key);
    const everySession = joinSessions(view.rows, view.records);
    const sessions = filterSessions(everySession, {
      dateKeyOf: (date) => dateKey(summary.unit, date),
      dateKeys: selected ? [selected.key] : wholePeriod,
      model: view.model,
      onlyErrors: view.onlyErrors,
      ids: view.foundIds,
    });
    return { summary, selected, everySession, sessions };
  }

  function chosenFilters({ summary, selected }) {
    return [
      selected ? { name: 'date', text: dateText(selected, summary.unit, translate) } : null,
      view.model ? { name: 'model', text: view.model } : null,
    ].filter(Boolean);
  }

  function renderSummary({ summary, selected }) {
    renderUsagePanel(summaryBox, {
      translate,
      formatDate,
      summary,
      latest: latestSession(view.rows),
      periods: USAGE_PERIODS,
      period: view.period,
      isPersistent: view.isPersistent,
      pointedAt: view.pointedAt,
      selectedDate: selected?.key ?? null,
      selectedModel: view.model,
      onStart,
      onPoint: (pointedAt) => {
        view.pointedAt = pointedAt;
      },
      onPeriod: (period) => choose({ period, date: null, pointedAt: null }),
      onDate: (date) => choose({ date: date === view.date ? null : date }),
      onModel: (model) => choose({ model: model === view.model ? null : model }),
      onSaveCsv: () => saveCsv(summary.rows),
      confirmingClear: view.asking === 'usage',
      onClear: () => change({ asking: 'usage' }),
      onCancelClear: () => change({ asking: null }),
      onConfirmClear: () => clear(usageStore),
    });
  }

  function render() {
    const focusedControl = container.getRootNode().activeElement?.dataset.control;
    const { scrollTop } = container;
    const current = currentPeriod();
    renderSummary(current);
    placeChildren(container, current.everySession.length ? [summaryBox, sessionsBox] : [summaryBox]);
    sessionsPanel.render({
      sessions: current.sessions,
      shownCount: view.shownCount,
      openId: view.session,
      openNode: detail?.node,
      isSearching: view.isSearching,
      isGone: view.isGone,
      onlyErrors: view.onlyErrors,
      chosenFilters: chosenFilters(current),
      hasRecords: view.records.length > 0,
      isAskingToClear: view.asking === 'records',
    });
    container.scrollTop = scrollTop;
    if (focusedControl) controlNamed(focusedControl)?.focus({ preventScroll: true });
  }

  function controlNamed(name) {
    return [...container.querySelectorAll('[data-control]')].find((control) => control.dataset.control === name);
  }

  function openDetail(sessionId) {
    detail =
      sessionId &&
      createSessionDetail({
        translate,
        canOpenRecord,
        onOpenRecord: onOpenRecord && (() => onOpenRecord(sessionId)),
        onDelete: () => historyStore.remove(sessionId).then(refresh),
      });
  }

  async function fillDetail() {
    const filled = detail;
    if (filled) filled.show(await historyStore.read(view.session));
  }

  function toggleSession(sessionId) {
    const session = sessionId === view.session ? null : sessionId;
    openDetail(session);
    change({ session, isGone: false });
    tellView();
    fillDetail();
  }

  function revealSession() {
    const isListed = ({ id }) => id === view.session;
    if (!currentPeriod().everySession.some(isListed)) {
      change({ session: null, isGone: true });
      return tellView();
    }
    if (!currentPeriod().sessions.some(isListed)) Object.assign(view, { ...NO_FILTERS, period: 'all' });
    openDetail(view.session);
    change({ shownCount: Math.max(SESSIONS_AT_ONCE, currentPeriod().sessions.findIndex(isListed) + 1) });
    sessionsPanel.nodeOf(view.session).scrollIntoView?.({ block: 'start' });
  }

  function keepSessionInView() {
    const { session } = view;
    closeHiddenSession();
    render();
    if (view.session !== session) tellView();
  }

  async function findText() {
    const { text } = view;
    const foundIds = await historyStore.idsWithEventText(text);
    if (!isClosed && text === view.text) change({ foundIds, isSearching: false });
  }

  function search(typed) {
    clearTimeout(searchTimer);
    const text = typed.trim();
    if (!text) return change({ text, foundIds: null, isSearching: false });
    change({ text, isSearching: true, shownCount: SESSIONS_AT_ONCE });
    searchTimer = setTimeout(findText, SEARCH_WAIT_MS);
  }

  async function refresh() {
    const [rows, records, isPersistent] = await Promise.all([usageStore.list(), historyStore.list(), usageStore.isPersistent()]);
    if (isClosed) return;
    Object.assign(view, { rows, records, isPersistent });
    if (!isLoaded && view.session) revealSession();
    else keepSessionInView();
    isLoaded = true;
    if (view.text) findText();
    await fillDetail();
  }

  const stopListening = [usageStore.onChange(refresh), historyStore.onChange(refresh)];
  document.addEventListener('visibilitychange', refresh);
  refresh();

  return {
    close() {
      isClosed = true;
      clearTimeout(searchTimer);
      for (const stop of stopListening) stop();
      document.removeEventListener('visibilitychange', refresh);
    },
  };
}
