import { element, setWords } from './dom.js';
import { messageText } from './format.js';
import { iconButton, labelWithIcon } from './icons.js';
import { createPressGuard } from './press-guard.js';
import { createToolCard } from './tool-card.js';
import { createVoiceInputButton } from './voice-input-button.js';
import { rewrite } from './words.js';

const DISCONNECT_KEYS = { idle: 'disconnect.idle', expired: 'disconnect.expired', content: 'disconnect.content' };
const ENDED_STATES = ['closed', 'failed'];

function recordedToolState({ isError, state }) {
  if (typeof isError !== 'boolean') return 'cancelled';
  return state ?? (isError ? 'failed' : 'done');
}

export function createConversationPanel(container, { translate, onSendText, onType, dictation = null, onVoiceMode, onToolDecision, onToolOpen, onToolTrace }) {
  const bubbles = new Map();
  const toolCards = new Map();
  const pressGuard = createPressGuard();
  const list = element('div', { className: 'messages' });
  const emptyNote = element('p', { className: 'empty' });
  const textInput = element('input', { type: 'text', placeholder: () => translate('conversation.textPlaceholder'), onInput: onType });
  const sendLabel = () => translate('conversation.send');
  const sendButton = element(
    'button',
    { type: 'submit', className: 'primary icon-button', title: sendLabel },
    labelWithIcon('send', sendLabel, { textHidden: true }),
  );
  const dictateButton = createVoiceInputButton({
    startLabel: () => translate('dictation.start'),
    stopLabel: () => translate('dictation.stop'),
    part: 'dictate',
    onStart: dictation?.onStart,
    onStop: dictation?.onStop,
  });
  const dictationProblem = element('p', { className: 'hint strong', role: 'alert', hidden: true });
  const dictationHint = element('p', { className: 'hint', hidden: true });
  const unsupportedNote = element('p', { className: 'hint', hidden: true }, () => translate('conversation.textUnsupported'));
  const form = element(
    'form',
    {
      className: 'composer',
      onSubmit: (event) => {
        event.preventDefault();
        if (!isDictating && onSendText(textInput.value)) textInput.value = '';
      },
    },
    [textInput, dictateButton.root, sendButton],
  );
  const voiceButton = onVoiceMode
    ? iconButton('rings', () => translate('voice.open'), { className: 'icon-button voice-open', part: 'voice-open', onClick: onVoiceMode })
    : null;
  container.replaceChildren(
    list,
    element('div', { className: 'composer-area' }, [
      unsupportedNote,
      element('div', { className: 'composer-row' }, [voiceButton, form].filter(Boolean)),
      dictationProblem,
      dictationHint,
    ]),
  );
  const workingNote = element('p', { className: 'system-note working', role: 'status' }, () => translate('conversation.working'));
  const standbyNote = element('p', { className: 'system-note neutral standby', role: 'status' }, () => translate('conversation.standby'));
  let canType = false;
  let isDictating = false;
  list.append(emptyNote);
  dictateButton.root.hidden = true;

  function scrollToEnd() {
    list.scrollTop = list.scrollHeight;
  }

  function bubbleFor(turnId, role) {
    if (bubbles.has(turnId)) return bubbles.get(turnId);
    emptyNote.remove();
    const textNode = element('div', { className: 'text' });
    const meta = element('div', { className: 'meta' });
    const root = element('article', { className: `bubble ${role} partial` }, [
      element('div', { className: 'speaker' }, () => translate(role === 'user' ? 'conversation.you' : 'conversation.bot')),
      textNode,
      meta,
    ]);
    const bubble = { root, textNode, meta, text: '' };
    bubbles.set(turnId, bubble);
    list.append(root);
    return bubble;
  }

  function appendDelta(turnId, role, delta) {
    const bubble = bubbleFor(turnId, role);
    bubble.text += delta;
    bubble.textNode.textContent = bubble.text;
    scrollToEnd();
  }

  function finalize(turnId, role, text) {
    const bubble = bubbleFor(turnId, role);
    if (typeof text === 'string') bubble.text = text;
    bubble.textNode.textContent = bubble.text;
    bubble.root.classList.remove('partial');
    scrollToEnd();
  }

  function addMeta(turnId, label, className) {
    const bubble = bubbles.get(turnId);
    if (!bubble) return;
    bubble.meta.append(element('span', { className }, label));
  }

  function addLatency(turnId, latencyMs) {
    if (typeof latencyMs === 'number') addMeta(turnId, () => translate('conversation.latency', { seconds: (latencyMs / 1000).toFixed(2) }), 'tag');
  }

  function markInterrupted(turnId) {
    addMeta(turnId, () => translate('conversation.interrupted'), 'tag warn');
  }

  function addToolCard(callId, { name, args }) {
    emptyNote.remove();
    const card = createToolCard({
      translate,
      name,
      args,
      pressGuard,
      onDecide: (decision) => {
        pressGuard.restart();
        onToolDecision?.(callId, decision);
      },
      onOpenServer: () => onToolOpen?.(callId),
      onShowTrace: onToolTrace,
    });
    toolCards.set(callId, card);
    list.append(card.root);
    pressGuard.restart();
    scrollToEnd();
    return card;
  }

  function showToolCall({ callId, ...change }) {
    toolCards.get(callId)?.update(change);
    if (change.waitingFor || change.isQuestionOpen) scrollToEnd();
  }

  function endOpenToolCards() {
    for (const card of toolCards.values()) if (!card.isSettled()) card.update({ state: 'cancelled' });
  }

  function handleTool(event) {
    if (event.type === 'tool.call') addToolCard(event.callId, { name: event.name, args: event.argsText ?? event.args }).update({ state: 'running' });
    if (event.type === 'tool.cancel') event.callIds.forEach((callId) => showToolCall({ callId, state: 'cancelled' }));
    if (event.type === 'tool.result') showToolCall(event);
    if (event.type === 'state' && ENDED_STATES.includes(event.state)) endOpenToolCards();
  }

  function handle(event, summary) {
    handleTool(event);
    if (event.type === 'user.partial') appendDelta(event.turnId, 'user', event.delta);
    if (event.type === 'user.final' && (event.text || bubbles.has(event.turnId))) finalize(event.turnId, 'user', event.text);
    if (event.type === 'bot.partial') appendDelta(event.turnId, 'bot', event.delta);
    if (event.type === 'bot.final' && (event.text || bubbles.has(event.turnId))) finalize(event.turnId, 'bot', event.text);
    if (event.type === 'audio.out.start') {
      bubbleFor(event.turnId, 'bot');
      addLatency(event.turnId, summary.latencyByTurn[event.turnId]);
    }
    if (event.type === 'interrupted') markInterrupted(event.turnId);
    if (event.type === 'error') showError(event.message);
    if (event.type === 'disconnected') showNotice(() => translate(DISCONNECT_KEYS[event.reason] ?? 'disconnect.other'));
    if (event.type === 'notice') showNotice(() => translate(event.message), 'system-note neutral');
    if (event.type === 'work.start') showStatusNote(workingNote);
    if (event.type === 'work.end' || event.type === 'audio.out.start' || event.type === 'state') workingNote.remove();
    if (event.type === 'standby.start') showStatusNote(standbyNote);
    if (event.type === 'standby.end' || event.type === 'state') standbyNote.remove();
  }

  function showStatusNote(note) {
    emptyNote.remove();
    rewrite(note);
    list.append(note);
    scrollToEnd();
  }

  function showError(message) {
    showNotice(() => `${translate('error.prefix')}: ${messageText(message, translate)}`);
  }

  function showNotice(text, className = 'system-note') {
    emptyNote.remove();
    list.append(element('p', { className }, text));
    scrollToEnd();
  }

  function reset() {
    bubbles.clear();
    toolCards.clear();
    list.replaceChildren(emptyNote);
  }

  function setTextInput({ supported, enabled }) {
    unsupportedNote.hidden = supported;
    canType = supported && enabled;
    showWhatCanBeTyped();
  }

  function showWhatCanBeTyped() {
    textInput.disabled = !canType;
    textInput.readOnly = isDictating;
    dictateButton.root.disabled = !canType && !isDictating;
    sendButton.disabled = !canType || isDictating;
  }

  function showNote(note, text) {
    note.textContent = text;
    note.hidden = !text;
  }

  function showDictation({ isOffered, isListening, isPreparing, placeholder, problemText, hintText }) {
    isDictating = isListening || isPreparing;
    dictateButton.show({ isOffered, isListening, isPreparing });
    setWords(textInput, 'placeholder', placeholder || (() => translate('conversation.textPlaceholder')));
    showNote(dictationProblem, problemText);
    showNote(dictationHint, hintText);
    showWhatCanBeTyped();
  }

  function write(text) {
    textInput.value = text;
    textInput.scrollLeft = textInput.scrollWidth;
  }

  function setIdleHint(text, { link = null, action = null } = {}) {
    const linkNode = link ? element('a', { href: link.href, target: '_blank', rel: 'noopener noreferrer' }, link.text) : null;
    const actionNode = action
      ? element(
          'span',
          { className: 'empty-action' },
          element('button', { type: 'button', className: 'primary', part: action.part, onClick: action.onClick }, labelWithIcon(action.iconName, action.text)),
        )
      : null;
    emptyNote.replaceChildren(...[text, linkNode ? ' ' : null, linkNode, actionNode].filter(Boolean));
  }

  function showRecord({ heading, turns, notes }) {
    reset();
    showNotice(heading, 'system-note neutral');
    turns.forEach((turn, index) => {
      const turnId = `record-${index}`;
      if (turn.role === 'tool') {
        addToolCard(turnId, turn).update({ ...turn, state: recordedToolState(turn) });
        return;
      }
      finalize(turnId, turn.role, turn.text);
      addLatency(turnId, turn.latencyMs);
      if (turn.interrupted) markInterrupted(turnId);
    });
    for (const note of notes) showError(note);
  }

  return { handle, reset, setTextInput, setIdleHint, showNotice, showRecord, showToolCall, showDictation, write, scrollToEnd, text: () => textInput.value };
}
