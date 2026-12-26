import { shortHash } from './values.js';

export const DEFAULT_NAME_RULE = { maxLength: 64, forbidden: /[^A-Za-z0-9_-]/g };

const MAX_ALIAS_LENGTH = 32;
const DEFAULT_ALIAS = 'mcp';

export function cleanAlias(text) {
  const cleaned = String(text ?? '')
    .replace(/[^A-Za-z0-9]+/g, '_')
    .slice(0, MAX_ALIAS_LENGTH)
    .replace(/^_+|_+$/g, '');
  if (!cleaned) return '';
  return /^\d/.test(cleaned) ? `${DEFAULT_ALIAS}_${cleaned}`.slice(0, MAX_ALIAS_LENGTH) : cleaned;
}

export function aliasFromAddress(address) {
  return cleanAlias(new URL(address).host) || DEFAULT_ALIAS;
}

export function freeAlias(wanted, takenAliases) {
  if (!takenAliases.has(wanted)) return wanted;
  let number = 2;
  while (takenAliases.has(`${wanted}_${number}`)) number += 1;
  return `${wanted}_${number}`;
}

function withHash(name, seed, maxLength) {
  const ending = `_${shortHash(seed)}`;
  return `${name.slice(0, maxLength - ending.length)}${ending}`;
}

export function describeRenamed({ sentName, tool }) {
  return sentName.endsWith(tool.name) ? tool.description : [tool.name, tool.description].filter(Boolean).join(': ');
}

function allowedToolName(toolName, forbidden) {
  const replaced = toolName.replace(forbidden, '_');
  if (replaced === toolName) return toolName;
  return replaced.replace(/_{2,}/g, '_').replace(/^_|_$/g, '') || `tool_${shortHash(toolName)}`;
}

export function assignSentNames(entries, nameRule = DEFAULT_NAME_RULE) {
  const named = entries.map((entry) => {
    const prefix = entry.alias ? `${entry.alias}__` : '';
    const fullName = `${prefix}${entry.toolName}`;
    const allowedName = `${prefix}${allowedToolName(entry.toolName, nameRule.forbidden)}`;
    const sentName = allowedName.length > nameRule.maxLength ? withHash(allowedName, fullName, nameRule.maxLength) : allowedName;
    return { fullName, sentName, seed: `${entry.sourceId}\n${entry.toolName}` };
  });
  const taken = new Set();
  const sentNames = new Array(named.length);
  const keepsItsName = (candidate) => candidate.sentName === candidate.fullName;
  for (const isExactPass of [true, false]) {
    for (const [index, candidate] of named.entries()) {
      if (keepsItsName(candidate) !== isExactPass) continue;
      let sentName = candidate.sentName;
      for (let i = 0; taken.has(sentName); i += 1) sentName = withHash(candidate.sentName, `${candidate.seed}\n${i}`, nameRule.maxLength);
      taken.add(sentName);
      sentNames[index] = sentName;
    }
  }
  return sentNames;
}
