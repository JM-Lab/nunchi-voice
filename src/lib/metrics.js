function average(values) {
  if (!values.length) return null;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

export function createMetrics() {
  const latencyByTurn = {};
  const latenciesMs = [];
  const firstTranscriptMs = [];
  const toolDurationsMs = [];
  let connectMs = null;
  let botTurns = 0;
  let interruptions = 0;
  let toolCalls = 0;
  let lastEventAt = 0;
  let speechStartedAt = null;
  let speechEndedAt = null;
  let awaitingFirstTranscript = false;
  let contextRatio = null;

  function summary() {
    return {
      connectMs,
      botTurns,
      interruptions,
      latencyByTurn: { ...latencyByTurn },
      lastLatencyMs: latenciesMs.at(-1) ?? null,
      averageLatencyMs: average(latenciesMs),
      averageFirstTranscriptMs: average(firstTranscriptMs),
      sessionSeconds: lastEventAt / 1000,
      contextRatio,
      toolCalls,
      averageToolMs: average(toolDurationsMs),
    };
  }

  function recordBotAudioStart(event) {
    botTurns += 1;
    if (speechEndedAt === null) return;
    const latencyMs = event.at - speechEndedAt;
    latencyByTurn[event.turnId] = latencyMs;
    latenciesMs.push(latencyMs);
    speechEndedAt = null;
  }

  function record(event) {
    lastEventAt = Math.max(lastEventAt, event.at);
    if (event.type === 'state' && event.state === 'ready' && connectMs === null) connectMs = event.at;
    if (event.type === 'vad.start') {
      speechStartedAt = event.at;
      awaitingFirstTranscript = !event.inferred;
    }
    if (event.type === 'user.partial' && awaitingFirstTranscript) {
      firstTranscriptMs.push(event.at - speechStartedAt);
      awaitingFirstTranscript = false;
    }
    if (event.type === 'vad.stop' && !event.inferred) speechEndedAt = event.at;
    if (event.type === 'user.final' && event.typed) speechEndedAt = event.at;
    if (event.type === 'audio.out.start') recordBotAudioStart(event);
    if (event.type === 'interrupted') interruptions += 1;
    if (event.type === 'tool.call') toolCalls += 1;
    if (event.type === 'tool.result' && event.state !== 'asked') toolDurationsMs.push(event.durationMs);
    if (event.type === 'usage' && typeof event.usage.contextRatio === 'number') contextRatio = event.usage.contextRatio;
    return summary();
  }

  return { record, summary };
}
