import { readLocalTools } from './tools.js';
import { isPlainObject } from './values.js';

const READY = { phase: 'ready', detail: '', needsSignIn: false, asking: 0 };

function toCallToolResult(value) {
  if (isPlainObject(value) && Array.isArray(value.content)) return value;
  if (value === undefined || value === null) return { content: [] };
  if (typeof value === 'string') return { content: [{ type: 'text', text: value }] };
  return { content: [], structuredContent: value };
}

export function createLocalUpstream({ label, tools: candidates }) {
  const tools = readLocalTools(candidates);

  async function call(toolName, args, { signal }) {
    const tool = tools.find((candidate) => candidate.name === toolName);
    return toCallToolResult(await tool.run(args, { signal }));
  }

  return { kind: 'local', label: () => label, state: () => READY, tools: () => tools, call };
}
