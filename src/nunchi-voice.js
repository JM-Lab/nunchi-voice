import { ADAPTERS, PLATFORMS } from './adapters/index.js';
import { loadMockVoice } from './adapters/mock/voice-clips.js';
import { MICROPHONE_FIELDS, openMicrophone } from './audio/microphone.js';
import { createSessionAudio } from './audio/session-audio.js';
import { availableLanguages, createTranslator, pickLanguage } from './i18n/index.js';
import { mockContentFor, mockLanguageFor } from './i18n/mock-content.js';
import { createCatalog } from './lib/catalog.js';
import { COMMON_SETTING_KEYS } from './lib/common-settings.js';
import { readPrices } from './lib/cost.js';
import { idleHintKey, linksToKeyPage, offersDemo } from './lib/idle-hint.js';
import { NARROW_WIDTH } from './lib/layout.js';
import { BADGE_BASE_URL, CLIENT_INFO } from './lib/meta.js';
import { isPlainObject } from './lib/plain-object.js';
import { createSetup } from './lib/setup.js';
import { sortForSharing, writeSetupLink } from './lib/setup-link.js';
import { createCredentials } from './playground/credentials.js';
import { createDictation } from './playground/dictation.js';
import { createFrame } from './playground/frame.js';
import { createHistoryDrawer } from './playground/history-drawer.js';
import { createKeyFlow } from './playground/key-flow.js';
import { callHost, inspectorOptions, inspectorWords, readOptions } from './playground/options.js';
import { createPresetShelf } from './playground/preset-shelf.js';
import { createScreenSwitch } from './playground/screen-switch.js';
import { CONNECTION_MODES, DEMO_ICON, createSessionBar } from './playground/session-bar.js';
import { createSessionRunner } from './playground/session-runner.js';
import { createSetupGuide } from './playground/setup-guide.js';
import { createToolShelf } from './playground/tool-shelf.js';
import { openPlaygroundStorage } from './storage/playground-storage.js';
import { createConversationPanel } from './ui/conversation-panel.js';
import { createEventLogPanel } from './ui/event-log-panel.js';
import { MIDDLE_DOT, createDateFormat } from './ui/format.js';
import { recordEngineText } from './ui/history-panel.js';
import { closeInfoTip } from './ui/info-tip.js';
import { createMcpDialog } from './ui/mcp-dialog.js';
import { renderMetricsPanel } from './ui/metrics-panel.js';
import { saveFile } from './ui/save-file.js';
import { renderSettingsPanel } from './ui/settings-panel.js';
import { createShareDialog } from './ui/share-dialog.js';
import { createShell } from './ui/shell.js';
import { createVoiceMode } from './ui/voice-mode.js';
import { createWaveform } from './ui/waveform.js';
import { live, rewrite, wordsOf } from './ui/words.js';

export { readSetupLink } from './lib/setup-link.js';

const DEFAULT_ASSET_BASE_URL = new URL('./', import.meta.url).href;
const OVER_STATES = ['closing', 'failed', 'closed'];
let mountCount = 0;

function combineViews(...views) {
  return {
    attach: (source) => views.forEach((view) => view.attach(source)),
    detach: () => views.forEach((view) => view.detach()),
  };
}

