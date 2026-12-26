export const TOOL_MODES = ['auto', 'ask', 'off'];
export const SOURCE_APPROVALS = ['hint', 'ask', 'auto'];

export function defaultModeOf({ tool, toolApproval, sourceApproval }) {
  if (toolApproval) return toolApproval;
  if (sourceApproval !== 'hint') return sourceApproval;
  return tool.annotations.readOnlyHint === true ? 'auto' : 'ask';
}

export function createAllowances() {
  const allowed = new Set();
  const keyOf = (entry) => JSON.stringify([entry.sourceId, entry.tool]);

  return {
    allow: (entry) => allowed.add(keyOf(entry)),
    allows: (entry) => allowed.has(keyOf(entry)),
    clear: () => allowed.clear(),
  };
}
