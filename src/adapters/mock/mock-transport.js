import { systemClock } from '../../lib/clock.js';

const TALK_GOES_ON_AFTER_MS = 2200;

const lastDelayMs = (entries) => Math.max(0, ...entries.map((entry) => entry.delayMs));

export function createMockTransport({ script, clock = systemClock }) {
  const pending = new Map();
  const begunTurns = new Set();
  const begunAnswers = new Set();
  let handlers = null;
  let openedAt = 0;

  const hasBegun = (entry) => begunTurns.has(entry.turn);

  function play(entry) {
    if (entry.turn) begunTurns.add(entry.turn);
    if (entry.isAnswer) begunAnswers.add(entry.turn);
    if (entry.mediaTrackAudio) handlers?.onAudio(entry.mediaTrackAudio);
    handlers?.onMessage(entry.messageNow?.(clock.now() - openedAt) ?? entry.message);
  }

  function schedule(entries) {
    for (const entry of entries) {
      const timerId = clock.setTimeout(() => {
        pending.delete(timerId);
        play(entry);
      }, entry.delayMs);
      pending.set(timerId, { entry, dueAt: clock.now() + entry.delayMs });
    }
  }

  function pendingEntries(isWanted) {
    return [...pending.values()].filter(({ entry }) => isWanted(entry)).map(({ entry, dueAt }) => ({ ...entry, delayMs: dueAt - clock.now() }));
  }

  function takePending(isWanted) {
    const taken = pendingEntries(isWanted);
    for (const [timerId, { entry }] of pending) {
      if (!isWanted(entry)) continue;
      clock.clearTimeout(timerId);
      pending.delete(timerId);
    }
    return taken;
  }

  function postponed(entries, delayMs) {
    return entries.map((entry) => ({ ...entry, delayMs: entry.delayMs + delayMs }));
  }

  function cutOpenAnswer() {
    const unspoken = takePending((entry) => entry.isAnswer && hasBegun(entry));
    const cutTurns = new Set(unspoken.map((entry) => entry.turn).filter((turn) => begunAnswers.has(turn)));
    return [...cutTurns].flatMap((turn) => turn.cutEntries);
  }

  function giveWayTo(reply) {
    const cutEntries = cutOpenAnswer();
    const laterTurns = takePending((entry) => entry.turn && !hasBegun(entry));
    const callerDoneMs = lastDelayMs(pendingEntries((entry) => entry.turn));
    const newTurns = postponed(
      reply.filter((entry) => entry.turn),
      callerDoneMs,
    );
    const nextTurnMs = lastDelayMs(newTurns) + TALK_GOES_ON_AFTER_MS;
    const firstLaterMs = Math.min(...laterTurns.map((entry) => entry.delayMs));
    return [...cutEntries, ...reply.filter((entry) => !entry.turn), ...newTurns, ...postponed(laterTurns, Math.max(0, nextTurnMs - firstLaterMs))];
  }

  function open(request, sessionHandlers) {
    handlers = sessionHandlers;
    openedAt = clock.now();
    handlers.onRaw('client', request);
    schedule(script.opening(request));
  }

  function send(message) {
    if (script.cancelsAnswer?.(message)) schedule(cutOpenAnswer());
    const reply = script.reply(message);
    schedule(reply.some((entry) => entry.isAnswer) ? giveWayTo(reply) : reply);
  }

  function close() {
    for (const timerId of pending.keys()) clock.clearTimeout(timerId);
    pending.clear();
    handlers = null;
  }

  return { open, send, close, capabilities: { serverTruncates: false } };
}
