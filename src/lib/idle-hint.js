const WAITING_STATES = ['connecting', 'connected', 'reconnecting'];
const DEMO_OFFER_HINTS = ['conversation.emptyNeedFreeKey', 'conversation.emptyNeedKey', 'conversation.emptyNoHostKey', 'conversation.emptyNeedsServer'];

function runningHintKey({ sessionState, connectionMode, textInput }) {
  if (WAITING_STATES.includes(sessionState)) return 'conversation.connecting';
  if (sessionState === 'closing') return 'conversation.ending';
  if (sessionState !== 'ready') return null;
  if (connectionMode === 'mock') return 'conversation.demoPlaying';
  return textInput ? 'conversation.listeningOrType' : 'conversation.listening';
}

function waitingHintKey({ connectionMode, textInput, needsServer, hasCredential, keyInput, freeTier }) {
  if (connectionMode === 'mock') return 'conversation.emptyDemo';
  if (needsServer) return 'conversation.emptyNeedsServer';
  if (!hasCredential && !keyInput) return 'conversation.emptyNoHostKey';
  if (!hasCredential) return freeTier ? 'conversation.emptyNeedFreeKey' : 'conversation.emptyNeedKey';
  return textInput ? 'conversation.emptyReadyOrType' : 'conversation.emptyReady';
}

export function idleHintKey(situation) {
  return (situation.sessionActive ? runningHintKey(situation) : null) ?? waitingHintKey(situation);
}

export function offersDemo(hintKey) {
  return DEMO_OFFER_HINTS.includes(hintKey);
}

export function linksToFreeKey(hintKey) {
  return hintKey === 'conversation.emptyNeedFreeKey';
}
