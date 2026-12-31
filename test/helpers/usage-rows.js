export function usageRow({ startedAt, session = startedAt, line = 0, ...values }) {
  return {
    id: `${session}.${line}`,
    sessionId: session,
    line,
    startedAt: new Date(startedAt).toISOString(),
    updatedAt: new Date(startedAt).toISOString(),
    platformId: 'google',
    adapterId: 'gemini-live',
    part: 'voice',
    model: 'gemini-4-live',
    pricesId: 'first',
    pricesDate: '2026-12-31',
    since: 0,
    price: { audioInputPerMillion: 3 },
    usage: { inputAudioTokens: 1000, outputAudioTokens: 200 },
    dollars: 0.06,
    missing: [],
    sessionSeconds: 60,
    ...values,
  };
}

export function sessionRecord({ startedAt, eventNames = [], ...values }) {
  return {
    id: startedAt,
    startedAt: new Date(startedAt).toISOString(),
    durationMs: 60_000,
    connectionMode: 'live',
    adapterId: 'gemini-live',
    model: 'gemini-4-live',
    turns: [],
    notes: [],
    summary: {},
    cost: null,
    costParts: [],
    droppedEvents: 0,
    ...values,
    events: eventNames.map((name, index) => ({ direction: 'server', at: index, message: { type: name } })),
    eventCount: eventNames.length,
  };
}
