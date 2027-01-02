import { decodeClip } from '../audio/clip.js';
import { systemClock } from '../lib/clock.js';
import { freeName } from '../lib/free-name.js';
import { ONE_LANE_WIDTH } from '../lib/layout.js';
import { newId as randomId } from '../lib/new-id.js';
import {
  NO_COST,
  addCost,
  addProfile,
  addTurn,
  costSince,
  hasSameSettings,
  joinRun,
  recordCost,
  recordResult,
  removeProfile,
  removeTurn,
  replaceProfile,
  startRun,
} from '../lib/comparison.js';
import { laneOf, summaryOf } from '../lib/comparison-view.js';
import { createComparisonComposer } from '../ui/comparison-composer.js';
import { createComparisonDebug } from '../ui/comparison-debug.js';
import { createComparisonHead } from '../ui/comparison-head.js';
import { createComparisonLanes } from '../ui/comparison-lanes.js';
import { renderComparisonReport } from '../ui/comparison-report.js';
import { element, focusedIn } from '../ui/dom.js';
import { createFold } from '../ui/fold.js';
import { MIDDLE_DOT, messageText, secondsText } from '../ui/format.js';
import { createSplitHandle, shareWithin } from '../ui/split-handle.js';
import { onRewrite, rewrite, wordsOf } from '../ui/words.js';
import { createComparisonLane } from './comparison-lane.js';
import { createComparisonLibrary } from './comparison-library.js';
import { createComparisonRunner } from './comparison-runner.js';
import { createProfileEditor } from './profile-editor.js';
import { createQuestionDraft } from './question-draft.js';

const BOTTOM_SHARES = { debug: 45, report: 25 };

