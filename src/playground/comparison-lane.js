import { createClipLine } from '../audio/clip-line.js';
import { createLevelReader } from '../audio/level-reader.js';
import { createSessionAudio } from '../audio/session-audio.js';
import { createAnswerTracker } from '../lib/answer-tracker.js';
import { systemClock } from '../lib/clock.js';
import { NOT_ANSWERED, NO_COST, addCost } from '../lib/comparison.js';

const LEVEL_POLL_MS = 20;
const CONNECT_LIMIT_MS = 30_000;
const LEFTOVER_LIMIT_MS = 15_000;
const ANSWER_EVENTS = ['bot.partial', 'bot.final'];

export function createComparisonLane({ engine, connectionMode, audioContext, createRunner, debug, onChange, onCost, clock = systemClock }) {
  const levels = createLevelReader();
  const sessionAudio = createSessionAudio({ modelWaveform: levels, audioContext });
  const runner = createRunner({
    sessionAudio,
    openMicrophone: async () => {
      line = createClipLine(audioContext);
      return line.stream;
    },
    onEvent: receive,
    onRaw: (entry) => isRetired || debug.append(entry),
    onCost: () => onCost(totalCost()),
    onEnd: noteEnd,
  });
  let line = null;
  let phase = 'idle';
  let lastError = '';
  let spentCost = NO_COST;
  let tracker = null;
  let isLeftover = false;
  let pollTimer = null;
  let polledAt = 0;
  let sentAs = 'typed';
  let settleConnection = null;
  let settleAnswer = null;
  let settleLeftover = null;
  let settleGoodbye = null;
  let isSkipped = false;
  let isRetired = false;

  function connectionCost() {
    return { dollars: runner.cost(), isPartial: runner.costParts().some(({ missing }) => missing.length > 0) };
  }

  function totalCost() {
    return runner.isActive() ? addCost(spentCost, connectionCost()) : spentCost;
  }

  function setPhase(next) {
    phase = next;
    onChange();
  }

  function stopTracking() {
    clock.clearInterval(pollTimer);
    pollTimer = null;
    tracker = null;
    isLeftover = false;
    settleLeftover?.();
  }

  const isSayingGoodbye = () => runner.isActive() && runner.state() === 'closing';

  function hangUp() {
    stopTracking();
    if (!isSayingGoodbye()) runner.stop();
    setPhase('idle');
  }

  function finishAnswer(status, error = '') {
    const settle = settleAnswer;
    settleAnswer = null;
    settle?.({ ...NOT_ANSWERED, status, ...tracker?.answer(), sentAs, error });
  }

  function poll() {
    const at = clock.now();
    tracker.hearLevel({ isAudible: levels.isAudible(), at, gapMs: at - polledAt });
    polledAt = at;
    const outcome = tracker.outcome(at);
    if (!outcome) return;
    if (!isLeftover) finishAnswer(outcome === 'silent' && lastError ? 'failed' : outcome, outcome === 'silent' ? lastError : '');
    if (outcome === 'silent') {
      hangUp();
      return;
    }
    stopTracking();
    sessionAudio.setMuted(true);
    setPhase(runner.isActive() ? 'ready' : 'idle');
  }

  function track() {
    polledAt = clock.now();
    tracker = createAnswerTracker({ startedAt: polledAt });
    pollTimer = clock.setInterval(poll, LEVEL_POLL_MS);
  }

  function trackLeftover() {
    track();
    tracker.endQuestion(polledAt);
    isLeftover = true;
  }

  function receive(event, summary) {
    if (!isRetired) debug.showSummary(summary);
    if (event.type === 'error') lastError = event.message;
    if (event.type === 'state' && event.state === 'ready') settleConnection?.('');
    if (!tracker && ANSWER_EVENTS.includes(event.type) && !isSayingGoodbye()) trackLeftover();
    tracker?.hearEvent(event, clock.now());
    if (tracker && !isLeftover) onChange();
  }

  function noteEnd() {
    spentCost = addCost(spentCost, connectionCost());
    line?.close();
    line = null;
    settleConnection?.(lastError || 'error.connectionLost');
    if (settleAnswer) finishAnswer('failed', lastError || 'error.connectionLost');
    stopTracking();
    settleGoodbye?.();
    setPhase('idle');
  }

  function goodbyeSaid() {
    if (!isSayingGoodbye()) return Promise.resolve();
    setPhase('connecting');
    return new Promise((resolve) => {
      settleGoodbye = () => {
        settleGoodbye = null;
        resolve();
      };
    });
  }

  function connect() {
    if (runner.isActive() && runner.state() === 'ready') return Promise.resolve('');
    return new Promise((resolve) => {
      const limit = clock.setTimeout(() => {
        lastError = 'compare.connectTimeout';
        runner.stop({ immediate: true });
      }, CONNECT_LIMIT_MS);
      settleConnection = (problem) => {
        settleConnection = null;
        clock.clearTimeout(limit);
        resolve(problem);
      };
      lastError = '';
      setPhase('connecting');
      if (runner.isActive()) return;
      debug.reset();
      runner.start({ connectionMode, ...engine });
    });
  }

  function leftoverSettled() {
    if (!isLeftover) return Promise.resolve();
    return new Promise((resolve) => {
      const limit = clock.setTimeout(() => runner.stop({ immediate: true }), LEFTOVER_LIMIT_MS);
      settleLeftover = () => {
        settleLeftover = null;
        clock.clearTimeout(limit);
        resolve();
      };
    });
  }

  async function askByVoice(clip) {
    const asking = tracker;
    const playedToEnd = await line.play(clip);
    if (playedToEnd && tracker === asking) asking.endQuestion(clock.now());
  }

  function askInWriting(text) {
    tracker.endQuestion(clock.now());
    if (!runner.sendText(text)) finishAnswer('failed', 'conversation.textUnsupported');
  }

  async function exchange({ text, clip }, isWanted) {
    await leftoverSettled();
    const isFresh = !runner.isActive() || isSayingGoodbye();
    await goodbyeSaid();
    const problem = isWanted() ? await connect() : '';
    if (!isWanted()) return { ...NOT_ANSWERED, isFresh };
    if (problem) return { ...NOT_ANSWERED, status: 'failed', error: problem, isFresh };
    lastError = '';
    sessionAudio.setMuted(false);
    const answered = new Promise((resolve) => {
      settleAnswer = resolve;
    });
    track();
    sentAs = clip && line ? 'voice' : 'typed';
    setPhase('answering');
    if (sentAs === 'voice') askByVoice(clip);
    else askInWriting(text);
    return { ...(await answered), isFresh };
  }

  function ask(question) {
    isSkipped = false;
    return exchange(question, () => !isSkipped);
  }

  function skip() {
    isSkipped = true;
    settleGoodbye?.();
    const canFinishUnheard = Boolean(settleAnswer) && tracker?.hasBegun();
    if (settleAnswer) finishAnswer('skipped');
    if (!canFinishUnheard) {
      hangUp();
      return;
    }
    isLeftover = true;
    sessionAudio.setMuted(true);
    setPhase('ready');
  }

  return {
    ask,
    skip,
    end: ({ immediate = false } = {}) => (immediate ? runner.stop({ immediate }) : hangUp()),
    retire: () => {
      isRetired = true;
      hangUp();
    },
    isOpen: runner.isActive,
    phase: () => phase,
    answerSoFar: () => (tracker && !isLeftover ? tracker.answer().text : ''),
  };
}
