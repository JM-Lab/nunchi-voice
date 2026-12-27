import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startPcmCapture } from '../src/audio/pcm-capture.js';
import { createPcmPlayer } from '../src/audio/pcm-player.js';
import { createSessionAudio } from '../src/audio/session-audio.js';
import { createStreamMonitor } from '../src/audio/stream-monitor.js';
import { createTranslator } from '../src/i18n/index.js';
import { decodePcm16Base64, encodePcm16Base64 } from '../src/lib/pcm.js';
import { FakeAudioContext, installFakeAudio } from './helpers/fake-audio.js';

const translate = createTranslator('en');
const TENTH_OF_A_SECOND = new Float32Array(2400);

function createFakeWaveform() {
  const waveform = { source: null, detached: 0 };
  waveform.attach = (source) => {
    waveform.source = source;
  };
  waveform.detach = () => {
    waveform.source = null;
    waveform.detached += 1;
  };
  return waveform;
}

test('chunks play back to back after a short lead and the status counts what was received and what waits', () => {
  installFakeAudio();
  const player = createPcmPlayer();
  const [playerContext] = FakeAudioContext.instances;
  player.enqueue(TENTH_OF_A_SECOND);
  player.enqueue(TENTH_OF_A_SECOND);
  assert.deepEqual(
    playerContext.sources.map((source) => Number(source.startedAt.toFixed(2))),
    [0.05, 0.15],
  );
  assert.equal(player.describe(translate), 'received 0.2s, buffered 250ms');
  playerContext.currentTime = 0.2;
  assert.equal(player.describe(translate), 'received 0.2s, buffered 50ms');
  playerContext.currentTime = 1;
  assert.equal(player.describe(translate), 'received 0.2s, buffered 0ms');
  player.enqueue(TENTH_OF_A_SECOND);
  assert.equal(Number(playerContext.sources[2].startedAt.toFixed(2)), 1.05, 'after a gap the next chunk starts from now');
  player.enqueue(new Float32Array(0));
  assert.equal(playerContext.sources.length, 3, 'an empty chunk is skipped');
});

test('the analyser sits before the volume so the meter still moves when sound is muted', () => {
  installFakeAudio();
  const player = createPcmPlayer();
  const [context] = FakeAudioContext.instances;
  const [outputGain] = context.gains;
  assert.equal(player.analyser.fftSize, 1024);
  assert.deepEqual(player.analyser.connections, [outputGain]);
  assert.deepEqual(outputGain.connections, [context.destination]);
  player.enqueue(TENTH_OF_A_SECOND);
  assert.deepEqual(context.sources[0].connections, [player.analyser]);
  player.setMuted(true);
  assert.equal(outputGain.gain.value, 0);
  player.setMuted(false);
  assert.equal(outputGain.gain.value, 0.6);
});

test('an interruption stops what is queued, skips what already ended, and closing releases the context', () => {
  installFakeAudio();
  const player = createPcmPlayer();
  const [context] = FakeAudioContext.instances;
  player.enqueue(TENTH_OF_A_SECOND);
  player.enqueue(TENTH_OF_A_SECOND);
  context.sources[0].listeners.ended();
  player.flush();
  assert.deepEqual(
    context.sources.map((source) => source.stopped),
    [false, true],
  );
  player.enqueue(TENTH_OF_A_SECOND);
  assert.equal(context.sources[2].startedAt, 0.05, 'the queue starts over');
  player.resume();
  assert.equal(context.resumed, true);
  player.close();
  assert.equal(context.sources[2].stopped, true);
  assert.equal(context.closed, true);
});

test('a live track is watched through an analyser and can play through an audio element', () => {
  installFakeAudio();
  const context = new FakeAudioContext();
  const stream = { id: 'remote' };
  context.currentTime = 2;
  const monitor = createStreamMonitor(stream, { context, playThroughElement: true });
  const [source] = context.streamSources;
  assert.equal(source.stream, stream);
  assert.deepEqual(source.connections, [monitor.analyser]);
  assert.equal(monitor.analyser.fftSize, 1024);
  context.currentTime = 5.25;
  assert.equal(monitor.describe(translate), '3.3s');
  monitor.setMuted(true);
  monitor.close();
  assert.equal(source.disconnected, true);
  const silent = createStreamMonitor(stream, { context });
  silent.setMuted(true);
  silent.close();
  assert.equal(context.streamSources[1].disconnected, true);
});

test('a session wires pcm playback and live streams to the two waveforms and releases all of it at the end', () => {
  installFakeAudio();
  const modelWaveform = createFakeWaveform();
  const micWaveform = createFakeWaveform();
  const audio = createSessionAudio({ modelWaveform, micWaveform });
  audio.setMuted(true);
  audio.enqueuePcm(encodePcm16Base64(TENTH_OF_A_SECOND));
  audio.flush();
  audio.beginLive();
  audio.beginPcmPlayback();
  const [liveContext, playerContext] = FakeAudioContext.instances;
  assert.equal(audio.liveContext(), liveContext);
  assert.equal(liveContext.resumed, true);
  assert.equal(playerContext.resumed, true);
  assert.equal(playerContext.gains[0].gain.value, 0, 'a mute set before the session still applies');
  assert.equal(modelWaveform.source.analyser.fftSize, 1024);
  audio.enqueuePcm(encodePcm16Base64(TENTH_OF_A_SECOND));
  assert.equal(playerContext.sources.length, 1);
  assert.equal(playerContext.sources[0].buffer.length, 2400);
  audio.attachMicrophone({ id: 'mic' });
  assert.equal(liveContext.streamSources[0].stream.id, 'mic');
  assert.ok(micWaveform.source);
  audio.attachRemoteStream({ id: 'remote' });
  assert.equal(liveContext.streamSources[1].stream.id, 'remote');
  audio.end();
  assert.equal(modelWaveform.source, null);
  assert.equal(micWaveform.source, null);
  assert.ok(liveContext.closed && playerContext.closed);
  assert.ok(liveContext.streamSources.every((source) => source.disconnected));
  audio.enqueuePcm(encodePcm16Base64(TENTH_OF_A_SECOND));
  assert.equal(playerContext.sources.length, 1, 'nothing plays after the end');
});

test('microphone capture loads the worklet from the given address and sends downsampled chunks until stopped', async () => {
  installFakeAudio();
  const context = new FakeAudioContext();
  const chunks = [];
  const workletUrl = 'https://cdn.example.test/app/pcm-capture-worklet.js';
  const capture = await startPcmCapture({ id: 'mic' }, { context, workletUrl, targetRate: 16000, chunkMs: 10, onChunk: (chunk) => chunks.push(chunk) });
  assert.deepEqual(context.workletModules, [workletUrl]);
  const [source] = context.streamSources;
  const [node] = source.connections;
  const [silentSink] = node.connections;
  assert.equal(node.processorName, 'pcm-capture');
  assert.equal(silentSink.gain.value, 0, 'the microphone is never played back');
  assert.deepEqual(silentSink.connections, [context.destination]);
  node.port.onmessage({ data: new Float32Array(240).fill(0.5) });
  assert.equal(chunks.length, 0);
  node.port.onmessage({ data: new Float32Array(240).fill(0.5) });
  assert.equal(chunks.length, 1);
  const samples = decodePcm16Base64(chunks[0]);
  assert.equal(samples.length, 160);
  assert.ok(Math.abs(samples[0] - 0.5) < 0.001);
  capture.stop();
  assert.equal(node.port.onmessage, null);
  assert.ok(source.disconnected && node.disconnected && silentSink.disconnected);
});
