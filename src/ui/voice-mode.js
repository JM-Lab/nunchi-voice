import { element, setWords } from './dom.js';
import { iconButton, labelWithIcon } from './icons.js';
import { createPressGuard } from './press-guard.js';
import { answerHintText, decisionButtons, needsDecision, shownText } from './tool-card.js';
import { createVoiceCanvas } from './voice-canvas.js';
import { say, wordsOf } from './words.js';

const ACTIVE_HOLD_MS = 350;

export function createVoiceMode(dialog, { translate, idFor, onLeave, onEnd, onToggleMic, onToggleCaptions, onToolDecision = () => {} }) {
  const titleId = idFor('voice-title');
  const canvas = element('canvas', { className: 'voice-canvas', 'aria-hidden': 'true' });
  const swatches = { model: element('span', { className: 'voice-swatch model' }), user: element('span', { className: 'voice-swatch user' }) };
  const modelLine = element('span', { className: 'voice-model' });
  const status = element('p', { className: 'voice-status', role: 'status', 'aria-live': 'polite' });
  const caption = element('p', { className: 'voice-caption', hidden: true });
  const askedName = element('p', { className: 'voice-ask-name' });
  const askedArgs = element('pre', { className: 'tool-text' });
  const askedNote = element('p', { className: 'tool-note' });
  const pressGuard = createPressGuard();
  const askRow = element('div', { className: 'voice-ask', role: 'group', 'aria-label': () => translate('voice.asking'), hidden: true }, [
    askedName,
    askedArgs,
    askedNote,
    element(
      'div',
      { className: 'tool-decision' },
      decisionButtons({ translate, pressGuard, onDecide: (decision) => onToolDecision(firstAsked().callId, decision) }),
    ),
  ]);
  const leaveButton = iconButton('panels', () => translate('voice.leave'), { onClick: onLeave });
  const captionToggle = iconButton('captions', () => translate('voice.captions'), { className: 'ghost icon-button voice-round', onClick: onToggleCaptions });
  const micToggle = element('button', { type: 'button', className: 'ghost icon-button voice-round', onClick: onToggleMic });
  const endButton = element(
    'button',
    { type: 'button', className: 'voice-round voice-end', title: () => translate('voice.end'), onClick: onEnd },
    labelWithIcon('close', () => translate('voice.end'), { textHidden: true }),
  );
  const voiceCanvas = createVoiceCanvas(canvas, swatches);
  const view = { sessionState: 'idle', connectionMode: 'live', micMuted: false, micAvailable: false, captions: false, modelLine: '' };
  const captionLine = { turnId: null, text: '' };
  let userSpeaking = false;
  const runningTools = new Set();
  const askedCalls = new Map();
  let shownCallId = null;
  let modelWorking = false;
  let onStandby = false;
  let frameRequest = null;
  let shownStatusKey = null;

  dialog.setAttribute('aria-labelledby', titleId);
  dialog.replaceChildren(
    element('div', { className: 'voice-top' }, [
      element('h2', { id: titleId, className: 'visually-hidden' }, () => translate('voice.title')),
      modelLine,
      leaveButton,
    ]),
    element('div', { className: 'voice-stage' }, [canvas, swatches.model, swatches.user]),
    status,
    caption,
    askRow,
    element('div', { className: 'voice-controls' }, [captionToggle, micToggle, endButton]),
  );
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault?.();
    onLeave();
  });

  function firstAsked() {
    return askedCalls.values().next().value ?? null;
  }

  function showToolCall(call) {
    if (needsDecision(call)) askedCalls.set(call.callId, call);
    else askedCalls.delete(call.callId);
    const asked = firstAsked();
    askRow.hidden = !asked;
    if (asked && asked.callId !== shownCallId) pressGuard.restart();
    shownCallId = asked?.callId ?? null;
    if (asked) {
      say(askedName, () => [wordsOf(asked.sourceLabel), asked.toolName].filter(Boolean).join(': '));
      askedArgs.textContent = shownText(asked.args);
      say(askedNote, () => answerHintText(asked.answerHint, translate));
    }
    showStatus(performance.now());
  }

  function statusKey(now) {
    if (view.sessionState === 'failed') return 'voice.failed';
    if (view.sessionState === 'closed') return 'voice.ended';
    if (view.sessionState === 'closing') return 'voice.ending';
    if (view.sessionState !== 'ready') return 'voice.connecting';
    if (now - voiceCanvas.lastActiveAt('model') < ACTIVE_HOLD_MS) return 'voice.speaking';
    if (userSpeaking || now - voiceCanvas.lastActiveAt('user') < ACTIVE_HOLD_MS) return 'voice.hearing';
    if (askedCalls.size) return 'voice.asking';
    if (runningTools.size) return 'voice.tool';
    if (modelWorking) return 'voice.working';
    if (onStandby) return 'voice.standby';
    if (view.micAvailable && view.micMuted) return 'voice.muted';
    return view.connectionMode === 'mock' ? 'voice.demo' : 'voice.listening';
  }

  function showStatus(now) {
    const key = statusKey(now);
    if (key === shownStatusKey) return;
    shownStatusKey = key;
    say(status, () => translate(key));
    dialog.dataset.status = key.split('.')[1];
  }

  function drawFrame(now) {
    voiceCanvas.draw(now);
    showStatus(now);
  }

  function frame(now) {
    frameRequest = requestAnimationFrame(frame);
    drawFrame(now);
  }

  function renderControls() {
    const micLabel = () => translate(view.micMuted ? 'audio.unmuteMic' : 'audio.muteMic');
    micToggle.hidden = !view.micAvailable;
    micToggle.replaceChildren(...labelWithIcon(view.micMuted ? 'micOff' : 'mic', micLabel, { textHidden: true }));
    setWords(micToggle, 'title', micLabel);
    micToggle.dataset.muted = String(view.micMuted);
    captionToggle.setAttribute('aria-pressed', String(view.captions));
    caption.hidden = !view.captions || !captionLine.text;
  }

  function showCaption(turnId, role, text, { append }) {
    captionLine.text = append && captionLine.turnId === turnId ? captionLine.text + text : text;
    captionLine.turnId = turnId;
    caption.textContent = captionLine.text;
    caption.dataset.role = role;
    renderControls();
  }

  function handle(event) {
    if (event.type === 'vad.start') userSpeaking = true;
    if (event.type === 'vad.stop' || event.type === 'user.final') userSpeaking = false;
    if (event.type === 'tool.call') runningTools.add(event.callId);
    if (event.type === 'tool.result') runningTools.delete(event.callId);
    if (event.type === 'tool.cancel') event.callIds.forEach((callId) => runningTools.delete(callId));
    if (event.type === 'work.start') modelWorking = true;
    if (event.type === 'work.end') modelWorking = false;
    if (event.type === 'standby.start') onStandby = true;
    if (event.type === 'standby.end') onStandby = false;
    if (event.type === 'user.partial') showCaption(event.turnId, 'user', event.delta, { append: true });
    if (event.type === 'bot.partial') showCaption(event.turnId, 'bot', event.delta, { append: true });
    if (event.type === 'user.final' && typeof event.text === 'string') showCaption(event.turnId, 'user', event.text, { append: false });
    if (event.type === 'bot.final' && typeof event.text === 'string') showCaption(event.turnId, 'bot', event.text, { append: false });
    showStatus(performance.now());
  }

  function update(nextView) {
    Object.assign(view, nextView);
    if (view.sessionState !== 'ready') {
      modelWorking = false;
      runningTools.clear();
      onStandby = false;
    }
    modelLine.textContent = view.modelLine;
    renderControls();
    showStatus(performance.now());
  }

  function open() {
    if (dialog.open) return;
    captionLine.turnId = null;
    captionLine.text = '';
    userSpeaking = false;
    renderControls();
    dialog.showModal();
    endButton.focus?.();
    frameRequest = requestAnimationFrame(frame);
  }

  function close() {
    if (frameRequest !== null) cancelAnimationFrame(frameRequest);
    frameRequest = null;
    if (dialog.open) dialog.close();
  }

  return {
    open,
    close,
    update,
    handle,
    showToolCall,
    drawFrame,
    isOpen: () => dialog.open,
    modelChannel: voiceCanvas.modelChannel,
    micChannel: voiceCanvas.micChannel,
  };
}