export function mountPlayground(root, options = {}) {
  const config = readOptions(options, DEFAULT_ASSET_BASE_URL);
  const storage = openPlaygroundStorage({
    prefix: config.storagePrefix,
    hostStorage: config.hostStorage,
    keepsComparisons: config.features.history,
  });
  mountCount += 1;
  const idPrefix = `vap${mountCount}-`;
  const idFor = (name) => `${idPrefix}${name}`;
  const stopListening = new AbortController();
  const listening = { signal: stopListening.signal };
  const { features } = config;
  const { preferences, keys: keyStore, history: historyStore } = storage;
  const languages = availableLanguages(config.strings);
  const translate = createTranslator(pickLanguage([config.language, preferences.read('language', languages)], languages), config.strings);
  const inspectorLanguage = () => (translate.language === 'ko' ? 'ko' : 'en');
  if (features.history) historyStore.open();
  const formatDate = createDateFormat(translate);
  const target = root.attachShadow ? (root.shadowRoot ?? root.attachShadow({ mode: 'open' })) : root;
  const parts = createShell(target, { idFor, stylesheetUrl: target === root ? null : new URL('style.css', config.assetBaseUrl).href });
  const catalog = createCatalog({
    overrides: config.catalog,
    builtInPlatforms: PLATFORMS,
    adapterIds: ADAPTERS.map((adapter) => adapter.id),
  });
  const setupBase = { builtInAdapters: ADAPTERS, catalog, fieldOverrides: config.fields };
  const setup = createSetup({ ...setupBase, microphoneFields: MICROPHONE_FIELDS, storedMicrophone: preferences.readObject('mic') });
  const credentials = createCredentials({ sources: config.credentials, keyInput: features.keyInput, keyStore });
  for (const { id } of PLATFORMS) keyStore.forgetLasting(id);
  const presets = createPresetShelf({
    translate,
    hasPlatform: catalog.hasPlatform,
    builtInShown: features.defaultPresets,
    hostPresets: config.presets,
  });
  const pageQuery = new URLSearchParams(globalThis.location?.search ?? '');
  const setupLink = storage.setupLink.choose({ given: config.setupLink, query: pageQuery });
  const view = {
    connectionMode: features.demo && !setupLink ? (preferences.read('connection', CONNECTION_MODES) ?? 'live') : 'live',
    captions: preferences.readFlag('captions'),
    applyMessage: null,
    openGroups: new Map(),
    openSources: new Set(),
    demoVoice: null,
    viewedRecord: null,
    connectingServers: false,
    missingServers: [],
    leftWhileTalking: false,
    usage: {},
  };

  const engineLabel = (adapterId) => translate(setup.findAdapter(adapterId).labelKey);
  const modelLine = () => [translate(setup.platform().labelKey), translate(setup.adapter().labelKey), setup.settings().model].join(MIDDLE_DOT);
  const keepsUsage = features.usage && features.history;
  const isNarrow = () => parts.scope.clientWidth < NARROW_WIDTH;
  const focusOn = (name) => () => parts.scope.querySelector(`#${idFor(name)}`);
  const onLiveApi = () => view.connectionMode === 'live';
  const needsHostServer = () => onLiveApi() && credentials.needsServer(setup.platform().id, setup.adapter());
  const needsKeyFirst = () => onLiveApi() && !needsHostServer() && !credentials.has(setup.platform().id);

  const conversation = createConversationPanel(parts.conversation, {
    translate,
    onSendText: (text) => runner.sendText(text),
    onType: () => dictation?.forgetProblem(),
    dictation: features.dictation ? { onStart: () => dictation.start(), onStop: () => dictation.finish() } : null,
    onVoiceMode: () => openVoiceMode(),
    onToolDecision: (callId, decision) => tools?.decide(callId, decision),
    onToolOpen: (callId) => showServers(() => tools.openCall(callId)),
    onToolTrace: async (container, trace) => {
      const drawn = await tools.showTrace(container, trace, { language: inspectorLanguage() });
      live(container, 'trace', () => drawn.setLanguage(inspectorLanguage()));
    },
  });
  const mcpDialog = createMcpDialog(parts.mcpDialog, {
    translate,
    idFor,
    returnFocus: () => parts.setupGuide.querySelector('.primary') ?? focusOn('mcp-open')(),
  });
  const tools = features.tools
    ? createToolShelf({
        translate,
        toolSetup: config.toolSetup,
        pageTools: config.tools,
        mcpServers: config.mcpServers,
        acceptsServers: features.mcpServers,
        hasSampleTools: features.sampleTools,
        clientInfo: CLIENT_INFO,
        screen: {
          element: mcpDialog.screen,
          options: {
            ...inspectorOptions(config),
            storagePrefix: `${config.storagePrefix}.mcp`,
            stylesheetUrl: new URL('mcp-inspector.css', config.assetBaseUrl).href,
          },
          speech: () => ({
            lang: inspectorLanguage(),
            ui: { ours: translate('mcp.given'), ...inspectorWords(config.strings, [inspectorLanguage(), translate.language]) },
          }),
        },
        isTalking: () => onLiveApi() && runner.canMuteMicrophone() && !runner.micMuted(),
        hasLiveModel: onLiveApi,
        onSay: (text) => runner.sendText(text),
        onChange: noteToolsChanged,
        onCall: (call) => {
          conversation.showToolCall(call);
          voiceMode.showToolCall(call);
          if (call.approval) runner.recordApproval(call.callId, call.approval);
        },
      })
    : null;
  const shareDialog = config.sharePageUrl
    ? createShareDialog(parts.shareDialog, {
        translate,
        idFor,
        badgeUrl: BADGE_BASE_URL,
        previewUrl: new URL('badges/', config.assetBaseUrl).href,
        returnFocus: focusOn('share-open'),
      })
    : null;
  const eventLog = createEventLogPanel(parts.eventLog, { translate });
  const voiceMode = createVoiceMode(parts.voiceMode, {
    translate,
    idFor,
    onLeave: () => voiceMode.close(),
    onEnd: () => {
      runner.stop();
      voiceMode.close();
    },
    onToggleMic: () => toggleMicrophone(),
    onToggleCaptions: () => {
      view.captions = !view.captions;
      preferences.writeFlag('captions', view.captions);
      renderVoiceMode();
    },
    onToolDecision: (callId, decision) => tools.decide(callId, decision),
  });
  const sessionAudio = createSessionAudio({
    modelWaveform: combineViews(createWaveform(parts.modelWave, { translate, titleKey: 'audio.modelTitle', iconName: 'speaker' }), voiceMode.modelChannel),
    micWaveform: combineViews(createWaveform(parts.micWave, { translate, titleKey: 'audio.micTitle', iconName: 'mic' }), voiceMode.micChannel),
  });
  const runnerBase = {
    credentials,
    priceBook: catalog.priceBook,
    usageStore: features.history ? storage.usage : null,
    workletUrl: new URL('pcm-capture-worklet.js', config.assetBaseUrl).href,
  };
  const runner = createSessionRunner({
    ...runnerBase,
    historyStore: features.history ? historyStore : null,
    sessionAudio,
    demoContent,
    onEvent: showSessionEvent,
    onRaw: (entry) => eventLog.append(entry),
    onCost: renderMetrics,
    onEnd: showSessionEnd,
  });
  const dictation = features.dictation
    ? createDictation({
        translate,
        openMicrophone: () => openMicrophone(setup.microphone()),
        language: () => setup.snapshot().common.language || globalThis.navigator?.language || translate.language,
        messageBox: conversation,
        holdMicrophone: (isHeld) => {
          if (runner.isMicrophoneHeld() === isHeld) return;
          runner.holdMicrophone(isHeld);
          renderAudioToggles();
        },
      })
    : null;
  const keyFlow = createKeyFlow({ dialogElement: parts.keyDialog, translate, idFor, keyStore, onSettled: showKeys, onSaved: continueAfterKey });
  const frame = createFrame({
    parts,
    translate,
    languages,
    strings: config.strings,
    preferences,
    hostTheme: config.theme,
    aboutShown: features.about,
    freeKeyUrl: catalog.freeKeyUrl,
    onLanguageChange: (language) => {
      setLanguage(language);
      callHost(config.onLanguageChange, language);
    },
    onThemeChange: (theme) => tools?.servers.setTheme(theme),
    listening,
  });
  const history = createHistoryDrawer({
    parts,
    translate,
    historyStore,
    shown: features.history,
    formatDate,
    engineLabel,
    isSessionActive: isAnythingRunning,
    onOpenRecord: openRecord,
    onShowAll: keepsUsage ? showUsage : null,
  });
  const sessionBar = createSessionBar({
    parts,
    translate,
    demoShown: features.demo,
    onToggleSession: () => (runner.isActive() ? runner.stop() : startSession()),
    onToggleSound: () => {
      runner.toggleSound();
      renderAudioToggles();
    },
    onToggleMicrophone: toggleMicrophone,
    onChooseConnection: chooseConnection,
  });

  const screens = createScreenSwitch({
    parts,
    translate,
    loaders: { ...(features.comparison ? { comparison: loadComparison } : {}), ...(keepsUsage ? { usage: loadUsage } : {}) },
    isConversationBusy: () => runner.isActive() || view.connectingServers,
    onSwitch: () => {
      closeInfoTip(parts.settings);
      followTalk();
      renderSessionControls();
      renderConnectionMode();
    },
  });

  function followTalk() {
    if (screens.screen() !== 'conversation') {
      dictation?.drop();
      view.leftWhileTalking ||= runner.isActive();
      return;
    }
    if (view.leftWhileTalking) for (const list of [conversation, eventLog]) list.scrollToEnd();
    view.leftWhileTalking = false;
  }

  async function loadComparison(comparisonId) {
    const { createComparisonScreen } = await import('./playground/comparison-screen.js');
    const comparison = createComparisonScreen({
      container: parts.comparison,
      dialogElement: parts.profileDialog,
      translate,
      idFor,
      listening,
      store: storage.comparisons,
      catalog,
      credentials,
      createSetup: () => createSetup({ ...setupBase, microphoneFields: [], storedMicrophone: {} }),
      currentSettings: setup.snapshot,
      presets: presets.list,
      connectionMode: () => view.connectionMode,
      createRunner: (handlers) => createSessionRunner({ ...runnerBase, demoContent: () => ({ ...demoContent(), dialogue: [] }), ...handlers }),
      openMicrophone: () => openMicrophone(setup.microphone()),
      formatDate,
      adapterLabel: engineLabel,
      askForKey: ({ platform, returnFocus, isForQuestion }) => keyFlow.ask({ platform, afterSave: isForQuestion ? 'comparison' : null, returnFocus }),
      onOpenInTalk: openInTalk,
      onSavePreset: config.onSavePreset ? (preset) => callHost(config.onSavePreset, preset) : null,
      splits: { read: () => preferences.readObject('compare-split'), write: (shares) => preferences.write('compare-split', shares) },
      onBusy: () => {
        renderSessionControls();
        renderConnectionMode();
        history.render();
      },
    });
    await comparison.open(comparisonId);
    return comparison;
  }

  async function loadUsage() {
    const { createUsageScreen } = await import('./playground/usage-screen.js');
    let usage = null;
    return {
      show: (sessionId) => {
        usage?.close();
        if (sessionId) view.usage = { session: sessionId };
        usage = createUsageScreen(parts.usage, {
          translate,
          usageStore: storage.usage,
          historyStore,
          saveFile,
          view: view.usage,
          onViewChange: (usageView) => {
            view.usage = usageView;
          },
          canOpenRecord: () => !isAnythingRunning(),
          onOpenRecord: openRecord,
          onStart: () => screens.select('conversation'),
        });
      },
      leave: () => usage?.close(),
    };
  }

  function showUsage(sessionId = null) {
    history.setOpen(false);
    screens.select('usage', sessionId);
  }

  function openInTalk(settings) {
    screens.select('conversation');
    if (applySettings(settings)) callHost(config.onSettingsChange, setup.snapshot());
    frame.selectTab('conversation');
  }

  function showKeys() {
    renderSetup();
    screens.comparison()?.renderKeys();
  }

  function noteToolsChanged() {
    callHost(config.onToolSetupChange, tools.getSetup());
    mcpDialog.showOffered(tools.offered({ connectionMode: 'live' }).length);
    guide.render();
    renderSettings();
  }

  async function showServers(open) {
    mcpDialog.open();
    mcpDialog.showNote(tools.servers.isMounted() ? '' : () => translate('mcp.loading'));
    try {
      await open();
      mcpDialog.showNote('');
    } catch {
      mcpDialog.showNote(() => translate('mcp.loadFailed'));
    }
  }

  async function finishSignIn() {
    if (!tools || !pageQuery.get('state') || !(pageQuery.get('code') || pageQuery.get('error'))) return;
    const server = await tools.servers.finishSignIn().catch(() => null);
    if (server) mcpDialog.open();
  }

  async function connectThenStart(afterSave) {
    view.connectingServers = true;
    renderSessionControls();
    renderIdleHint();
    const missing = await tools.servers.connectSaved().catch(() => [translate('mcp.title')]);
    if (stopListening.signal.aborted) return;
    view.connectingServers = false;
    view.missingServers = missing;
    renderSessionControls();
    renderIdleHint();
    if (afterSave === 'voice') openVoiceMode({ serversTried: true });
    else startSession(afterSave, { serversTried: true });
  }

  function toolSupport() {
    return setup.adapter().toolSupport?.(setup.settings()) ?? { calls: false };
  }

  function offeredTools() {
    return tools && toolSupport().calls ? tools.offered({ connectionMode: view.connectionMode }) : [];
  }

  function toolsView() {
    const { calls, chooser } = toolSupport();
    if (!tools || !calls) return null;
    return {
      sources: tools.sources(),
      entries: tools.entries(),
      offeredCount: offeredTools().length,
      chooser,
      isDemo: !onLiveApi(),
      acceptsServers: tools.acceptsServers,
      isSourceOpen: (sourceId) => view.openSources.has(sourceId),
      onSourceFold: (sourceId, open) => (open ? view.openSources.add(sourceId) : view.openSources.delete(sourceId)),
      onSourceChange: tools.changeSource,
      onToolMode: tools.setToolMode,
      onServersOpen: (sourceId) => showServers(() => tools.servers.open(sourceId)),
    };
  }

  function focusedSettingId() {
    const focused = parts.scope.getRootNode?.().activeElement;
    return focused && parts.settings.contains?.(focused) ? focused.id : '';
  }

  function renderSettings() {
    const platform = setup.platform();
    const refocusId = focusedSettingId();
    renderSettingsPanel(parts.settings, {
      translate,
      idFor,
      platforms: catalog.platforms,
      platform,
      adapterLabel: engineLabel,
      adapter: setup.adapter(),
      settings: setup.settings(),
      micFields: setup.micFields,
      micSettings: setup.microphone(),
      sessionActive: runner.isActive(),
      keyLocked: runner.isActive(),
      applyMessage: wordsOf(view.applyMessage),
      keyState: credentials.keyState(platform.id),
      connectionMode: view.connectionMode,
      commonKeys: COMMON_SETTING_KEYS,
      unusedCommonKeys: setup.unusedCommonKeys(),
      tools: toolsView(),
      isGroupOpen: (group, openByDefault) => view.openGroups.get(group) ?? (openByDefault || !isNarrow()),
      onGroupToggle: (group, open) => view.openGroups.set(group, open),
      onPlatformChange: (platformId) => {
        setup.selectPlatform(platformId);
        showChosenModel();
      },
      onModelChange: (modelId) => {
        setup.selectModel(modelId);
        showChosenModel();
      },
      onSettingChange: (key, value) => {
        const { fieldsChanged } = setup.change(key, value);
        noteEdited();
        if (fieldsChanged) renderSettings();
      },
      onMicChange: (key, value) => {
        setup.changeMicrophone(key, value);
        preferences.write('mic', setup.microphone());
        noteEdited();
      },
      onShare: shareDialog ? shareSetup : null,
      onKeyOpen: () => openKeyDialog(null, focusOn('key-button')),
      onApply: applyLiveSettings,
      presets: presets.list(),
      presetId: presets.chosenId(),
      typedPresetName: presets.typedName(),
      onPresetType: presets.typeName,
      onPresetChoose: choosePreset,
      onPresetSave: config.onSavePreset ? () => setNamingPreset(true) : null,
      onPresetName: savePreset,
      onPresetNameCancel: () => setNamingPreset(false),
      onPresetDelete: config.onDeletePreset && presets.chosenIsSaved() ? deletePreset : null,
    });
    if (refocusId) parts.settings.querySelector(`#${refocusId}`)?.focus?.({ preventScroll: true });
  }

  function renderSetup() {
    parts.sessionModel.textContent = modelLine();
    renderIdleHint();
    renderSessionControls();
    renderSettings();
  }

  function showChosenModel() {
    view.applyMessage = null;
    refreshTextInput();
    renderSetup();
    callHost(config.onSettingsChange, setup.snapshot());
  }

  function openKeyDialog(afterSave, returnFocus) {
    const platform = setup.platform();
    if (!credentials.keyState(platform.id).canEdit || runner.isActive()) return;
    keyFlow.ask({ platform, afterSave, returnFocus });
  }

  function continueAfterKey(prompt) {
    if (prompt.afterSave === 'comparison') {
      screens.comparison().continueAfterKey();
      return;
    }
    if (prompt.platformId !== setup.platform().id) return;
    if (prompt.afterSave === 'voice') openVoiceMode();
    if (prompt.afterSave === 'session') startSession();
  }

  function setNamingPreset(naming) {
    presets.typeName(naming ? '' : null);
    renderSettings();
    if (naming) focusOn('preset-name')()?.focus?.();
  }

  function savePreset(name) {
    const trimmed = name.trim();
    if (!trimmed) return;
    presets.typeName(null);
    callHost(config.onSavePreset, { ...setup.snapshot(), name: trimmed });
    presets.chooseSaved(trimmed);
    renderSettings();
  }

  function deletePreset() {
    const preset = presets.chosen();
    if (preset) callHost(config.onDeletePreset, { id: preset.id, name: preset.name });
  }

  function noteEdited() {
    if (presets.chosenId() !== null) {
      presets.forget();
      const presetSelect = focusOn('preset')();
      if (presetSelect) presetSelect.value = '';
    }
    callHost(config.onSettingsChange, setup.snapshot());
  }

  function showAppliedSettings() {
    view.applyMessage = null;
    refreshTextInput();
    renderSetup();
  }

  function applySettings(snapshot) {
    if (runner.isActive() || !isPlainObject(snapshot)) return false;
    keyFlow.settleIfAsking();
    setup.apply(snapshot);
    presets.forget();
    showAppliedSettings();
    return true;
  }

  function choosePreset(presetId) {
    if (runner.isActive()) return;
    const preset = presets.choose(presetId);
    if (!preset) return;
    setup.apply(preset.snapshot);
    showAppliedSettings();
    callHost(config.onSettingsChange, setup.snapshot());
  }

  function setPresets(candidates) {
    presets.fill(candidates);
    renderSettings();
  }

  function setPrices(given) {
    const problems = catalog.priceBook.set(given);
    renderMetrics();
    return problems;
  }

  function renderMetrics() {
    sessionBar.renderCost({ sessionActive: runner.isActive(), cost: runner.cost(), costParts: runner.costParts() });
    const viewed = view.viewedRecord;
    renderMetricsPanel(parts.metrics, {
      summary: viewed ? viewed.summary : runner.summary(),
      cost: viewed ? viewed.cost : runner.cost(),
      costParts: viewed ? (viewed.costParts ?? []) : runner.costParts(),
      priceTable: viewed ? null : catalog.priceBook.current(),
      onOpenUsage: viewed && keepsUsage ? () => showUsage(viewed.id) : null,
      translate,
    });
  }

  function renderSessionControls() {
    sessionBar.renderSession({ sessionActive: runner.isActive(), needsKey: needsKeyFirst() && features.keyInput, sessionState: runner.state() });
    parts.sessionToggle.disabled = view.connectingServers;
    screens.render();
  }

  function chooseLinkedModel() {
    const modelId = setupLink?.model;
    const platform = modelId && catalog.platforms.find(({ models }) => models.some((model) => model.id === modelId));
    if (!platform) return modelId ?? null;
    setup.selectPlatform(platform.id);
    setup.selectModel(modelId);
    return null;
  }

  function linkedKeyState() {
    if (needsHostServer()) return 'needsServer';
    if (!needsKeyFirst()) return 'ready';
    return features.keyInput ? 'missing' : 'noHostKey';
  }

  function openGuide() {
    const missingModel = chooseLinkedModel();
    return createSetupGuide({
      container: parts.setupGuide,
      translate,
      link: setupLink,
      servers: features.mcpServers ? (tools?.servers ?? null) : null,
      usesRegistry: features.mcpRegistry,
      registryUrl: config.mcpRegistryUrl,
      situation: () => ({
        canSetUp: onLiveApi() && !runner.isActive() && !view.connectingServers && !view.viewedRecord,
        modelLine: modelLine(),
        missingModel,
        platform: setup.platform(),
        keyState: linkedKeyState(),
      }),
      actions: {
        askForKey: () => openKeyDialog(null, () => parts.setupGuide.querySelector('.primary')),
        openServer: (server) => showServers(() => tools.servers.open(server)),
        start: () => startSession(),
        closed: () => {
          renderIdleHint();
          parts.sessionToggle.focus();
        },
      },
      onLeave: storage.setupLink.forget,
    });
  }

  function shareSetup() {
    const { shared, ...notShared } = sortForSharing(tools?.addedServers() ?? []);
    const servers = shared.map(({ url }) => ({ url, registryName: guide.registryNameOf(url) }));
    shareDialog.open({
      link: writeSetupLink(config.sharePageUrl, { model: setup.settings().model, servers }),
      modelLine: modelLine(),
      servers: shared,
      notShared,
    });
  }

  function renderIdleHint() {
    guide.render();
    if (guide.isShown()) {
      conversation.setIdleHint('');
      return;
    }
    if (view.connectingServers) {
      conversation.setIdleHint(translate('mcp.connecting'), {});
      return;
    }
    const platform = setup.platform();
    const adapter = setup.adapter();
    const hintKey = idleHintKey({
      sessionActive: runner.isActive(),
      sessionState: runner.state(),
      connectionMode: view.connectionMode,
      textInput: adapter.capabilities.textInput,
      needsServer: needsHostServer(),
      hasCredential: credentials.has(platform.id),
      keyInput: features.keyInput,
    });
    const link = linksToKeyPage(hintKey) ? { href: platform.keyPageUrl, text: translate('settings.getKey') } : null;
    const action =
      offersDemo(hintKey) && features.demo ? { iconName: DEMO_ICON, text: translate('conversation.tryDemo'), part: 'try-demo', onClick: startDemo } : null;
    conversation.setIdleHint(translate(hintKey, { platform: translate(platform.labelKey), engine: translate(adapter.labelKey) }), { link, action });
  }

  function startDemo() {
    chooseConnection('mock');
    startSession();
  }

  function renderVoiceMode() {
    voiceMode.update({
      modelLine: modelLine(),
      sessionState: runner.state(),
      connectionMode: view.connectionMode,
      micMuted: runner.micMuted(),
      micAvailable: runner.canMuteMicrophone(),
      captions: view.captions,
    });
  }

  function openVoiceMode({ serversTried = false } = {}) {
    if (!runner.isActive() && !startSession('voice', { serversTried })) return;
    dictation?.drop();
    history.setOpen(false);
    voiceMode.open();
    renderVoiceMode();
  }

  function renderAudioToggles() {
    sessionBar.renderMutes({
      soundMuted: runner.soundMuted(),
      micMuted: runner.micMuted(),
      micAvailable: runner.canMuteMicrophone(),
      micHeld: runner.isMicrophoneHeld(),
    });
    renderVoiceMode();
  }

  function toggleMicrophone() {
    runner.toggleMicrophone();
    renderAudioToggles();
  }

  function isAnythingRunning() {
    return runner.isActive() || screens.isBusy();
  }

  function renderConnectionMode() {
    sessionBar.renderConnection({ connectionMode: view.connectionMode, sessionActive: isAnythingRunning() });
  }

  function chooseConnection(mode) {
    if (isAnythingRunning()) return;
    view.connectionMode = mode;
    preferences.write('connection', mode);
    renderConnectionMode();
    renderSetup();
    screens.comparison()?.changeConnection();
  }

  function refreshTextInput() {
    if (OVER_STATES.includes(runner.state())) dictation?.drop();
    conversation.setTextInput({ supported: setup.adapter().capabilities.textInput, enabled: runner.state() === 'ready' });
  }

  function showSessionEvent(event, summary) {
    conversation.handle(event, summary);
    voiceMode.handle(event);
    tools?.handle(event, runner.answerTool);
    if (event.type === 'state') {
      renderSessionControls();
      renderIdleHint();
      refreshTextInput();
      renderVoiceMode();
    }
    renderMetrics();
  }

  function showSessionEnd(record) {
    tools?.endSession();
    if (record) callHost(config.onSessionEnd, record);
    view.applyMessage = null;
    renderSessionControls();
    renderMetrics();
    renderConnectionMode();
    renderAudioToggles();
    refreshTextInput();
    renderSettings();
    history.render();
  }

  function applyLiveSettings() {
    const result = runner.applySettings(setup.settings());
    view.applyMessage = result.applied
      ? () => translate('settings.applied')
      : () => translate('settings.restartNeeded', { keys: result.restartKeys.map((key) => translate(`field.${key}`)).join(', ') });
    renderSettings();
  }

  function leaveRecordView() {
    if (!view.viewedRecord) return;
    view.viewedRecord = null;
    eventLog.reset();
    renderMetrics();
  }

  async function openRecord(recordId) {
    const record = await historyStore.read(recordId);
    if (isAnythingRunning()) return false;
    screens.select('conversation');
    if (!record) {
      leaveRecordView();
      conversation.reset();
      conversation.showNotice(() => translate('history.missing'));
      return false;
    }
    const heading = () => translate('history.opened', { date: formatDate(record.startedAt), engine: recordEngineText(record, engineLabel) });
    view.viewedRecord = record;
    guide.leave();
    conversation.showRecord({ heading, turns: record.turns, notes: record.notes });
    eventLog.reset();
    eventLog.add(record.events);
    renderMetrics();
    history.setOpen(false);
    frame.selectTab('conversation');
    return true;
  }

  function refuseStart(noticeKey, names) {
    voiceMode.close();
    leaveRecordView();
    conversation.reset();
    conversation.showNotice(() => translate(noticeKey, names()));
  }

  function askForKey(platform, afterSave) {
    if (!features.keyInput) {
      refuseStart('error.noHostKey', () => ({ platform: translate(platform.labelKey) }));
      return;
    }
    voiceMode.close();
    openKeyDialog(afterSave, () => parts.sessionToggle);
  }

  function startSession(afterSave = 'session', { serversTried = false } = {}) {
    if (view.connectingServers) return false;
    const adapter = setup.adapter();
    const platform = setup.platform();
    if (needsHostServer()) {
      refuseStart('error.needsServer', () => ({ engine: translate(adapter.labelKey) }));
      return false;
    }
    if (needsKeyFirst()) {
      askForKey(platform, afterSave);
      return false;
    }
    if (!serversTried && onLiveApi() && toolSupport().calls && tools?.servers.isWaiting()) {
      connectThenStart(afterSave);
      return false;
    }
    leaveRecordView();
    view.applyMessage = null;
    conversation.reset();
    eventLog.reset();
    tools?.forgetCalls();
    const names = view.missingServers.join(', ');
    if (names) conversation.showNotice(() => translate('mcp.missing', { names }));
    view.missingServers = [];
    guide.leave();
    runner.start({
      connectionMode: view.connectionMode,
      platformId: platform.id,
      adapter,
      settings: setup.settings(),
      tools: offeredTools(),
      micSettings: setup.microphone(),
    });
    renderConnectionMode();
    renderAudioToggles();
    renderSettings();
    history.render();
    return true;
  }

  function listen() {
    parts.scope.addEventListener(
      'keydown',
      (event) => {
        if (event.key !== 'Escape' || [keyFlow, voiceMode, mcpDialog, shareDialog].some((dialog) => dialog?.isOpen()) || screens.comparison()?.isEditing())
          return;
        history.setOpen(false);
        frame.setAboutOpen(false);
      },
      listening,
    );
    const closeTip = () => closeInfoTip(parts.settings);
    parts.settings.addEventListener('scroll', closeTip, listening);
    globalThis.addEventListener?.('scroll', closeTip, { ...listening, capture: true });
    globalThis.addEventListener?.(
      'pagehide',
      () => {
        runner.stop({ immediate: true });
        screens.comparison()?.leave();
      },
      listening,
    );
  }

  function destroy() {
    runner.stop({ immediate: true });
    screens.close();
    voiceMode.close();
    keyFlow.close();
    mcpDialog.close();
    shareDialog?.close();
    stopListening.abort();
    tools?.destroy();
    target.replaceChildren();
    historyStore.close();
    storage.usage.close();
    storage.comparisons.close();
  }

  function demoContent() {
    return { ...mockContentFor(translate.language), voice: view.demoVoice };
  }

  async function loadDemoVoice() {
    const { language } = translate;
    view.demoVoice = null;
    const voice = await loadMockVoice(mockLanguageFor(language), mockContentFor(language), { baseUrl: config.assetBaseUrl }).catch(() => null);
    if (language === translate.language) view.demoVoice = voice;
  }

  function renderState() {
    renderConnectionMode();
    renderAudioToggles();
    renderSetup();
    renderMetrics();
    refreshTextInput();
    dictation?.render();
  }

  function setLanguage(language) {
    if (!languages.includes(language)) return false;
    if (language === translate.language) return true;
    translate.speak(language);
    loadDemoVoice();
    presets.respeak();
    rewrite(parts.scope);
    renderState();
    tools?.servers.respeak();
    return true;
  }

  loadDemoVoice();
  setup.start(config.initial);
  const guide = openGuide();
  frame.render();
  history.renderToggle();
  frame.selectTab('conversation');
  renderState();
  listen();
  finishSignIn();
  const { problems } = readPrices({ prices: config.catalog.prices ?? {}, pricesDate: config.catalog.pricesDate });
  for (const problem of problems) console.warn(`catalog.prices: ${problem}`);
  return {
    destroy,
    getSettings: setup.snapshot,
    applySettings,
    openRecord,
    setLanguage,
    setPresets,
    setPrices,
    getToolSetup: () => tools?.getSetup() ?? null,
    applyToolSetup: (toolSetup) => tools?.applySetup(toolSetup),
  };
}
