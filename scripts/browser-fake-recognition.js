export const SPOKEN_WORDS = 'Are you open on the weekend?';

export const SCRIPTED_RECOGNITION = `
  class ScriptedRecognition extends EventTarget {
    static available = async () => 'unavailable';
    start(track) {
      if (track?.kind !== 'audio') throw new Error('the recognition was started without the recorded track');
    }
    stop() {
      const result = Object.assign([{ transcript: ${JSON.stringify(SPOKEN_WORDS)} }], { isFinal: true });
      this.dispatchEvent(Object.assign(new Event('result'), { resultIndex: 0, results: [result] }));
      this.dispatchEvent(new Event('end'));
    }
    abort() {}
  }
  window.SpeechRecognition = ScriptedRecognition;`;
