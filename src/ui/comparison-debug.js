import { element } from './dom.js';
import { createEventLogPanel } from './event-log-panel.js';
import { createFold } from './fold.js';
import { metricsList } from './metrics-panel.js';
import { createSplitHandle } from './split-handle.js';
import { live, onRewrite } from './words.js';

const SHOWN_WITH_THE_ANSWERS = ['metrics.lastLatency', 'metrics.averageLatency'];

export function createComparisonDebug({ translate, onToggle, onResize, onSettled }) {
  const metrics = element('div');
  const events = element('div');
  const log = createEventLogPanel(events, { translate, keepsQuiet: false });
  const root = createFold({ iconName: 'activity', label: () => translate('tab.debug'), className: 'compare-debug', onToggle }, [
    element('div', { className: 'compare-debug-body' }, [metrics, events]),
  ]);
  const handle = createSplitHandle({
    label: () => translate('compare.resizeDebug'),
    resized: () => root,
    onResize,
    onSettled,
  });
  let hasEvents = false;

  function showSummary(summary) {
    live(metrics, 'summary', () => metrics.replaceChildren(metricsList({ summary, translate, hiddenLabelKeys: SHOWN_WITH_THE_ANSWERS })));
  }

  function append(entry) {
    hasEvents = true;
    log.append(entry);
  }

  function reset() {
    hasEvents = false;
    onRewrite(metrics, 'summary', null);
    metrics.replaceChildren();
    log.reset();
  }

  function show({ isShown, isOpen, share }) {
    root.hidden = !isShown;
    root.open = isOpen;
    handle.root.hidden = !isShown || !isOpen;
    handle.showShare(share);
  }

  return { parts: [handle.root, root], hasEvents: () => hasEvents, append, showSummary, reset, show };
}
