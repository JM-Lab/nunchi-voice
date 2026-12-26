import { cutText, toModelResult } from './results.js';
import { isPlainObject, jsonCopy } from './values.js';

const MAX_KEPT_CALLS = 200;
const DECISIONS = ['once', 'session', 'deny'];
const MESSAGES = {
  declined: 'The user declined this tool call.',
  noAnswer: 'Nobody answered this tool call in time.',
  cancelled: 'This tool call was cancelled.',
  notConnected: 'The server of this tool is not connected.',
};

class CallStopped extends Error {
  constructor(reason) {
    super(reason);
    this.reason = reason;
  }
}

function runLimited({ run, signal, limitMs, clock, isHeld = () => false, maxHoldMs = 0 }) {
  return new Promise((resolve, reject) => {
    const controller = new AbortController();
    const startedAt = clock.now();
    let timerId = null;

    function finish(settle, value) {
      clock.clearTimeout(timerId);
      signal.removeEventListener('abort', onAbort);
      settle(value);
    }

    function stop(reason) {
      finish(reject, new CallStopped(reason));
      controller.abort();
    }

    function onAbort() {
      stop('cancelled');
    }

    function onLimit() {
      const mayWaitLonger = isHeld() && clock.now() - startedAt < limitMs + maxHoldMs;
      if (mayWaitLonger) timerId = clock.setTimeout(onLimit, limitMs);
      else stop('timedOut');
    }

    if (signal.aborted) {
      onAbort();
      return;
    }
    signal.addEventListener('abort', onAbort);
    timerId = clock.setTimeout(onLimit, limitMs);
    new Promise((start) => start(run(controller.signal))).then((value) => finish(resolve, value), (error) => finish(reject, error));
  });
}

