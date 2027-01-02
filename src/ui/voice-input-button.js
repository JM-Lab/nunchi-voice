import { setWords } from './dom.js';
import { iconButton, labelWithIcon } from './icons.js';

export function createVoiceInputButton({ startLabel, stopLabel, part, onStart, onStop }) {
  const root = iconButton('mic', startLabel, { part, onClick: () => (isListening ? onStop() : onStart()) });
  let isListening = false;

  function show({ isOffered, isListening: listening, isPreparing }) {
    root.hidden = !isOffered;
    root.setAttribute('aria-disabled', String(isPreparing));
    if (isListening === listening) return;
    isListening = listening;
    const label = listening ? stopLabel : startLabel;
    root.replaceChildren(...labelWithIcon(listening ? 'stop' : 'mic', label, { textHidden: true }));
    setWords(root, 'title', label);
    root.dataset.muted = String(listening);
  }

  return { root, show };
}
