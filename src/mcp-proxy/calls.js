import { cutText, toModelResult } from './results.js';
import { isPlainObject, jsonCopy } from './values.js';

const MAX_KEPT_CALLS = 200;
const LATER_DECISIONS = ['later', 'laterClearly', 'laterOnScreen'];
const DECISIONS = ['once', 'session', ...LATER_DECISIONS, 'deny'];
const MESSAGES = {
  declined: 'The user declined this tool call.',
  later:
    'This tool has not run yet, because the user has to allow it first. Ask the user in one short sentence whether to do exactly this, then wait for the answer. If the user agrees, call this tool again with the same arguments. If the user does not agree, do not call it.',
  laterClearly:
    'This tool has not run yet, because the answer of the user was not a clear yes or no. In the language of the user, say briefly that you did not catch a clear answer, ask again whether to do exactly this, and ask for a full answer of a few words, such as "yes, go ahead" or "no, do not do it". Then wait. If the user agrees, call this tool again with the same arguments. If the user does not agree, do not call it.',
  laterOnScreen:
    'This tool has not run, and nothing has changed yet. Only a button on the screen can allow it, a spoken yes is not enough. Tell the user in one short sentence to press the button on the screen, then wait. Do not say that it is done. When the user has pressed it, you get a message that says so: then call this tool again with the same arguments.',
  unanswered: 'The MCP server gave no answer to this call. It may have stopped, and the tool may or may not have run.',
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
    new Promise((start) => start(run(controller.signal))).then(
      (value) => finish(resolve, value),
      (error) => finish(reject, error),
    );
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

  async function decisionOn(call, entry) {
    if (!approve) return 'deny';
    const decision = await askPerson(call, 'approval', () => approve(copyOf(call.record), describeEntry(entry)));
    if (decision === 'session') allowances.allow(entry);
    return DECISIONS.includes(decision) ? decision : 'deny';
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

  function endFailed(call, entry, error) {
    if (error instanceof CallStopped) return endStopped(call, error.reason);
    if (['NO_SERVER', 'NOT_CONNECTED'].includes(error?.code)) return end(call, { state: 'failed', output: MESSAGES.notConnected, reason: 'notConnected' });
    const words = String(error?.message || error || 'The tool call failed.');
    const isUnanswered = entry.upstream.kind === 'mcp' && !Number.isInteger(error?.code);
    return end(call, {
      state: 'failed',
      output: cutText(isUnanswered ? `${MESSAGES.unanswered} (${words})` : words, limits().resultLimit),
      reason: 'failed',
      ...(isUnanswered ? { mayHaveRun: true } : {}),
    });
  }

  async function carryOut(call, entry) {
    if (!entry) return end(call, { state: 'failed', output: `There is no tool named "${call.record.name}".`, reason: 'unknownTool' });
    if (!entry.isAvailable) return end(call, { state: 'failed', output: MESSAGES.notConnected, reason: 'notConnected' });
    try {
      const needsApproval = entry.mode === 'ask' && !allowances.allows(entry);
      const decision = needsApproval ? await decisionOn(call, entry) : 'once';
      if (LATER_DECISIONS.includes(decision)) return end(call, { state: 'asked', output: MESSAGES[decision], isError: false });
      if (decision === 'deny') return end(call, { state: 'declined', output: MESSAGES.declined, reason: 'declined' });
      return entry.isManual ? await answerByHand(call, entry) : await runTool(call, entry);
    } catch (error) {
      return endFailed(call, entry, error);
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
