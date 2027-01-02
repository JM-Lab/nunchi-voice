import { NO_COST, averageDelays, resultOf } from './comparison.js';

const NOT_SAID = /[\s\p{P}\p{S}]/gu;
const WAS_SENT = ['done', 'silent'];

function wordsOnly(text) {
  return text.replace(NOT_SAID, '').toLowerCase();
}

function isHeardDifferently(turn, result) {
  return result.sentAs === 'voice' && result.heard !== '' && wordsOnly(result.heard) !== wordsOnly(turn.text);
}

function exchangeOf(turn, result, isFirst) {
  return {
    turn,
    status: result.status,
    answer: result.text,
    heard: isHeardDifferently(turn, result) ? result.heard : '',
    isSentAsText: turn.kind === 'voice' && result.sentAs === 'typed' && WAS_SENT.includes(result.status),
    isFresh: result.isFresh && !isFirst && result.status === 'done',
    delayMs: result.delayMs,
    sentAs: result.sentAs,
    error: result.error,
  };
}

function liveExchange(turn, answerSoFar) {
  return { turn, status: 'answering', answer: answerSoFar, heard: '', isSentAsText: false, isFresh: false, delayMs: null, sentAs: turn.kind, error: '' };
}

export function laneOf(run, profile, { answeringTurnId = null, answerSoFar = '' } = {}) {
  const turns = run?.turns ?? [];
  const exchanges = turns.flatMap((turn, index) => {
    if (turn.id === answeringTurnId) return [liveExchange(turn, answerSoFar)];
    const result = resultOf(run, turn.id, profile.id);
    return result ? [exchangeOf(turn, result, index === 0)] : [];
  });
  const firstTurn = exchanges.length ? turns.indexOf(exchanges[0].turn) + 1 : null;
  return {
    profile,
    exchanges,
    joinedTurn: firstTurn > 1 ? firstTurn : null,
    averages: averageDelays(run, profile.id),
    cost: run?.costs[profile.id] ?? NO_COST,
  };
}

export function summaryOf(run, profiles) {
  const turns = run?.turns ?? [];
  const rows = profiles.map((profile) => ({
    profile,
    cells: turns.map((turn) => resultOf(run, turn.id, profile.id)),
    averages: averageDelays(run, profile.id),
    cost: run?.costs[profile.id] ?? NO_COST,
  }));
  return { turns, rows };
}
