import { test } from 'node:test';
import assert from 'node:assert/strict';

const posted = [];
const registered = new Map();

Object.assign(globalThis, {
  AudioWorkletProcessor: class {
    constructor() {
      this.port = { postMessage: (data) => posted.push(data) };
    }
  },
  registerProcessor: (name, processorClass) => registered.set(name, processorClass),
});

await import('../src/pcm-capture-worklet.js');

test('the capture worklet posts a copy of each microphone frame and keeps running', () => {
  const PcmCapture = registered.get('pcm-capture');
  const processor = new PcmCapture();
  const frame = Float32Array.from([0.1, -0.2, 0.3]);
  assert.equal(processor.process([[frame]]), true);
  assert.deepEqual(Array.from(posted[0]), Array.from(frame));
  assert.notEqual(posted[0], frame, 'the audio thread reuses its buffer, so the frame is copied');
  assert.equal(processor.process([[]]), true);
  assert.equal(processor.process([]), true);
  assert.equal(posted.length, 1, 'no input means nothing to send');
});
