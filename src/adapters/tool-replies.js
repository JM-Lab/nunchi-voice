import { isPlainObject } from '../lib/plain-object.js';

export function createToolReplies() {
  return { openResponses: new Set(), batches: new Map(), heldBySpeech: false, owedToText: false };
}

function batchFor(replies, responseId) {
  if (!replies.batches.has(responseId)) replies.batches.set(responseId, { ended: false, unanswered: new Set() });
  return replies.batches.get(responseId);
}

function isAnswered(batch) {
  return batch.ended && batch.unanswered.size === 0;
}

function dropAnswered(replies) {
  const answered = [...replies.batches].filter(([, batch]) => isAnswered(batch));
  for (const [responseId] of answered) replies.batches.delete(responseId);
  return answered.length > 0;
}

function settleDebts(replies) {
  const isOwed = dropAnswered(replies) || replies.owedToText;
  replies.owedToText = false;
  return isOwed;
}

export function noteResponseStart(replies, responseId) {
  settleDebts(replies);
  replies.openResponses.add(responseId);
}

export function noteResponseEnd(replies, responseId) {
  replies.openResponses.delete(responseId);
  const batch = replies.batches.get(responseId);
  if (batch) batch.ended = true;
}

export function noteToolCall(replies, responseId, callId) {
  batchFor(replies, responseId).unanswered.add(callId);
}

export function noteToolAnswer(replies, callId) {
  for (const batch of replies.batches.values()) batch.unanswered.delete(callId);
}

export function holdForSpeech(replies, isHeld) {
  replies.heldBySpeech = isHeld;
}

export function isBusy(replies) {
  return replies.openResponses.size > 0 || replies.batches.size > 0;
}

export function takeContinuation(replies) {
  if (replies.heldBySpeech || replies.openResponses.size > 0) return [];
  return settleDebts(replies) ? [{ type: 'response.create' }] : [];
}

export function askForTextResponse(replies) {
  if (replies.openResponses.size === 0) return [{ type: 'response.create' }];
  replies.owedToText = true;
  return [];
}

function parsedArguments(argsText) {
  try {
    const args = JSON.parse(argsText);
    return isPlainObject(args) ? args : null;
  } catch {
    return null;
  }
}

export function functionCallEvent({ call_id: callId, name, arguments: argsText }, origin) {
  const args = parsedArguments(argsText || '{}');
  return { type: 'tool.call', callId, name, origin, args: args ?? {}, ...(args ? {} : { argsText: String(argsText) }) };
}

export function functionCallOutput({ callId, output, isError }) {
  const answer = isError ? { error: output } : (output ?? '');
  return { type: 'function_call_output', call_id: callId, output: typeof answer === 'string' ? answer : JSON.stringify(answer) };
}

export function functionTools(tools) {
  return tools.map(({ name, description, inputSchema }) => ({ type: 'function', name, description, parameters: inputSchema }));
}
