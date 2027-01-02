import { clipIdsOf, copyComparison, newComparison } from '../lib/comparison.js';
import { mergeComparisons } from '../lib/comparison-merge.js';

export function createComparisonLibrary({ store, translate, newId, now, onChange }) {
  let comparisons = [];
  let current = null;
  let isKept = true;

  const find = (id) => comparisons.find((comparison) => comparison.id === id) ?? null;

  function defaultName() {
    const takenNames = comparisons.map(({ name }) => name);
    const nameWith = (number) => translate('compare.defaultName', { number });
    let number = comparisons.length + 1;
    while (takenNames.includes(nameWith(number))) number += 1;
    return nameWith(number);
  }

  function blank(id = newId()) {
    return newComparison({ id, name: defaultName(), at: now() });
  }

  async function noteWhetherKept() {
    isKept = await store.isKept();
    onChange();
  }

  async function open(comparisonId) {
    comparisons = await store.list();
    current = comparisonId ? (find(comparisonId) ?? blank(comparisonId)) : (comparisons[0] ?? blank());
    await noteWhetherKept();
  }

  function replace(comparison) {
    comparisons = comparisons.map((kept) => (kept.id === comparison.id ? comparison : kept));
    if (current.id === comparison.id) current = comparison;
  }

  function latest(id, changedElsewhere) {
    const ours = find(id);
    if (!ours || !changedElsewhere) return ours;
    const merged = mergeComparisons({ ...changedElsewhere, ours });
    replace(merged);
    return merged;
  }

  function change(next) {
    const previous = find(next.id);
    const lostClips = clipIdsOf(previous ?? next).filter((clipId) => !clipIdsOf(next).includes(clipId));
    const changed = { ...next, updatedAt: now() };
    if (!previous) comparisons = [changed, ...comparisons];
    replace(changed);
    store.save(next.id, (changedElsewhere) => latest(next.id, changedElsewhere)).then(noteWhetherKept);
    store.removeClips(lostClips);
  }

  function choose(comparisonId) {
    current = find(comparisonId) ?? current;
  }

  async function copyCurrent() {
    const { copy, clipIds } = copyComparison(current, { id: newId(), name: translate('compare.copyName', { name: current.name }), at: now(), newId });
    await store.copyClips(clipIds);
    current = copy;
    change(copy);
  }

  function removeCurrent() {
    store.remove(current).then(noteWhetherKept);
    comparisons = comparisons.filter(({ id }) => id !== current.id);
    current = comparisons[0] ?? blank();
  }

  return {
    open,
    choose,
    change,
    copyCurrent,
    removeCurrent,
    startNew: () => {
      current = blank();
    },
    renameBlank: () => {
      if (!find(current.id)) current = { ...current, name: defaultName() };
    },
    current: () => current,
    find,
    list: () => (find(current.id) ? comparisons : [current, ...comparisons]),
    isKept: () => isKept,
  };
}
