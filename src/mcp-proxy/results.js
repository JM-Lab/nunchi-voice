import { isPlainObject } from './values.js';

const EMPTY_RESULT = '(The tool returned no content.)';

function describePart(part) {
  if (!isPlainObject(part)) return '';
  if (part.type === 'text') return String(part.text ?? '');
  if (part.type === 'resource' && typeof part.resource?.text === 'string') return part.resource.text;
  if (part.type === 'resource') return `[resource ${part.resource?.mimeType ?? ''} ${part.resource?.uri ?? ''}]`.replace(/\s+/g, ' ');
  if (part.type === 'resource_link') return `[link ${part.name ?? ''} ${part.uri ?? ''}]`.replace(/\s+/g, ' ');
  return `[${part.type ?? 'content'}${part.mimeType ? ` ${part.mimeType}` : ''}]`;
}

export function cutText(text, limit) {
  if (text.length <= limit) return text;
  return `${text.slice(0, limit)}\n[Cut here: ${limit} of ${text.length} characters.]`;
}

export function toModelResult(callToolResult, resultLimit) {
  const result = isPlainObject(callToolResult) ? callToolResult : {};
  const isError = result.isError === true;
  const parts = Array.isArray(result.content) ? result.content : [];
  const text = parts.map(describePart).filter(Boolean).join('\n');
  const hasStructured = result.structuredContent !== undefined && !(isError && text);
  if (!hasStructured) return { output: cutText(text || EMPTY_RESULT, resultLimit), isError };
  const structuredText = JSON.stringify(result.structuredContent);
  const output = structuredText.length > resultLimit ? cutText(structuredText, resultLimit) : result.structuredContent;
  return { output, isError };
}
