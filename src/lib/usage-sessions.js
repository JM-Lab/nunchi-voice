import { isPartialCost } from './cost.js';
import { totalsOf } from './usage-summary.js';

function costOf(rows, record) {
  if (rows.length) return totalsOf(rows);
  if (record.connectionMode !== 'live') return { dollars: null, isPartial: false };
  return { dollars: record.cost, isPartial: isPartialCost(record.cost, record.costParts ?? []) };
}

function joinedSession(id, rows, record) {
  const { startedAt, model } = record ?? rows.find(({ part }) => part === 'voice') ?? rows[0];
  const { dollars, isPartial } = costOf(rows, record);
  return {
    id,
    startedAt,
    model,
    models: [...new Set([model, ...rows.map((row) => row.model)])],
    isDemo: record !== null && record.connectionMode !== 'live',
    errors: record?.notes ?? [],
    seconds: record ? record.durationMs / 1000 : totalsOf(rows).seconds,
    eventCount: record?.eventCount ?? null,
    dollars,
    isPartial,
  };
}

export function joinSessions(rows, records) {
  const rowsById = Map.groupBy(rows, ({ sessionId }) => sessionId);
  const recordsById = new Map(records.map((record) => [record.id, record]));
  return [...new Set([...rowsById.keys(), ...recordsById.keys()])]
    .map((id) => joinedSession(id, rowsById.get(id) ?? [], recordsById.get(id) ?? null))
    .sort((first, second) => new Date(second.startedAt) - new Date(first.startedAt));
}

export function filterSessions(sessions, { dateKeyOf, dateKeys, model, onlyErrors, ids }) {
  return sessions.filter(
    (session) =>
      (!dateKeys || dateKeys.includes(dateKeyOf(new Date(session.startedAt)))) &&
      (!model || session.models.includes(model)) &&
      (!onlyErrors || session.errors.length > 0) &&
      (!ids || ids.includes(session.id)),
  );
}
