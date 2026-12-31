import { clipIdsOf, readComparison } from '../lib/comparison.js';

export const COMPARISONS = 'comparisons';
export const CLIPS = 'clips';

export function createComparisonStore({ database }) {
  const unsaved = { [COMPARISONS]: new Map(), [CLIPS]: new Map() };
  const lastSeen = new Map();
  let lastWork = null;

  function inOrder(work) {
    lastWork = Promise.resolve(lastWork).then(work);
    return lastWork;
  }

  async function put(tableName, rows) {
    const { isSaved } = await database.write((tables) => rows.forEach((row) => tables.put(tableName, row)));
    for (const row of rows) {
      if (isSaved) unsaved[tableName].delete(row.id);
      else unsaved[tableName].set(row.id, row);
    }
  }

  async function read(tableName, id) {
    return unsaved[tableName].get(id) ?? (await database.read(tableName, id));
  }

  async function removeClips(clipIds) {
    clipIds.forEach((clipId) => unsaved[CLIPS].delete(clipId));
    if (clipIds.length) await database.write((tables) => clipIds.forEach((clipId) => tables.remove(CLIPS, clipId)));
  }

  async function list() {
    const saved = (await database.readAll(COMPARISONS)).map(readComparison).filter((comparison) => comparison && !unsaved[COMPARISONS].has(comparison.id));
    const comparisons = [...saved, ...unsaved[COMPARISONS].values()].sort((first, second) => second.updatedAt - first.updatedAt);
    for (const comparison of comparisons) lastSeen.set(comparison.id, comparison);
    return comparisons;
  }

  async function save(id, latest) {
    const stored = readComparison(await read(COMPARISONS, id));
    const base = lastSeen.get(id);
    const isChangedElsewhere = Boolean(stored && base) && stored.updatedAt !== base.updatedAt;
    const comparison = latest(isChangedElsewhere ? { base, theirs: stored } : null);
    if (!comparison) return;
    lastSeen.set(id, comparison);
    await put(COMPARISONS, [comparison]);
  }

  async function remove(comparison) {
    const stored = readComparison(await read(COMPARISONS, comparison.id));
    const clipIds = [...new Set([...clipIdsOf(comparison), ...(stored ? clipIdsOf(stored) : [])])];
    lastSeen.delete(comparison.id);
    unsaved[COMPARISONS].delete(comparison.id);
    clipIds.forEach((clipId) => unsaved[CLIPS].delete(clipId));
    await database.write((tables) => {
      tables.remove(COMPARISONS, comparison.id);
      clipIds.forEach((clipId) => tables.remove(CLIPS, clipId));
    });
  }

  async function copyClips(copiedIds) {
    const copies = await Promise.all(
      [...copiedIds].map(async ([clipId, copyId]) => {
        const clip = await read(CLIPS, clipId);
        return clip && { ...clip, id: copyId };
      }),
    );
    await put(CLIPS, copies.filter(Boolean));
  }

  async function isKept() {
    const hasUnsaved = unsaved[COMPARISONS].size > 0 || unsaved[CLIPS].size > 0;
    return (await database.isPersistent()) && !hasUnsaved;
  }

  return {
    list: () => inOrder(list),
    save: (id, latest) => inOrder(() => save(id, latest)),
    remove: (comparison) => inOrder(() => remove(comparison)),
    saveClip: ({ id, bytes, mimeType }) => inOrder(() => put(CLIPS, [{ id, bytes, mimeType }])),
    readClip: (clipId) => inOrder(() => read(CLIPS, clipId)),
    removeClips: (clipIds) => inOrder(() => removeClips(clipIds)),
    copyClips: (copiedIds) => inOrder(() => copyClips(copiedIds)),
    isKept: () => inOrder(isKept),
    close: async () => {
      if (lastWork) await inOrder(database.close);
    },
  };
}
