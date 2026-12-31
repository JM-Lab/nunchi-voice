import { isPlainObject } from './plain-object.js';

export const TURN_KINDS = ['typed', 'voice'];
export const RESULT_STATUSES = ['done', 'skipped', 'silent', 'failed'];
export const NOT_ANSWERED = { status: 'skipped', text: '', heard: '', delayMs: null, sentAs: 'typed', isFresh: false, error: '' };
export const NO_COST = { dollars: null, isPartial: false };

const isText = (value) => typeof value === 'string';
const isNamed = (candidate) => isPlainObject(candidate) && isText(candidate.id) && isText(candidate.name);
const isCost = (candidate) => isPlainObject(candidate) && numberOrNull(candidate.dollars) === candidate.dollars && typeof candidate.isPartial === 'boolean';
const numberOrNull = (value) => (Number.isFinite(value) ? value : null);

function distinctById(items) {
  return items.filter((item, index) => items.findIndex((other) => other.id === item.id) === index);
}

function average(values) {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
}

export function newComparison({ id, name, at }) {
  return { id, name, createdAt: at, updatedAt: at, profiles: [], turns: [], runs: [] };
}

export function compactSettings({ platformId, adapterId, model, common, engines }) {
  return { platformId, adapterId, model, common: { ...common }, engines: { [adapterId]: { ...engines[adapterId] } } };
}

function sortedText(value) {
  if (!isPlainObject(value)) return JSON.stringify(value) ?? 'null';
  const entries = Object.keys(value).sort();
  return `{${entries.map((key) => `${key}:${sortedText(value[key])}`).join(',')}}`;
}

export function hasSameSettings(first, second) {
  return sortedText(compactSettings(first)) === sortedText(compactSettings(second));
}

export function addProfile(comparison, profile) {
  return { ...comparison, profiles: [...comparison.profiles, profile] };
}

export function replaceProfile(comparison, profileId, profile) {
  return { ...comparison, profiles: comparison.profiles.map((kept) => (kept.id === profileId ? profile : kept)) };
}

export function removeProfile(comparison, profileId) {
  return { ...comparison, profiles: comparison.profiles.filter((profile) => profile.id !== profileId) };
}

export function addTurn(comparison, turn) {
  return { ...comparison, turns: [...comparison.turns, turn] };
}

export function removeTurn(comparison, turnId) {
  return { ...comparison, turns: comparison.turns.filter((turn) => turn.id !== turnId) };
}

export function startRun(comparison, { id, at, connectionMode }) {
  return { ...comparison, runs: [...comparison.runs, { id, startedAt: at, connectionMode, profiles: [], turns: [], results: {}, costs: {} }] };
}

function changeRun(comparison, runId, change) {
  return { ...comparison, runs: comparison.runs.map((run) => (run.id === runId ? change(run) : run)) };
}

export function joinRun(comparison, runId, { turn, profiles }) {
  return changeRun(comparison, runId, (run) => ({
    ...run,
    turns: distinctById([...run.turns, turn]),
    profiles: distinctById([...run.profiles, ...profiles]),
  }));
}

export function recordResult(comparison, runId, { turnId, profileId, result }) {
  return changeRun(comparison, runId, (run) => ({ ...run, results: { ...run.results, [turnId]: { ...run.results[turnId], [profileId]: result } } }));
}

export function addCost(total, added) {
  const known = [total.dollars, added.dollars].filter((dollars) => dollars !== null);
  return { dollars: known.length ? known.reduce((sum, dollars) => sum + dollars, 0) : null, isPartial: total.isPartial || added.isPartial };
}

export function costSince(earlier, now) {
  return { dollars: now.dollars === null ? null : now.dollars - (earlier.dollars ?? 0), isPartial: now.isPartial };
}

export function recordCost(comparison, runId, { profileId, cost }) {
  return changeRun(comparison, runId, (run) => ({ ...run, costs: { ...run.costs, [profileId]: cost } }));
}

export function resultOf(run, turnId, profileId) {
  return run?.results[turnId]?.[profileId] ?? null;
}

export function hasAnswered(run, profileId) {
  return run.turns.some((turn) => resultOf(run, turn.id, profileId)?.status === 'done');
}

