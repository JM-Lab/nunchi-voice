import { PRICE_TABLE_DATE } from './data/engines.js';
import { availableLanguages, createTranslator, pickLanguage } from './i18n/index.js';
import { createMetrics } from './lib/metrics.js';
import { THEMES } from './lib/layout.js';
import { createConversationPanel } from './ui/conversation-panel.js';
import { element } from './ui/dom.js';
import { createEventLogPanel } from './ui/event-log-panel.js';
import { renderMetricsPanel } from './ui/metrics-panel.js';
import { createWaveform } from './ui/waveform.js';

const ASSET_BASE_URL = new URL('./', import.meta.url).href;
const WAVEFORM_KINDS = {
  model: { titleKey: 'audio.modelTitle', iconName: 'speaker' },
  microphone: { titleKey: 'audio.micTitle', iconName: 'mic' },
};

function mountPart(root, options, className, partName) {
  const strings = options.strings ?? {};
  const language = pickLanguage([options.language], availableLanguages(strings));
  const translate = createTranslator(language, strings);
  const target = root.attachShadow ? (root.shadowRoot ?? root.attachShadow({ mode: 'open' })) : root;
  const body = element('div', { className, part: partName });
  const scope = element('div', { className: 'vap' }, body);
  if (THEMES.includes(options.theme)) scope.dataset.theme = options.theme;
  const stylesheetUrl = target === root ? null : new URL('style.css', options.assetBaseUrl ?? ASSET_BASE_URL).href;
  target.replaceChildren(...[stylesheetUrl ? element('link', { rel: 'stylesheet', href: stylesheetUrl }) : null, scope].filter(Boolean));
  const unsubscribers = [];
  const release = () => {
    for (const unsubscribe of unsubscribers.splice(0)) unsubscribe();
  };
  return {
    body,
    translate,
    release,
    follow(session, eventName, listener) {
      unsubscribers.push(session.on(eventName, listener));
    },
    destroy() {
      release();
      target.replaceChildren();
    },
  };
}

export function mountConversation(root, options = {}) {
  const mounted = mountPart(root, options, 'panel conversation', 'conversation');
  const conversationBody = element('div', { className: 'conversation-body' });
  mounted.body.append(conversationBody);
  let session = null;
  let metrics = createMetrics();
  const panel = createConversationPanel(conversationBody, {
    translate: mounted.translate,
    onSendText: (text) => (options.onSendText ? options.onSendText(text) : (session?.sendText(text) ?? false)),
    onVoiceMode: options.onVoiceMode ?? null,
  });
  panel.setIdleHint(options.hint ?? '');
  panel.setTextInput({ supported: options.textInput ?? true, enabled: false });

  function connect(nextSession, { textInput = options.textInput ?? true } = {}) {
    mounted.release();
    session = nextSession;
    metrics = createMetrics();
    panel.reset();
    mounted.follow(session, 'event', (event) => {
      panel.handle(event, metrics.record(event));
      if (event.type === 'state') panel.setTextInput({ supported: textInput, enabled: event.state === 'ready' });
    });
  }

  return {
    connect,
    setHint: (text) => panel.setIdleHint(text),
    showNotice: (text) => panel.showNotice(text),
    reset: () => panel.reset(),
    destroy: mounted.destroy,
  };
}

export function mountEventLog(root, options = {}) {
  const mounted = mountPart(root, options, 'panel debug', 'event-log');
  const logBody = element('div', { className: 'event-log' });
  mounted.body.append(logBody);
  const log = createEventLogPanel(logBody, { translate: mounted.translate });

  function connect(session) {
    mounted.release();
    log.reset();
    mounted.follow(session, 'raw', (entry) => log.append(entry));
  }

  return { connect, append: log.append, reset: log.reset, destroy: mounted.destroy };
}

export function mountMetrics(root, options = {}) {
  const mounted = mountPart(root, options, 'panel debug', 'metrics');
  const pricesDate = options.pricesDate ?? PRICE_TABLE_DATE;
  let metrics = createMetrics();
  let cost = null;
  const render = () => renderMetricsPanel(mounted.body, { summary: metrics.summary(), cost, pricesDate, translate: mounted.translate });

  function connect(session) {
    mounted.release();
    metrics = createMetrics();
    cost = null;
    mounted.follow(session, 'event', (event) => {
      metrics.record(event);
      render();
    });
    mounted.follow(session, 'cost', (nextCost) => {
      cost = nextCost;
      render();
    });
    render();
  }

  render();
  return { connect, destroy: mounted.destroy };
}

export function mountWaveform(root, options = {}) {
  const mounted = mountPart(root, options, 'audio-strip', 'waveform');
  const kind = WAVEFORM_KINDS[options.kind] ?? WAVEFORM_KINDS.model;
  const waveBody = element('div', { className: options.kind === 'microphone' ? 'waveform mic-wave' : 'waveform' });
  mounted.body.append(waveBody);
  const waveform = createWaveform(waveBody, { translate: mounted.translate, ...kind });
  return {
    attach: waveform.attach,
    detach: waveform.detach,
    destroy() {
      waveform.detach();
      mounted.destroy();
    },
  };
}
