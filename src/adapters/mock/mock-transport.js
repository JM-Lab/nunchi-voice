import { systemClock } from '../../lib/clock.js';

export function createMockTransport({ script, clock = systemClock }) {
  const timers = new Set();
  let handlers = null;

  function schedule(entries) {
    for (const entry of entries) {
      const timerId = clock.setTimeout(() => {
        timers.delete(timerId);
        if (entry.mediaTrackAudio) handlers?.onAudio(entry.mediaTrackAudio);
        handlers?.onMessage(entry.message);
      }, entry.delayMs);
      timers.add(timerId);
    }
  }

  function open(request, sessionHandlers) {
    handlers = sessionHandlers;
    handlers.onRaw('client', request);
    schedule(script.opening(request));
  }

  function send(message) {
    schedule(script.reply(message));
  }

  function close() {
    for (const timerId of timers) clock.clearTimeout(timerId);
    timers.clear();
    handlers = null;
  }

  return { open, send, close, capabilities: { serverTruncates: false } };
}
