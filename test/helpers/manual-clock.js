export function createManualClock() {
  const timers = new Map();
  let currentMs = 0;
  let nextTimerId = 1;

  function addTimer(callback, delayMs, intervalMs) {
    const timerId = nextTimerId;
    nextTimerId += 1;
    timers.set(timerId, { callback, dueMs: currentMs + delayMs, intervalMs });
    return timerId;
  }

  function nextDueTimer(untilMs) {
    let found = null;
    for (const [timerId, timer] of timers) {
      if (timer.dueMs > untilMs) continue;
      if (!found || timer.dueMs < found.timer.dueMs || (timer.dueMs === found.timer.dueMs && timerId < found.timerId)) found = { timerId, timer };
    }
    return found;
  }

  function advance(milliseconds) {
    const untilMs = currentMs + milliseconds;
    for (let due = nextDueTimer(untilMs); due; due = nextDueTimer(untilMs)) {
      currentMs = due.timer.dueMs;
      if (due.timer.intervalMs) due.timer.dueMs += due.timer.intervalMs;
      else timers.delete(due.timerId);
      due.timer.callback();
    }
    currentMs = untilMs;
  }

  return {
    now: () => currentMs,
    setTimeout: (callback, delayMs) => addTimer(callback, delayMs, 0),
    clearTimeout: (timerId) => timers.delete(timerId),
    setInterval: (callback, delayMs) => addTimer(callback, delayMs, delayMs),
    clearInterval: (timerId) => timers.delete(timerId),
    advance,
    pendingCount: () => [...timers.values()].filter((timer) => !timer.intervalMs).length,
  };
}
