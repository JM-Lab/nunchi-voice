import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SUPPORTED_LANGUAGES, createTranslator } from '../src/i18n/index.js';
import { idleHintKey, linksToFreeKey, offersDemo } from '../src/lib/idle-hint.js';

const READY_TO_START = {
  sessionActive: false,
  sessionState: 'idle',
  connectionMode: 'live',
  textInput: true,
  needsServer: false,
  hasCredential: true,
  keyInput: true,
  freeTier: true,
};
const hintFor = (changes) => idleHintKey({ ...READY_TO_START, ...changes });

test('before a session the hint says what the start button will need', () => {
  assert.equal(hintFor({}), 'conversation.emptyReadyOrType');
  assert.equal(hintFor({ textInput: false }), 'conversation.emptyReady');
  assert.equal(hintFor({ connectionMode: 'mock', hasCredential: false }), 'conversation.emptyDemo');
  assert.equal(hintFor({ hasCredential: false }), 'conversation.emptyNeedFreeKey');
  assert.equal(hintFor({ hasCredential: false, freeTier: false }), 'conversation.emptyNeedKey');
  assert.equal(hintFor({ hasCredential: false, keyInput: false }), 'conversation.emptyNoHostKey');
  assert.equal(hintFor({ needsServer: true, hasCredential: false }), 'conversation.emptyNeedsServer');
});

test('during a session the hint follows the connection', () => {
  const running = (sessionState, changes = {}) => hintFor({ sessionActive: true, sessionState, ...changes });
  for (const waiting of ['connecting', 'connected', 'reconnecting']) assert.equal(running(waiting), 'conversation.connecting', waiting);
  assert.equal(running('ready'), 'conversation.listeningOrType');
  assert.equal(running('ready', { textInput: false }), 'conversation.listening');
  assert.equal(running('ready', { connectionMode: 'mock' }), 'conversation.demoPlaying');
  assert.equal(running('closing'), 'conversation.ending');
});

test('an ended state shows the same hint as before a session, even while the screen still holds it', () => {
  for (const ended of ['failed', 'closed']) {
    assert.equal(hintFor({ sessionActive: true, sessionState: ended }), 'conversation.emptyReadyOrType', ended);
    assert.equal(hintFor({ sessionActive: false, sessionState: ended, hasCredential: false }), 'conversation.emptyNeedFreeKey', ended);
  }
});

test('the demo is offered when a key or a server is missing, and only the free tier hint links to a key', () => {
  assert.equal(offersDemo('conversation.emptyNeedFreeKey'), true);
  assert.equal(offersDemo('conversation.emptyNeedKey'), true);
  assert.equal(offersDemo('conversation.emptyNoHostKey'), true);
  assert.equal(offersDemo('conversation.emptyNeedsServer'), true);
  assert.equal(offersDemo('conversation.emptyReady'), false);
  assert.equal(offersDemo('conversation.emptyDemo'), false);
  assert.equal(linksToFreeKey('conversation.emptyNeedFreeKey'), true);
  assert.equal(linksToFreeKey('conversation.emptyNeedKey'), false);
});

test('every hint has a sentence in every language', () => {
  const situations = [
    {},
    { textInput: false },
    { connectionMode: 'mock' },
    { hasCredential: false },
    { hasCredential: false, freeTier: false },
    { hasCredential: false, keyInput: false },
    { needsServer: true },
    { sessionActive: true, sessionState: 'connecting' },
    { sessionActive: true, sessionState: 'ready' },
    { sessionActive: true, sessionState: 'ready', textInput: false },
    { sessionActive: true, sessionState: 'ready', connectionMode: 'mock' },
    { sessionActive: true, sessionState: 'closing' },
  ];
  for (const language of SUPPORTED_LANGUAGES) {
    const translate = createTranslator(language);
    for (const situation of situations) assert.ok(translate.has(hintFor(situation)), `${hintFor(situation)} in ${language}`);
  }
});
