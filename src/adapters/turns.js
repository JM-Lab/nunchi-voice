export function createTurns() {
  return { userTurnCount: 0, botTurnCount: 0, user: null, bot: null };
}

export function userTurnIsOpen(turns) {
  return Boolean(turns.user && !turns.user.finalized);
}

export function userIsSpeaking(turns) {
  return userTurnIsOpen(turns) && !turns.user.stopped;
}

export function openUserTurn(turns, { inferred, at, announce = true }) {
  turns.userTurnCount += 1;
  turns.user = { id: `user-${turns.userTurnCount}`, text: '', announced: announce, stopped: !announce, finalized: false, lastInputAt: at };
  return announce ? [{ type: 'vad.start', turnId: turns.user.id, inferred }] : [];
}

export function addUserText(turns, text, at) {
  turns.user.text += text;
  turns.user.lastInputAt = at;
  return [{ type: 'user.partial', turnId: turns.user.id, delta: text }];
}

export function resumeUserTurn(turns) {
  turns.user.stopped = !turns.user.announced;
}

export function markUserTurnAnswered(turns) {
  if (turns.user) turns.user.stopped = true;
}

export function stopUserTurn(turns, { inferred, at }) {
  const user = turns.user;
  if (!user || user.stopped) return [];
  user.stopped = true;
  return [{ type: 'vad.stop', turnId: user.id, inferred, at: inferred ? user.lastInputAt : at }];
}

export function finalizeUserTurn(turns) {
  const user = turns.user;
  if (!user || user.finalized) return [];
  const events = stopUserTurn(turns, { inferred: true });
  user.finalized = true;
  return [...events, { type: 'user.final', turnId: user.id, text: user.text }];
}

export function openBotTurn(turns) {
  if (turns.bot) return [];
  const events = stopUserTurn(turns, { inferred: true });
  turns.botTurnCount += 1;
  turns.bot = { id: `bot-${turns.botTurnCount}`, text: '', lastOutputAt: null, typedOver: false };
  return [...events, { type: 'audio.out.start', turnId: turns.bot.id }];
}

export function addBotText(turns, text, at) {
  turns.bot.text += text;
  turns.bot.lastOutputAt = at;
  return [{ type: 'bot.partial', turnId: turns.bot.id, delta: text }];
}

export function noteTypedText(turns) {
  if (turns.bot) turns.bot.typedOver = true;
}

export function wasTypedOver(turns) {
  return Boolean(turns.bot?.typedOver);
}

export function closeBotTurn(turns) {
  const bot = turns.bot;
  if (!bot) return [];
  turns.bot = null;
  return [
    { type: 'audio.out.end', turnId: bot.id },
    { type: 'bot.final', turnId: bot.id, text: bot.text },
  ];
}

export function cutBotTurn(turns) {
  return turns.bot ? [{ type: 'interrupted', turnId: turns.bot.id }, ...closeBotTurn(turns)] : [];
}
