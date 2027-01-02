import { element, focusedIn } from './dom.js';
import { iconButton, labelWithIcon } from './icons.js';
import { createVoiceInputButton } from './voice-input-button.js';

export function createComparisonComposer(container, { translate, onSend, onRecord, onStopRecording, onDropClip, onDraft, onStop, onSkip }) {
  const status = element('span', { className: 'compare-status-text', role: 'status' });
  const skipButton = element(
    'button',
    { type: 'button', className: 'ghost', onClick: onSkip },
    labelWithIcon('skip', () => translate('compare.skip')),
  );
  const clipBadge = element('span', { className: 'compare-clip' });
  const dropButton = iconButton('trash', () => translate('compare.dropRecording'), { onClick: onDropClip });
  const heardSoFar = element('span', { className: 'compare-heard', role: 'status' });
  const input = element('input', { type: 'text', onInput: () => onDraft(input.value) });
  const recordButton = createVoiceInputButton({
    startLabel: () => translate('compare.record'),
    stopLabel: () => translate('compare.stopRecording'),
    part: 'compare-record',
    onStart: onRecord,
    onStop: onStopRecording,
  });
  const sendLabel = () => translate('conversation.send');
  const sendButton = element(
    'button',
    { type: 'submit', className: 'primary icon-button', title: sendLabel },
    labelWithIcon('send', sendLabel, { textHidden: true }),
  );
  const stopButton = iconButton('stop', () => translate('compare.stop'), { className: 'primary icon-button', dataset: { active: 'true' }, onClick: onStop });
  const problem = element('p', { className: 'hint strong', role: 'alert' });
  const hint = element('p', { className: 'hint' });
  const form = element(
    'form',
    {
      className: 'composer',
      onSubmit: (event) => {
        event.preventDefault();
        onSend();
      },
    },
    [clipBadge, heardSoFar, input, dropButton, recordButton.root, sendButton, stopButton],
  );
  const statusRow = element('div', { className: 'compare-status' }, [status, skipButton]);

  function focusAction() {
    (stopButton.hidden ? sendButton : stopButton).focus();
  }

  function update({ draft, clipText, partial, recording, canRecord, isPreparing, isBusy, statusText, problemText, hintText }) {
    const label = translate(clipText ? 'compare.transcript' : 'compare.question');
    const focused = focusedIn(container);
    status.textContent = statusText;
    skipButton.hidden = !isBusy;
    clipBadge.hidden = !clipText || recording;
    clipBadge.replaceChildren(...(clipText ? labelWithIcon('mic', clipText) : []));
    dropButton.hidden = !clipText || recording;
    heardSoFar.hidden = !recording;
    heardSoFar.textContent = partial;
    input.hidden = recording;
    input.placeholder = label;
    input.setAttribute('aria-label', label);
    if (input.value !== draft) input.value = draft;
    recordButton.show({ isOffered: canRecord && !isBusy, isListening: recording, isPreparing });
    sendButton.hidden = isBusy;
    sendButton.disabled = recording || isPreparing;
    stopButton.hidden = !isBusy;
    problem.textContent = problemText;
    problem.hidden = !problemText;
    hint.textContent = hintText;
    hint.hidden = !hintText;
    statusRow.dataset.empty = String(!statusText && !isBusy);
    if (focused?.hidden && [sendButton, stopButton, skipButton].includes(focused)) focusAction();
  }

  container.replaceChildren(statusRow, form, problem, hint);
  return { update, focusAction, focus: () => input.focus?.() };
}
