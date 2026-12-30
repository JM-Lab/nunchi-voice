const DEFAULT_TIMEOUT_MS = 60_000;
const LATE_WORDS_MS = 1500;
const MODEL_SPEECH = ['audio.out.start', 'bot.partial'];
const USER_SPEECH = ['vad.start', 'user.partial', 'user.final'];

function inKeyOrder(value) {
  if (Array.isArray(value)) return value.map(inKeyOrder);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.keys(value)
      .sort()
      .map((key) => [key, inKeyOrder(value[key])]),
  );
}

function requestOf({ sourceId, toolName, args, tool }) {
  return JSON.stringify([sourceId, toolName, inKeyOrder(args), tool]);
}

export function createSpokenApproval({ clock, timeoutMs = DEFAULT_TIMEOUT_MS, onClose = () => {} }) {
  const questions = new Map();
  const heardTurnIds = new Set();

  function wordsOf(question) {
    return [...question.replies.values()].join(' ').trim();
  }

  function close(question) {
    if (!questions.delete(question.request)) return;
    clock.clearTimeout(question.timerId);
    clock.clearTimeout(question.wordsTimerId);
    onClose(question.callId);
  }

  function closeLater(question) {
    clock.clearTimeout(question.timerId);
    question.timerId = clock.setTimeout(() => close(question), timeoutMs);
  }

  function ask(call, { isButtonOnly = false } = {}) {
    const question = {
      request: requestOf(call),
      callId: call.callId,
      isButtonOnly,
      modelSpoke: false,
      replies: new Map(),
      wasVoiceHeard: false,
      isWordless: false,
      decision: null,
      onAnswered: null,
      timerId: null,
      wordsTimerId: null,
    };
    closeLater(question);
    questions.set(question.request, question);
  }

  function noteReply(question, { type, turnId, delta, text, inferred }) {
    if (!question.replies.size) closeLater(question);
    if (type === 'vad.start' && !inferred) question.wasVoiceHeard = true;
    const wordsSoFar = question.replies.get(turnId) ?? '';
    if (type === 'user.partial') question.replies.set(turnId, wordsSoFar + delta);
    else question.replies.set(turnId, typeof text === 'string' ? text : wordsSoFar);
    if (wordsOf(question)) question.onAnswered?.();
  }

  function hear(event) {
    if (MODEL_SPEECH.includes(event.type)) for (const question of questions.values()) question.modelSpoke = true;
    if (!USER_SPEECH.includes(event.type)) return;
    const isNewTurn = !heardTurnIds.has(event.turnId);
    heardTurnIds.add(event.turnId);
    for (const question of [...questions.values()]) {
      if (question.isButtonOnly) continue;
      if (question.replies.has(event.turnId) || (isNewTurn && question.modelSpoke)) noteReply(question, event);
    }
  }

  function answerTo(call) {
    const question = questions.get(requestOf(call));
    if (!question) return null;
    const words = wordsOf(question);
    if (!question.decision && !words && !question.isWordless) return null;
    close(question);
    return question.decision ? { decision: question.decision } : { decision: 'once', words };
  }

  function whenAnswered(call, onAnswer) {
    const question = questions.get(requestOf(call));
    if (!question?.replies.size) return false;
    question.onAnswered = () => onAnswer(answerTo(call));
    if (question.wasVoiceHeard)
      question.wordsTimerId = clock.setTimeout(() => {
        question.isWordless = true;
        question.onAnswered();
      }, LATE_WORDS_MS);
    return true;
  }

  function findByCall(callId) {
    return [...questions.values()].find((question) => question.callId === callId) ?? null;
  }

  function decide(callId, decision) {
    const question = findByCall(callId);
    if (!question) return false;
    const { onAnswered } = question;
    question.decision = decision;
    closeLater(question);
    if (onAnswered) onAnswered();
    else if (decision === 'deny') close(question);
    return !onAnswered;
  }

  function drop(call) {
    const question = questions.get(requestOf(call));
    if (question) close(question);
  }

  function clear() {
    for (const question of [...questions.values()]) close(question);
    heardTurnIds.clear();
  }

  return {
    ask,
    hear,
    answerTo,
    whenAnswered,
    decide,
    drop,
    clear,
    isAsked: (call) => questions.has(requestOf(call)),
    isOpen: (callId) => findByCall(callId)?.decision === null,
  };
}