export function averageDelays(run, profileId) {
  const measured = (run?.turns ?? []).map((turn) => resultOf(run, turn.id, profileId)).filter((result) => result?.status === 'done' && result.delayMs !== null);
  const delaysFrom = (kind) => measured.filter((result) => result.sentAs === kind).map((result) => result.delayMs);
  return { typed: average(delaysFrom('typed')), voice: average(delaysFrom('voice')) };
}

export function clipIdsOf(comparison) {
  return [...new Set([...comparison.turns, ...comparison.runs.flatMap((run) => run.turns)].map((turn) => turn.clipId).filter(Boolean))];
}

export function copyComparison(comparison, { id, name, at, newId }) {
  const clipIds = new Map(comparison.turns.filter((turn) => turn.clipId).map((turn) => [turn.clipId, newId()]));
  const copy = {
    ...newComparison({ id, name, at }),
    profiles: comparison.profiles.map((profile) => ({ ...profile, id: newId() })),
    turns: comparison.turns.map((turn) => ({ ...turn, id: newId(), clipId: clipIds.get(turn.clipId) ?? null })),
  };
  return { copy, clipIds };
}

function readProfiles(candidates) {
  if (!Array.isArray(candidates)) return [];
  return distinctById(candidates.filter((profile) => isNamed(profile) && isPlainObject(profile.settings)));
}

function readTurns(candidates) {
  if (!Array.isArray(candidates)) return [];
  const turns = candidates.filter((turn) => isPlainObject(turn) && isText(turn.id) && isText(turn.text) && TURN_KINDS.includes(turn.kind));
  return distinctById(turns).map(({ id, kind, text, clipId, clipMs }) => ({
    id,
    kind,
    text,
    clipId: isText(clipId) ? clipId : null,
    clipMs: numberOrNull(clipMs),
  }));
}

function readResult(candidate) {
  if (!isPlainObject(candidate) || !RESULT_STATUSES.includes(candidate.status)) return null;
  return {
    status: candidate.status,
    text: isText(candidate.text) ? candidate.text : '',
    heard: isText(candidate.heard) ? candidate.heard : '',
    delayMs: numberOrNull(candidate.delayMs),
    sentAs: TURN_KINDS.includes(candidate.sentAs) ? candidate.sentAs : 'typed',
    isFresh: candidate.isFresh === true,
    error: isText(candidate.error) ? candidate.error : '',
  };
}

function readResults(candidate) {
  const byTurn = isPlainObject(candidate) ? candidate : {};
  return Object.fromEntries(
    Object.entries(byTurn)
      .filter(([, byProfile]) => isPlainObject(byProfile))
      .map(([turnId, byProfile]) => [
        turnId,
        Object.fromEntries(
          Object.entries(byProfile)
            .map(([profileId, result]) => [profileId, readResult(result)])
            .filter(([, result]) => result),
        ),
      ]),
  );
}

function readRun(candidate) {
  if (!isPlainObject(candidate) || !isText(candidate.id) || Number.isNaN(Date.parse(candidate.startedAt))) return null;
  const costs = isPlainObject(candidate.costs) ? candidate.costs : {};
  return {
    id: candidate.id,
    startedAt: candidate.startedAt,
    connectionMode: candidate.connectionMode === 'mock' ? 'mock' : 'live',
    profiles: readProfiles(candidate.profiles),
    turns: readTurns(candidate.turns),
    results: readResults(candidate.results),
    costs: Object.fromEntries(Object.entries(costs).filter(([, cost]) => isCost(cost))),
  };
}

export function readComparison(candidate) {
  if (!isNamed(candidate)) return null;
  const createdAt = Number.isFinite(candidate.createdAt) ? candidate.createdAt : 0;
  return {
    id: candidate.id,
    name: candidate.name,
    createdAt,
    updatedAt: Number.isFinite(candidate.updatedAt) ? candidate.updatedAt : createdAt,
    profiles: readProfiles(candidate.profiles),
    turns: readTurns(candidate.turns),
    runs: Array.isArray(candidate.runs) ? distinctById(candidate.runs.map(readRun).filter(Boolean)) : [],
  };
}
