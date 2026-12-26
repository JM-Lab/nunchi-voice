import { isQuietEntry, shortenLongStrings } from './raw-log.js';

const MAX_RECORD_EVENTS = 300;
const MAX_LOGGED_STRING = 4000;
const MAX_TOOL_TEXT = 2000;

function toolText(value) {
  const text = typeof value === 'string' ? value : JSON.stringify(value ?? '');
  return text.slice(0, MAX_TOOL_TEXT);
}

export function createSessionRecorder({ startedAt, connectionMode, platformId, adapterId, settings, tools = [] }) {
  const turns = new Map();
  const notes = [];
  const events = [];
  let droppedEvents = 0;

  function turnFor(turnId, role) {
    if (!turns.has(turnId)) turns.set(turnId, { role, text: '' });
    return turns.get(turnId);
  }

  function finalize(turn, event) {
    if (typeof event.text === 'string') turn.text = event.text;
    if (event.typed) turn.typed = true;
  }

  function recordToolCall({ callId, name, args }) {
    turns.set(`tool:${callId}`, { role: 'tool', text: '', name, args: toolText(args) });
  }

  function recordToolResult({ callId, output, isError, state, durationMs }) {
    Object.assign(turns.get(`tool:${callId}`) ?? {}, { output: toolText(output), isError, state, durationMs: Math.round(durationMs) });
  }

  function recordEvent(event, summary) {
    if (event.type === 'user.partial') turnFor(event.turnId, 'user').text += event.delta;
    if (event.type === 'bot.partial') turnFor(event.turnId, 'bot').text += event.delta;
    if (event.type === 'user.final') finalize(turnFor(event.turnId, 'user'), event);
    if (event.type === 'bot.final') finalize(turnFor(event.turnId, 'bot'), event);
    if (event.type === 'audio.out.start') {
      const turn = turnFor(event.turnId, 'bot');
      const latencyMs = summary.latencyByTurn[event.turnId];
      if (typeof latencyMs === 'number') turn.latencyMs = Math.round(latencyMs);
    }
    if (event.type === 'interrupted') turnFor(event.turnId, 'bot').interrupted = true;
    if (event.type === 'tool.call') recordToolCall(event);
    if (event.type === 'tool.result') recordToolResult(event);
    if (event.type === 'error') notes.push(event.message);
  }

  function recordRaw(entry) {
    if (isQuietEntry(entry)) return;
    const message = shortenLongStrings(entry.message, { over: MAX_LOGGED_STRING, keep: MAX_LOGGED_STRING });
    events.push({ direction: entry.direction, at: Math.round(entry.at), message });
    if (events.length <= MAX_RECORD_EVENTS) return;
    events.shift();
    droppedEvents += 1;
  }

  function isEmpty() {
    return turns.size === 0 && notes.length === 0;
  }

  function finish({ summary, cost }) {
    return {
      id: startedAt,
      startedAt,
      durationMs: Math.round(summary.sessionSeconds * 1000),
      connectionMode,
      platformId,
      adapterId,
      model: settings.model,
      settings: { ...settings },
      tools: tools.map((tool) => tool.name),
      turns: [...turns.values()].filter((turn) => turn.text !== '' || turn.role === 'tool'),
      notes: [...notes],
      summary: { ...summary },
      cost,
      events: [...events],
      droppedEvents,
    };
  }

  return { recordEvent, recordRaw, isEmpty, finish };
}
