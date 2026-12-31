import { systemClock } from '../lib/clock.js';
import { messageText } from '../ui/format.js';
import { createVoiceInput } from './voice-input.js';

export function createDictation({ translate, openMicrophone, language, messageBox, holdMicrophone, clock = systemClock }) {
  const voice = createVoiceInput({ openMicrophone, language, onHeard: takeWords, onChange: render, clock });
  let typedBefore = '';

  const isDictating = () => voice.current().phase !== 'typing';
  const withTyped = (words) => [typedBefore, words].filter(Boolean).join(' ');

  function takeWords({ text, failure }) {
    messageBox.write(withTyped(text));
    if (failure) return { problemKey: 'dictation.unusable', isBroken: true };
    return { problemKey: text ? '' : 'dictation.noSpeech' };
  }

  function render() {
    const { phase, partial, problemKey, canListen } = voice.current();
    const isListening = phase === 'listening';
    holdMicrophone(isDictating());
    if (isListening) messageBox.write(withTyped(partial));
    messageBox.showDictation({
      isOffered: canListen,
      isListening,
      isPreparing: phase === 'preparing',
      placeholder: isListening ? translate('dictation.listening', { language: language() }) : '',
      problemText: problemKey ? messageText(problemKey, translate) : '',
      hintText: isDictating() ? translate('dictation.soundNotice') : '',
    });
  }

  function start() {
    if (isDictating()) return null;
    typedBefore = messageBox.text().trim();
    return voice.start();
  }

  function drop() {
    if (isDictating()) voice.drop();
  }

  return { render, start, finish: voice.finish, drop, forgetProblem: () => voice.current().problemKey && voice.forgetProblem() };
}
