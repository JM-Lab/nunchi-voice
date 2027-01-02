function createListeners() {
  const listeners = new Map();
  return {
    addEventListener: (type, listener) => listeners.set(type, [...(listeners.get(type) ?? []), listener]),
    fire: (type, event = {}) => (listeners.get(type) ?? []).forEach((listener) => listener(event)),
  };
}

const heardResult = (transcript, isFinal) => Object.assign([{ transcript }], { isFinal });

export function installFakeRecording({ bytes = [0, 0, 255, 255, 0, 0] } = {}) {
  const recognitions = [];
  const microphones = [];
  const recording = { bytes, lastWords: '' };

  class FakeRecorder {
    constructor(stream) {
      Object.assign(this, createListeners(), { stream, mimeType: 'audio/webm', state: 'inactive' });
      stream.getTracks()[0].addEventListener('ended', () => this.finish());
    }

    start() {
      this.state = 'recording';
    }

    stop() {
      if (this.state === 'inactive') throw new Error('InvalidStateError');
      this.finish();
    }

    finish() {
      if (this.state === 'inactive') return;
      this.state = 'inactive';
      this.fire('dataavailable', { data: new Blob([Uint8Array.from(recording.bytes)]) });
      this.fire('stop');
    }
  }

  class FakeRecognition {
    static available = async () => 'unavailable';

    constructor() {
      Object.assign(this, createListeners(), { tracks: [], isAborted: false });
      recognitions.push(this);
    }

    start(track) {
      this.tracks.push(track);
    }

    stop() {
      if (recording.lastWords) this.hear(recording.lastWords, true);
      this.fire('end');
    }

    abort() {
      this.isAborted = true;
    }

    hear(transcript, isFinal = false) {
      this.fire('result', { resultIndex: 0, results: [heardResult(transcript, isFinal)] });
    }
  }

  async function openMicrophone() {
    const track = {
      ...createListeners(),
      isStopped: false,
      readyState: 'live',
      stop: () => Object.assign(track, { isStopped: true }),
      unplug: () => {
        track.readyState = 'ended';
        track.fire('ended');
      },
    };
    microphones.push(track);
    return { getTracks: () => [track] };
  }

  globalThis.MediaRecorder = FakeRecorder;
  globalThis.SpeechRecognition = FakeRecognition;
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { language: 'ko-KR', mediaDevices: { getUserMedia: openMicrophone } } });
  return { recording, recognitions, microphones, openMicrophone };
}

export function removeFakeRecording() {
  delete globalThis.MediaRecorder;
  delete globalThis.SpeechRecognition;
}
