import { isQuestion } from './answer-meaning.js';

const DEFAULT_TIMEOUT_MS = 60_000;
const LATE_WORDS_MS = 1500;
const UNCLEAR_ANSWER_HOLD_MS = 8000;
const MODEL_SPEECH = ['audio.out.start', 'bot.partial'];
const MODEL_STOP = ['interrupted', 'audio.out.end'];
const MODEL_WORK = ['work.start', 'work.end'];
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

export function createSpokenApproval({ clock, meaningOf, timeoutMs = DEFAULT_TIMEOUT_MS, onClose = () => {} }) {
  const questions = new Map();
  const heardTurnIds = new Set();
  let isModelWorking = false;

  function wordsOf(question) {
    return [...question.replies.values()].join(' ').trim();
  }

  function answerIn(question) {
    const meanings = [...question.replies.values()].map(meaningOf);
    return meanings.filter((meaning) => meaning !== 'unclear').at(-1) ?? 'unclear';
  }

  function close(question, refusal = null) {
    if (!questions.delete(question.request)) return;
    clock.clearTimeout(question.timerId);
    clock.clearTimeout(question.wordsTimerId);
    clock.clearTimeout(question.holdTimerId);
    onClose(question.callId, refusal);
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
      askingTurnId: null,
      modelTurn: null,
      hasModelAnswered: false,
      replies: new Map(),
      areWordsSettled: false,
      decision: null,
      onAnswered: null,
      timerId: null,
      wordsTimerId: null,
      holdTimerId: null,
    };
    closeLater(question);
    questions.set(question.request, question);
  }

  function closeIfNotAllowed(question) {
    clock.clearTimeout(question.holdTimerId);
    if (!question.hasModelAnswered || question.onAnswered || question.decision) return;
    const answer = answerIn(question);
    if (answer === 'no') close(question, { decision: 'deny', words: wordsOf(question) });
    if (answer !== 'unclear' || question.isButtonOnly || isModelWorking || isQuestion(question.modelTurn.text)) return;
    question.holdTimerId = clock.setTimeout(() => close(question, { decision: 'none', words: wordsOf(question) }), UNCLEAR_ANSWER_HOLD_MS);
  }

  function noteModelSpeech(question, { turnId, delta = '' }) {
    question.askingTurnId ??= turnId;
    if (question.modelTurn?.turnId !== turnId) {
      question.modelTurn = { turnId, text: '', isCut: false };
      question.hasModelAnswered = false;
      clock.clearTimeout(question.holdTimerId);
    }
    question.modelTurn.text += delta;
  }

  function noteModelStop(question, { type, turnId }) {
    if (question.modelTurn?.turnId !== turnId) return;
    if (type === 'interrupted') question.modelTurn.isCut = true;
    if (question.modelTurn.isCut || turnId === question.askingTurnId || !question.replies.size) return;
    question.hasModelAnswered = true;
    closeIfNotAllowed(question);
  }

  function waitForLastWords(question) {
    clock.clearTimeout(question.wordsTimerId);
    question.wordsTimerId = clock.setTimeout(() => {
      question.areWordsSettled = true;
      question.onAnswered?.();
    }, LATE_WORDS_MS);
  }

  function noteReply(question, { type, turnId, delta, text }) {
    if (!question.replies.size) closeLater(question);
    if (type === 'vad.start') question.hasModelAnswered = false;
    const wordsSoFar = question.replies.get(turnId) ?? '';
    if (type === 'user.partial') question.replies.set(turnId, wordsSoFar + delta);
    else question.replies.set(turnId, typeof text === 'string' ? text : wordsSoFar);
    question.areWordsSettled = type === 'user.final';
    closeIfNotAllowed(question);
    if (!question.onAnswered) return;
    waitForLastWords(question);
    question.onAnswered();
  }

  function noteUserSpeech(event) {
    const isNewTurn = !heardTurnIds.has(event.turnId);
    heardTurnIds.add(event.turnId);
    for (const question of [...questions.values()]) {
      if (question.replies.has(event.turnId) || (isNewTurn && question.askingTurnId !== null)) noteReply(question, event);
    }
  }

  function hear(event) {
    if (USER_SPEECH.includes(event.type)) noteUserSpeech(event);
    if (MODEL_SPEECH.includes(event.type)) for (const question of questions.values()) noteModelSpeech(question, event);
    if (MODEL_STOP.includes(event.type)) for (const question of [...questions.values()]) noteModelStop(question, event);
    if (!MODEL_WORK.includes(event.type)) return;
    isModelWorking = event.type === 'work.start';
    for (const question of [...questions.values()]) closeIfNotAllowed(question);
  }

  function spokenAnswerTo(question) {
    if (question.isButtonOnly || !question.replies.size) return null;
    const words = wordsOf(question);
    const answer = answerIn(question);
    if (answer === 'yes') return { decision: 'once', words };
    if (!question.areWordsSettled) return null;
    return answer === 'no' ? { decision: 'deny', words } : { decision: 'laterClearly' };
  }

  function answerTo(call) {
    const question = questions.get(requestOf(call));
    if (!question) return null;
    const answer = question.decision ? { decision: question.decision } : spokenAnswerTo(question);
    if (!answer) return null;
    close(question);
    if (answer.decision === 'laterClearly') ask(call);
    return answer;
  }

  function whenAnswered(call, onAnswer) {
    const question = questions.get(requestOf(call));
    if (!question?.replies.size || question.isButtonOnly) return false;
    const askedCallId = question.callId;
    question.callId = call.callId;
    question.onAnswered = () => {
      const answer = answerTo(call);
      if (answer) onAnswer(answer);
    };
    waitForLastWords(question);
    onClose(askedCallId, null);
    return true;
  }

  function stopWaiting(call) {
    const question = questions.get(requestOf(call));
    if (!question) return;
    question.onAnswered = null;
    clock.clearTimeout(question.wordsTimerId);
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
    isModelWorking = false;
  }

  return {
    ask,
    hear,
    answerTo,
    whenAnswered,
    stopWaiting,
    decide,
    drop,
    clear,
    isAsked: (call) => questions.has(requestOf(call)),
    isOpen: (callId) => findByCall(callId)?.decision === null,
  };
}