export function createCalls({ clock, findEntry, describeEntry, allowances, approve, answer, limits, onChange }) {
  const calls = new Map();
  let nextNumber = 1;

  function copyOf(record) {
    return { ...record, args: jsonCopy(record.args, {}) };
  }

  function update(call, patch) {
    Object.assign(call.record, patch);
    onChange(copyOf(call.record));
  }

  function forgetOldest() {
    for (const [callId, call] of calls) {
      if (calls.size <= MAX_KEPT_CALLS) return;
      if (call.isSettled) calls.delete(callId);
    }
  }

  function end(call, { state, output, isError = true, reason = null, mayHaveRun = false }) {
    const { runStartedAt } = call;
    const durationMs = runStartedAt === null ? 0 : clock.now() - runStartedAt;
    call.isSettled = true;
    update(call, { state, output, isError, reason, mayHaveRun, durationMs, waitingFor: null });
    forgetOldest();
    return { output, isError, durationMs, state };
  }

  async function askPerson(call, waitingFor, ask) {
    const askedAt = clock.now();
    update(call, { state: 'waiting', waitingFor });
    try {
      return await runLimited({ run: ask, signal: call.controller.signal, limitMs: limits().waitTimeoutMs, clock });
    } finally {
      call.record.waitedMs += clock.now() - askedAt;
    }
  }

  async function isApproved(call, entry) {
    if (!approve) return false;
    const decision = await askPerson(call, 'approval', () => approve(copyOf(call.record), describeEntry(entry)));
    if (!DECISIONS.includes(decision) || decision === 'deny') return false;
    if (decision === 'session') allowances.allow(entry);
    return true;
  }

  async function answerByHand(call, entry) {
    if (!answer) return end(call, { state: 'failed', output: MESSAGES.noAnswer, reason: 'noAnswer' });
    const given = await askPerson(call, 'answer', () => answer(copyOf(call.record), describeEntry(entry)));
    const { output, isError = false } = isPlainObject(given) && 'output' in given ? given : { output: given ?? '' };
    return end(call, {
      state: isError ? 'failed' : 'done',
      output: typeof output === 'string' ? cutText(output, limits().resultLimit) : output,
      isError: isError === true,
      reason: isError ? 'toolError' : null,
    });
  }

  async function runTool(call, entry) {
    const { callTimeoutMs, waitTimeoutMs, resultLimit } = limits();
    call.runStartedAt = clock.now();
    update(call, { state: 'running', waitingFor: null });
    const result = await runLimited({
      run: (signal) => entry.upstream.call(entry.tool.name, call.record.args, { signal, onTrace: (trace) => update(call, { trace }) }),
      signal: call.controller.signal,
      limitMs: callTimeoutMs,
      clock,
      isHeld: () => entry.upstream.state().asking > 0,
      maxHoldMs: waitTimeoutMs,
    });
    const { output, isError } = toModelResult(result, resultLimit);
    return end(call, { state: isError ? 'failed' : 'done', output, isError, reason: isError ? 'toolError' : null });
  }

  function endStopped(call, reason) {
    const hadStarted = call.runStartedAt !== null;
    if (reason === 'cancelled') return end(call, { state: 'cancelled', output: MESSAGES.cancelled, reason, mayHaveRun: hadStarted });
    if (hadStarted) {
      const waitedSeconds = Math.round((clock.now() - call.runStartedAt) / 1000);
      return end(call, { state: 'failed', output: `The tool did not answer within ${waitedSeconds} seconds.`, reason: 'timedOut', mayHaveRun: true });
    }
    if (call.record.waitingFor === 'approval') return end(call, { state: 'declined', output: MESSAGES.declined, reason: 'noAnswer' });
    return end(call, { state: 'failed', output: MESSAGES.noAnswer, reason: 'noAnswer' });
  }

  function endFailed(call, error) {
    if (error instanceof CallStopped) return endStopped(call, error.reason);
    if (['NO_SERVER', 'NOT_CONNECTED'].includes(error?.code)) return end(call, { state: 'failed', output: MESSAGES.notConnected, reason: 'notConnected' });
    const words = String(error?.message || error || 'The tool call failed.');
    return end(call, { state: 'failed', output: cutText(words, limits().resultLimit), reason: 'failed' });
  }

  async function carryOut(call, entry) {
    if (!entry) return end(call, { state: 'failed', output: `There is no tool named "${call.record.name}".`, reason: 'unknownTool' });
    if (!entry.isAvailable) return end(call, { state: 'failed', output: MESSAGES.notConnected, reason: 'notConnected' });
    try {
      const needsApproval = entry.mode === 'ask' && !allowances.allows(entry);
      if (needsApproval && !(await isApproved(call, entry))) return end(call, { state: 'declined', output: MESSAGES.declined, reason: 'declined' });
      return entry.isManual ? await answerByHand(call, entry) : await runTool(call, entry);
    } catch (error) {
      return endFailed(call, error);
    }
  }

  function freeCallId() {
    while (calls.has(`call-${nextNumber}`)) nextNumber += 1;
    return `call-${nextNumber}`;
  }

  function call(name, args, { callId = freeCallId(), signal } = {}) {
    const known = calls.get(callId);
    if (known) return known.promise;
    const entry = findEntry(name);
    const newCall = {
      controller: new AbortController(),
      runStartedAt: null,
      isSettled: false,
      record: {
        callId,
        name,
        sourceId: entry?.sourceId ?? null,
        toolName: entry?.tool.name ?? null,
        args: isPlainObject(args) ? jsonCopy(args, {}) : {},
        state: 'waiting',
        waitingFor: null,
        receivedAt: clock.now(),
        waitedMs: 0,
        durationMs: 0,
      },
    };
    const stop = () => newCall.controller.abort();
    if (signal?.aborted) stop();
    signal?.addEventListener('abort', stop, { once: true });
    calls.set(callId, newCall);
    newCall.promise = carryOut(newCall, entry).finally(() => signal?.removeEventListener('abort', stop));
    return newCall.promise;
  }

  function cancel(callId) {
    const known = calls.get(callId);
    if (!known || known.isSettled) return false;
    known.controller.abort();
    return true;
  }

  function endSession() {
    for (const { controller } of calls.values()) controller.abort();
    calls.clear();
    allowances.clear();
  }

  return { call, cancel, endSession, list: () => [...calls.values()].map(({ record }) => copyOf(record)) };
}
