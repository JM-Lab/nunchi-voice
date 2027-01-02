const QUIET_AFTER_SOUND_MS = 1200;
const QUIET_WITHOUT_FINAL_MS = 8000;
const SOUNDLESS_ANSWER_MS = 3000;
const ANSWER_AFTER_WORK_MS = 5000;
const ANSWER_AFTER_PROBLEM_MS = 5000;
const NO_ANSWER_MS = 30_000;
const NO_ANSWER_WHILE_WORKING_MS = 90_000;
const RELIABLE_GAP_MS = 250;

function joined(texts) {
  return [...texts.values()]
    .map((text) => text.trim())
    .filter(Boolean)
    .join(' ');
}

export function createAnswerTracker({ startedAt }) {
  const answers = new Map();
  const heard = new Map();
  const openAnswers = new Set();
  const cutAnswers = new Set();
  let questionEndedAt = null;
  let isWorking = false;
  let workEndedAt = null;
  let hasProblem = false;
  let hasFinal = false;
  let hasSound = false;
  let delayMs = null;
  let lastSoundAt = null;
  let lastWordAt = null;
  let lastSignAt = startedAt;

  function hearAnswer(event, at) {
    if (event.type === 'bot.partial') {
      answers.set(event.turnId, (answers.get(event.turnId) ?? '') + event.delta);
      openAnswers.add(event.turnId);
    }
    if (event.type === 'bot.final') {
      answers.set(event.turnId, event.text ?? answers.get(event.turnId) ?? '');
      openAnswers.delete(event.turnId);
      hasFinal ||= !cutAnswers.has(event.turnId);
    }
    lastWordAt = at;
  }

  function endWork(at) {
    isWorking = false;
    workEndedAt = at;
  }

  function hearEvent(event, at) {
    if (event.type === 'bot.partial' || event.type === 'bot.final') hearAnswer(event, at);
    else if (event.type === 'user.partial') heard.set(event.turnId, (heard.get(event.turnId) ?? '') + event.delta);
    else if (event.type === 'user.final' && !event.typed) heard.set(event.turnId, event.text ?? heard.get(event.turnId) ?? '');
    else if (event.type === 'work.start') isWorking = true;
    else if (event.type === 'work.end') endWork(at);
    else if (event.type === 'interrupted') cutAnswers.add(event.turnId);
    else if (event.type === 'error') hasProblem = true;
    else return;
    lastSignAt = at;
  }

  function hearLevel({ isAudible, at, gapMs }) {
    if (!isAudible) return;
    if (!hasSound && questionEndedAt !== null && gapMs <= RELIABLE_GAP_MS) delayMs = at - questionEndedAt;
    hasSound = true;
    lastSoundAt = at;
    lastSignAt = at;
  }

  function endQuestion(at) {
    const isTalkedOver = lastSoundAt !== null && at - lastSoundAt < QUIET_AFTER_SOUND_MS;
    questionEndedAt = at;
    lastSignAt = at;
    hasFinal = false;
    hasSound = isTalkedOver;
  }

  function isAnswerOver(at) {
    const isFinal = hasFinal && openAnswers.size === 0;
    const spokeLastAt = Math.max(lastSoundAt ?? 0, lastWordAt ?? 0);
    if (workEndedAt > spokeLastAt && at - workEndedAt < ANSWER_AFTER_WORK_MS) return false;
    if (hasSound && isFinal) return at - lastSoundAt >= QUIET_AFTER_SOUND_MS;
    if (hasSound) return at - spokeLastAt >= QUIET_WITHOUT_FINAL_MS;
    return isFinal && at - lastWordAt >= SOUNDLESS_ANSWER_MS;
  }

  function hasBegun() {
    return hasSound || answers.size > 0;
  }

  function patienceMs() {
    if (hasProblem && !hasBegun()) return ANSWER_AFTER_PROBLEM_MS;
    return isWorking ? NO_ANSWER_WHILE_WORKING_MS : NO_ANSWER_MS;
  }

  function outcome(at) {
    if (questionEndedAt === null) return null;
    if (!isWorking && isAnswerOver(at)) return 'done';
    if (at - lastSignAt < patienceMs()) return null;
    return hasSound || joined(answers) ? 'done' : 'silent';
  }

  return {
    endQuestion,
    hearEvent,
    hearLevel,
    outcome,
    hasBegun,
    answer: () => ({ text: joined(answers), heard: joined(heard), delayMs }),
  };
}