export function createComparisonScreen({
  container,
  dialogElement,
  translate,
  idFor,
  listening,
  store,
  catalog,
  credentials,
  createSetup,
  currentSettings,
  presets,
  connectionMode,
  createRunner,
  openMicrophone,
  formatDate,
  adapterLabel,
  askForKey,
  onOpenInTalk,
  onSavePreset,
  onBusy,
  splits,
  newId = randomId,
  now = Date.now,
  clock = systemClock,
}) {
  const view = { runId: null, ownRunId: null, notice: '', problem: '' };
  const debugs = new Map();
  const openByHand = { debug: null, report: null };
  const shares = keptShares();
  let sample = { comparisonId: null, text: null };
  let audio = null;
  let wasBusy = false;
  let afterKey = null;
  let draftPhase = 'typing';

  const headPart = element('div', { className: 'compare-head' });
  const keptNote = element('p', { className: 'compare-kept', role: 'status' }, () => translate('compare.notKept'));
  const runNote = element('p', { className: 'compare-run-note', role: 'status' }, () => translate('compare.viewingRun'));
  const lanesPart = element('div', { className: 'compare-lanes-area' });
  const composerPart = element('div', { className: 'composer-area' });
  const reportBody = element('div', { className: 'compare-report-body' });
  const reportPart = createFold(
    {
      iconName: 'columns',
      label: () => translate('compare.report'),
      className: 'compare-report',
      part: 'comparison-report',
      onToggle: (isOpen) => keepOpen('report', isOpen),
    },
    [reportBody],
  );
  const reportHandle = createSplitHandle({
    label: () => translate('compare.resizeReport'),
    resized: () => reportPart,
    onResize: (share) => resize('report', share),
    onSettled: keepShares,
  });
  const scrollPart = element('div', { className: 'compare-scroll' }, [lanesPart, reportHandle.root, reportPart]);

  const library = createComparisonLibrary({ store, translate, newId, now, onChange: render });
  const asker = createComparisonRunner({
    createLane,
    clipFor,
    onTurn: (turn) => change(joinRun(library.current(), view.ownRunId, { turn, profiles: answering })),
    onResult: ({ turn, profile, result }) => change(recordResult(library.current(), view.ownRunId, { turnId: turn.id, profileId: profile.id, result })),
    onChange: showProgress,
    onIdleEnd: () => {
      view.notice = () => translate('compare.idleEnded');
      render();
    },
    clock,
  });
  let answering = [];
  const draft = createQuestionDraft({ openMicrophone, audioContext, language: spokenLanguage, onChange: showDraft, clock });
  const head = createComparisonHead(headPart, {
    translate,
    idFor,
    onChoose: (comparisonId) => switchTo(() => library.choose(comparisonId)),
    onRename: (name) => change({ ...library.current(), name }),
    onNew: () => switchTo(library.startNew),
    onCopy: async () => {
      await switchTo(library.copyCurrent);
      view.notice = () => translate('compare.copied');
      render();
    },
    onDelete: () => switchTo(library.removeCurrent),
    onDisconnect: () => {
      asker.stop();
      asker.endLanes();
      render();
    },
  });
  const lanes = createComparisonLanes(lanesPart, {
    translate,
    describeProfile: (profile) => () => engineLine(profile),
    debugOf,
    onAdd: () => editor.open({ settings: currentSettings(), others: library.current().profiles }),
    actions: {
      onEdit: (profile) => editor.open({ profile, settings: profile.settings, others: library.current().profiles.filter(({ id }) => id !== profile.id) }),
      onOpenInTalk: (profile) => onOpenInTalk(profile.settings),
      onSaveAsPreset: onSavePreset ? savePreset : null,
      onRemove: (profile) => {
        const position = library.current().profiles.indexOf(profile);
        asker.retireLane(profile.id);
        debugs.delete(profile.id);
        change(removeProfile(library.current(), profile.id));
        lanes.focusNear(position);
      },
    },
  });
  const composer = createComparisonComposer(composerPart, {
    translate,
    onSend: send,
    onRecord: () => {
      view.problem = '';
      if (isSample()) draft.write('');
      draft.record();
    },
    onStopRecording: () => draft.finish(),
    onDropClip: () => draft.clear(),
    onDraft: (text) => {
      view.problem = '';
      draft.write(text);
    },
    onStop: () => asker.stop(),
    onSkip: () => asker.skip(),
  });
  const editor = createProfileEditor({
    dialogElement,
    translate,
    idFor,
    createSetup,
    catalog,
    credentials,
    presets,
    connectionMode,
    adapterLabel,
    askForKey: (platform, returnFocus) => askForKey({ platform, returnFocus, isForQuestion: false }),
    listening,
    onSave: saveProfile,
  });

  const barPart = element('div', { className: 'compare-bar' }, [headPart, lanes.tabs, head.disconnectButton]);

  const runWith = (runId) => library.current().runs.find(({ id }) => id === runId) ?? null;
  const currentRun = () => runWith(view.ownRunId) ?? library.current().runs.at(-1) ?? null;
  const shownRun = () => runWith(view.runId) ?? currentRun();
  const shownProfiles = () => (shownRun() === currentRun() ? library.current().profiles : shownRun().profiles);

  function keptShares() {
    const kept = splits.read();
    return Object.fromEntries(Object.entries(BOTTOM_SHARES).map(([name, share]) => [name, Number.isFinite(kept[name]) ? shareWithin(kept[name]) : share]));
  }

  function showShares() {
    for (const [name, share] of Object.entries(shares)) scrollPart.style.setProperty(`--${name}-share`, `${share}%`);
    reportHandle.showShare(shares.report);
  }

  function resize(name, share) {
    shares[name] = share;
    showShares();
  }

  function keepShares() {
    splits.write(shares);
    render();
  }

  const hasRoom = () => container.clientWidth >= ONE_LANE_WIDTH;
  const isDemo = () => connectionMode() === 'mock';
  const isSample = () => draft.current().text === sample.text;

  function engineLine({ name, settings }) {
    return [adapterLabel(settings.adapterId), settings.model].filter((part) => part !== name).join(MIDDLE_DOT);
  }

  function writeSample(comparisonId) {
    sample = { comparisonId, text: translate('compare.demoQuestion') };
    draft.write(sample.text);
  }

  function offerSample() {
    const { id, turns } = library.current();
    const { text, clip, phase } = draft.current();
    const isWanted = isDemo() && !turns.length;
    if (isWanted && sample.comparisonId !== id && !text && !clip && phase === 'typing') writeSample(id);
    if (isDemo() || sample.comparisonId !== id) return;
    if (isSample()) draft.write('');
    sample = { comparisonId: null, text: null };
  }

  function isOpen(name) {
    return openByHand[name] ?? (hasRoom() || !asker.isBusy());
  }

  function keepOpen(name, isWanted) {
    openByHand[name] = isWanted;
    render();
  }

  function debugOf({ id }) {
    if (!debugs.has(id))
      debugs.set(
        id,
        createComparisonDebug({
          translate,
          onToggle: (isWanted) => keepOpen('debug', isWanted),
          onResize: (share) => resize('debug', share),
          onSettled: keepShares,
        }),
      );
    return debugs.get(id);
  }

  function audioContext() {
    audio ??= new AudioContext();
    audio.resume().catch(() => {});
    return audio;
  }

  function spokenLanguage() {
    const chosen = library.current().profiles.map(({ settings }) => settings.common.language);
    return chosen.find(Boolean) ?? globalThis.navigator?.language ?? translate.language;
  }

  function isMissing({ settings }) {
    if (!catalog.hasPlatform(settings.platformId)) return true;
    return !catalog.findPlatform(settings.platformId).models.some(({ id, adapterId }) => id === settings.model && adapterId === settings.adapterId);
  }

  function engineOf({ settings }) {
    const setup = createSetup();
    setup.start(settings);
    return { platform: setup.platform(), adapter: setup.adapter(), settings: setup.settings() };
  }

  function change(next) {
    library.change(next);
    render();
  }

  function createLane(profile) {
    const { platform, adapter, settings } = engineOf(profile);
    const { id: comparisonId } = library.current();
    const run = currentRun();
    let countedCost = NO_COST;
    return createComparisonLane({
      engine: { platformId: platform.id, adapter, settings, micSettings: {}, usageIds: { groupId: run.id, laneId: profile.id } },
      connectionMode: run.connectionMode,
      audioContext: audioContext(),
      createRunner,
      debug: debugOf(profile),
      clock,
      onChange: () => updateLane(profile.id),
      onCost: (cost) => {
        const comparison = library.find(comparisonId);
        const runCosts = comparison?.runs.find(({ id }) => id === run.id)?.costs;
        if (!runCosts) return;
        change(recordCost(comparison, run.id, { profileId: profile.id, cost: addCost(runCosts[profile.id] ?? NO_COST, costSince(countedCost, cost)) }));
        countedCost = cost;
      },
    });
  }

  async function clipFor(turn) {
    if (!turn.clipId) return null;
    const context = audioContext();
    const saved = await store.readClip(turn.clipId);
    return saved ? decodeClip(context, saved.bytes) : null;
  }

  function refuse(words) {
    view.problem = words;
    renderComposer();
    return null;
  }

  function readyProfiles(tryAgain) {
    const known = library.current().profiles.filter((profile) => !isMissing(profile));
    if (!library.current().profiles.length) return refuse(() => translate('compare.needProfile'));
    if (!known.length) return refuse(() => translate('compare.noneCanAnswer'));
    if (isDemo()) return known;
    for (const profile of known) {
      const { platform, adapter } = engineOf(profile);
      if (credentials.needsServer(platform.id, adapter)) return refuse(() => translate('error.needsServer', { engine: translate(adapter.labelKey) }));
      if (credentials.has(platform.id)) continue;
      if (!credentials.keyState(platform.id).canEdit) return refuse(() => translate('error.noHostKey', { platform: translate(platform.labelKey) }));
      afterKey = tryAgain;
      askForKey({ platform, returnFocus: composer.focus, isForQuestion: true });
      return null;
    }
    return known;
  }

  function beginRun() {
    asker.retireLanes();
    for (const debug of debugs.values()) debug.reset();
    view.ownRunId = newId();
    change(startRun(library.current(), { id: view.ownRunId, at: new Date(now()).toISOString(), connectionMode: connectionMode() }));
  }

  async function ask(turns, profiles) {
    answering = profiles;
    view.ownRunId = currentRun().id;
    view.runId = null;
    view.notice = '';
    view.problem = '';
    await asker.ask({ turns, profiles });
    render();
  }

  async function send() {
    const { text, clip, phase } = draft.current();
    if (asker.isBusy() || phase !== 'typing') return;
    if (!text.trim()) {
      refuse(() => translate('compare.emptyQuestion'));
      return;
    }
    const profiles = readyProfiles(send);
    if (!profiles) return;
    audioContext();
    const turn = { id: newId(), kind: clip ? 'voice' : 'typed', text: text.trim(), clipId: clip ? newId() : null, clipMs: clip?.durationMs ?? null };
    if (clip) store.saveClip({ id: turn.clipId, bytes: clip.bytes, mimeType: clip.mimeType });
    draft.clear();
    change(addTurn(library.current(), turn));
    if (currentRun()?.connectionMode !== connectionMode()) beginRun();
    await ask([turn], profiles);
  }

  async function runAgain() {
    const { turns } = library.current();
    if (asker.isBusy() || draft.current().phase !== 'typing' || !turns.length) return;
    const profiles = readyProfiles(runAgain);
    if (!profiles) return;
    audioContext();
    const isFromReport = focusedIn(reportBody) !== null;
    beginRun();
    const asked = ask(turns, profiles);
    if (isFromReport) composer.focusAction();
    await asked;
  }

  function saveProfile({ profile, name, settings }) {
    const isOnlyRenamed = profile !== null && hasSameSettings(profile.settings, settings);
    const saved = { id: isOnlyRenamed ? profile.id : newId(), name, settings };
    if (profile && !isOnlyRenamed) asker.retireLane(profile.id);
    Object.assign(view, { runId: null, problem: '' });
    change(profile ? replaceProfile(library.current(), profile.id, saved) : addProfile(library.current(), saved));
    lanes.show(saved.id, { takesFocus: true });
  }

  function savePreset(profile) {
    const setup = createSetup();
    setup.start(profile.settings);
    const name = freeName(
      profile.name,
      presets().map((preset) => preset.name),
    );
    onSavePreset({ ...setup.snapshot(), name, keepsModel: true });
    view.notice = () => translate('compare.presetSaved', { name });
    renderComposer();
  }

  async function switchTo(choose) {
    if (asker.isBusy()) return;
    asker.retireLanes();
    draft.clear();
    Object.assign(view, { runId: null, notice: '', problem: '' });
    await choose();
    render();
  }

  function phaseOf(profile) {
    const current = asker.current();
    const isWaiting = current && answering.indexOf(profile) > current.position;
    const phase = asker.phaseOf(profile.id);
    return isWaiting && phase !== 'connecting' ? 'waiting' : phase;
  }

  function laneViewOf(profile) {
    const run = shownRun();
    const current = asker.current();
    const isAnswering = run === currentRun() && current?.profile?.id === profile.id;
    return {
      lane: laneOf(run, profile, { answeringTurnId: isAnswering ? current.turn.id : null, answerSoFar: asker.answerSoFar(profile.id) }),
      phase: phaseOf(profile),
      isMissing: isMissing(profile),
      isCurrentProfile: library.current().profiles.includes(profile),
      isLocked: asker.isBusy(),
      isLatestRun: run === currentRun(),
      debugView: { isOpen: isOpen('debug'), isAlwaysShown: hasRoom(), share: shares.debug },
    };
  }

  function updateLane(profileId) {
    const profile = shownProfiles().find(({ id }) => id === profileId);
    if (profile) lanes.updateLane(laneViewOf(profile));
    showConnection();
    renderComposer();
  }

  function showConnection() {
    const wasFocused = focusedIn(barPart) === head.disconnectButton;
    head.showConnected(asker.isConnected());
    if (wasFocused && head.disconnectButton.hidden) composer.focusAction();
  }

  function statusText() {
    const current = asker.current();
    if (!current) return wordsOf(view.notice);
    if (!current.profile) return translate('compare.starting');
    return translate('compare.progress', {
      turn: library.current().turns.findIndex(({ id }) => id === current.turn.id) + 1,
      name: current.profile.name,
      position: current.position + 1,
      count: current.profileCount,
    });
  }

  function hintText({ phase, isSupported, isUnusable, hasListened, clip }) {
    if (!isSupported) return translate('compare.voiceUnsupported');
    if (isUnusable) return translate('dictation.unusable');
    return phase === 'listening' || (hasListened && clip) ? translate('compare.soundNotice') : '';
  }

  function renderComposer() {
    if (!library.current()) return;
    const current = draft.current();
    const { text, clip, partial, phase, problemKey, canListen } = current;
    const hint = hintText(current);
    const problem = wordsOf(view.problem) || (problemKey ? messageText(problemKey, translate) : '');
    composer.update({
      draft: text,
      clipText: clip ? secondsText(clip.durationMs, translate, 1) : '',
      partial: partial || translate('dictation.listening', { language: spokenLanguage() }),
      recording: phase === 'listening',
      canRecord: canListen,
      isPreparing: phase === 'preparing',
      isBusy: asker.isBusy(),
      statusText: statusText(),
      problemText: problem === hint ? '' : problem,
      hintText: hint,
    });
  }

  function showDraft() {
    renderComposer();
    const { phase } = draft.current();
    if (phase === draftPhase) return;
    draftPhase = phase;
    if (library.current()) renderReport();
  }

  function renderReport() {
    const comparison = library.current();
    const run = shownRun();
    renderComparisonReport(reportBody, {
      translate,
      idFor,
      script: comparison.turns,
      runs: comparison.runs.map(({ id, startedAt, connectionMode: mode }, index) => ({
        id,
        label: translate('compare.runOption', { number: index + 1, date: formatDate(startedAt), mode: translate(`connection.${mode}`) }),
      })),
      runId: run?.id ?? null,
      summary: summaryOf(run, shownProfiles()),
      isLocked: asker.isBusy(),
      canRunAgain: comparison.turns.length > 0 && comparison.profiles.length > 0 && draft.current().phase === 'typing',
      onRunAgain: runAgain,
      onChooseRun: (runId) => {
        view.runId = runId;
        render();
      },
      onRemoveTurn: (turn) => change(removeTurn(library.current(), turn.id)),
    });
  }

  function render() {
    const comparison = library.current();
    if (!comparison) return;
    const run = shownRun();
    head.update({ comparisons: library.list(), current: comparison, isLocked: asker.isBusy() });
    keptNote.hidden = library.isKept();
    runNote.hidden = run === currentRun();
    offerSample();
    showFolds();
    lanes.update({ lanes: shownProfiles().map(laneViewOf), isLocked: asker.isBusy(), isDemo: isDemo() });
    renderComposer();
    showConnection();
    renderReport();
    if (wasBusy === asker.isBusy()) return;
    wasBusy = asker.isBusy();
    onBusy();
  }

  function showProgress() {
    render();
    const profile = asker.current()?.profile;
    if (profile) lanes.show(profile.id);
  }

  function showFolds() {
    const hasReport = library.current().turns.length > 0 || shownRun() !== null;
    reportPart.hidden = !hasReport;
    reportPart.open = isOpen('report');
    reportHandle.root.hidden = !hasReport || !reportPart.open;
    scrollPart.dataset.report = hasReport ? (reportPart.open ? 'open' : 'folded') : 'none';
  }

  function respeak() {
    if (!library.current()) return;
    library.renameBlank();
    if (isSample()) writeSample(sample.comparisonId);
    for (const { parts } of debugs.values()) parts.forEach(rewrite);
    render();
    editor.render();
  }

  function leave() {
    editor.close();
    draft.dropRecording();
    asker.stop();
    asker.endLanes({ immediate: true });
    audio?.close().catch(() => {});
    audio = null;
  }

  showShares();
  onRewrite(container, 'screen', respeak);
  return {
    open: async (comparisonId) => {
      await library.open(comparisonId);
      container.replaceChildren(barPart, keptNote, runNote, scrollPart, composerPart);
    },
    leave,
    show: render,
    renderKeys: () => editor.render(),
    continueAfterKey: () => afterKey(),
    changeConnection: () => {
      asker.retireLanes();
      view.problem = '';
      render();
    },
    isBusy: asker.isBusy,
    isEditing: editor.isOpen,
    comparisonId: () => library.current()?.id ?? null,
  };
}
