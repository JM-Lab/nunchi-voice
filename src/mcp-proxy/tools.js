import { isPlainObject, jsonCopy } from './values.js';

const MAX_DESCRIPTION_LENGTH = 4096;
const HINT_NAMES = ['readOnlyHint', 'destructiveHint', 'idempotentHint', 'openWorldHint'];

function readAnnotations(candidate) {
  const given = isPlainObject(candidate) ? candidate : {};
  return Object.fromEntries(HINT_NAMES.filter((name) => typeof given[name] === 'boolean').map((name) => [name, given[name]]));
}

function readInputSchema(candidate) {
  const schema = isPlainObject(candidate) ? jsonCopy(candidate, null) : null;
  return schema?.type === 'object' ? schema : { type: 'object', properties: {} };
}

function isForTheModel(candidate) {
  const visibility = candidate._meta?.ui?.visibility;
  return !Array.isArray(visibility) || visibility.includes('model');
}

function readTool(candidate) {
  if (!isPlainObject(candidate) || typeof candidate.name !== 'string' || !candidate.name) return null;
  const title = [candidate.title, candidate.annotations?.title].find((text) => typeof text === 'string' && text);
  return {
    name: candidate.name,
    ...(title ? { title } : {}),
    description: typeof candidate.description === 'string' ? candidate.description.slice(0, MAX_DESCRIPTION_LENGTH) : '',
    inputSchema: readInputSchema(candidate.inputSchema),
    annotations: readAnnotations(candidate.annotations),
  };
}

function firstOfEachName(tools) {
  const seen = new Set();
  return tools.filter((tool) => tool && !seen.has(tool.name) && seen.add(tool.name));
}

export function readTools(candidates) {
  const list = Array.isArray(candidates) ? candidates : [];
  return firstOfEachName(list.map((candidate) => (isPlainObject(candidate) && isForTheModel(candidate) ? readTool(candidate) : null)));
}

export function readLocalTools(candidates) {
  const list = Array.isArray(candidates) ? candidates : [];
  return firstOfEachName(
    list.map((candidate) => {
      const tool = readTool(candidate);
      if (!tool) return null;
      return {
        ...tool,
        run: typeof candidate.run === 'function' ? candidate.run : null,
        approval: ['auto', 'ask'].includes(candidate.approval) ? candidate.approval : null,
      };
    }),
  );
}
