import { NO_COST, addCost, costSince } from './comparison.js';

const isSame = (first, second) => JSON.stringify(first) === JSON.stringify(second);
const chosen = (base, ours, theirs) => (isSame(ours, base) ? theirs : ours);

function mergeLists(base, ours, theirs, mergeItems = chosen) {
  const find = (items, id) => items.find((item) => item.id === id);
  const kept = ours
    .filter(({ id }) => find(theirs, id) || !find(base, id))
    .map((item) => (find(theirs, item.id) ? mergeItems(find(base, item.id), item, find(theirs, item.id)) : item));
  const added = theirs.filter(({ id }) => !find(ours, id) && !find(base, id));
  return [...kept, ...added];
}

function mergeResults(ours, theirs) {
  const turnIds = [...new Set([...Object.keys(theirs), ...Object.keys(ours)])];
  return Object.fromEntries(turnIds.map((turnId) => [turnId, { ...theirs[turnId], ...ours[turnId] }]));
}

function mergeCosts(base, ours, theirs) {
  const spentThere = (profileId) => costSince(base[profileId] ?? NO_COST, theirs[profileId]);
  const merged = Object.keys(theirs).map((profileId) => [profileId, addCost(ours[profileId] ?? NO_COST, spentThere(profileId))]);
  return { ...ours, ...Object.fromEntries(merged) };
}

function mergeRuns(base, ours, theirs) {
  if (!base || isSame(ours, base) || isSame(theirs, base)) return chosen(base, ours, theirs);
  return {
    ...ours,
    profiles: mergeLists(base.profiles, ours.profiles, theirs.profiles),
    turns: mergeLists(base.turns, ours.turns, theirs.turns),
    results: mergeResults(ours.results, theirs.results),
    costs: mergeCosts(base.costs, ours.costs, theirs.costs),
  };
}

export function mergeComparisons({ base, ours, theirs }) {
  return {
    ...ours,
    name: chosen(base.name, ours.name, theirs.name),
    profiles: mergeLists(base.profiles, ours.profiles, theirs.profiles),
    turns: mergeLists(base.turns, ours.turns, theirs.turns),
    runs: mergeLists(base.runs, ours.runs, theirs.runs, mergeRuns),
  };
}
