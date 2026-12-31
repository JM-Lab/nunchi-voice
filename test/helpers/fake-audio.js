export class FakeAudioNode {
  constructor() {
    this.connections = [];
    this.disconnected = false;
  }

  connect(target) {
    this.connections.push(target);
    return target;
  }

  disconnect() {
    this.disconnected = true;
  }
}

class FakeBufferSource extends FakeAudioNode {
  constructor() {
    super();
    this.buffer = null;
    this.startedAt = null;
    this.stopped = false;
    this.listeners = {};
  }

  start(time) {
    this.startedAt = time;
  }

  stop() {
    this.stopped = true;
  }

  addEventListener(eventName, listener) {
    this.listeners[eventName] = listener;
  }
}

export class FakeAudioContext {
  static instances = [];

  constructor() {
    this.currentTime = 0;
    this.sampleRate = 48000;
    this.state = 'running';
    this.destination = new FakeAudioNode();
    this.sources = [];
    this.gains = [];
    this.streamSources = [];
    this.outputLevel = 0;
    this.closed = false;
    this.resumed = false;
    this.workletModules = [];
    this.audioWorklet = {
      addModule: async (modulePath) => {
        this.workletModules.push(modulePath);
      },
    };
    FakeAudioContext.instances.push(this);
  }

  createAnalyser() {
    return Object.assign(new FakeAudioNode(), { fftSize: 2048, getFloatTimeDomainData: (samples) => samples.fill(this.outputLevel) });
  }

  createConstantSource() {
    return Object.assign(new FakeBufferSource(), { offset: { value: 1 } });
  }

  createMediaStreamDestination() {
    return Object.assign(new FakeAudioNode(), { stream: { getTracks: () => [] } });
  }

  async decodeAudioData(bytes) {
    const samples = Float32Array.from(new Uint8Array(bytes), (level) => level / 255);
    return { sampleRate: this.sampleRate, getChannelData: () => samples };
  }

  createGain() {
    const gain = Object.assign(new FakeAudioNode(), { gain: { value: 1 } });
    this.gains.push(gain);
    return gain;
  }

  createBuffer(channelCount, length, sampleRate) {
    return { length, duration: length / sampleRate, copyToChannel() {} };
  }

  createBufferSource() {
    const source = new FakeBufferSource();
    this.sources.push(source);
    return source;
  }

  createMediaStreamSource(stream) {
    const source = Object.assign(new FakeAudioNode(), { stream });
    this.streamSources.push(source);
    return source;
  }

  resume() {
    this.resumed = true;
    return Promise.resolve();
  }

  close() {
    this.closed = true;
    return Promise.resolve();
  }
}

export class FakeAudioElement {
  constructor() {
    this.autoplay = false;
    this.muted = false;
    this.srcObject = null;
  }
}

export class FakeAudioWorkletNode extends FakeAudioNode {
  static instances = [];

  constructor(context, processorName) {
    super();
    this.context = context;
    this.processorName = processorName;
    this.port = { onmessage: null };
    FakeAudioWorkletNode.instances.push(this);
  }

  hear(samples) {
    this.port.onmessage({ data: samples });
  }
}

export function installFakeAudio() {
  FakeAudioContext.instances.length = 0;
  FakeAudioWorkletNode.instances.length = 0;
  Object.assign(globalThis, { AudioContext: FakeAudioContext, Audio: FakeAudioElement, AudioWorkletNode: FakeAudioWorkletNode });
  return FakeAudioContext.instances;
}
