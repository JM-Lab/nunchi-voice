import { newSessionId } from '../lib/new-id.js';
import { createChangeNotice } from './change-notice.js';

export const USAGE = 'usage';

function secondsByVoiceLine(parts, sessionSeconds) {
  const voiceLines = parts.filter(({ part }) => part === 'voice');
  return new Map(voiceLines.map((costLine, index) => [costLine, (voiceLines[index + 1]?.since ?? sessionSeconds * 1000) / 1000 - costLine.since / 1000]));
}

export function createUsageStore({ database, channelName, now = () => new Date() }) {
  const notice = createChangeNotice(channelName);
  let lastWrite = null;

  async function write(rows) {
    const { isSaved } = await database.write((tables) => rows.forEach((row) => tables.put(USAGE, row)));
    if (isSaved) notice.tell();
  }

  function openSession(session) {
    const sessionId = session.sessionId ?? newSessionId(session.startedAt);
    database.open();

    function save({ parts, sessionSeconds }) {
      if (!parts.length) return;
      const voiceSeconds = secondsByVoiceLine(parts, sessionSeconds);
      const updatedAt = now().toISOString();
      lastWrite = write(
        parts.map((costLine, lineNumber) => ({
          ...session,
          ...costLine,
          id: `${sessionId}.${lineNumber}`,
          sessionId,
          line: lineNumber,
          updatedAt,
          sessionSeconds: voiceSeconds.get(costLine) ?? null,
        })),
      );
    }

    return { save };
  }

  async function clear() {
    await database.write((tables) => tables.clear(USAGE));
    notice.tell();
  }

  async function close() {
    await lastWrite;
    await database.close();
  }

  return { openSession, list: () => database.readAll(USAGE), clear, isPersistent: database.isPersistent, onChange: notice.onChange, close };
}
