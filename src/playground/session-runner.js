import { createMockTransportFor } from '../adapters/mock/index.js';
import { openMicrophone } from '../audio/microphone.js';
import { systemClock } from '../lib/clock.js';
import { createMetrics } from '../lib/metrics.js';
import { createSessionRecorder } from '../lib/session-record.js';
import { createSession } from '../lib/session.js';
import { createLiveTransport, liveAudioDelivery } from '../transports/index.js';

const ENDED_STATES = ['failed', 'closed'];

export function createSessionRunner({ sessionAudio, credentials, pricesFor, workletUrl, demoContent, onEvent, onRaw, onCost, onEnd, clock = systemClock }) {
  const run = {
    session: null,
    transport: null,
    recorder: null,
    credentialAbort: null,
    unsubscribers: [],
    metrics: createMetrics(),
    cost: null,
    state: 'idle',
    soundMuted: false,
    micMuted: false,
  };

  function demoTransport(adapter) {
    sessionAudio.beginPcmPlayback();
    return createMockTransportFor(adapter, demoContent(), clock);
  }

  function liveTransport({ platformId, adapter, settings, tools, micSettings }) {
    sessionAudio.beginLive();
    if (liveAudioDelivery(adapter) === 'pcm') sessionAudio.beginPcmPlayback();
    return createLiveTransport(adapter, {
      getCredential: () => credentials.resolve({ platformId, adapter, settings, tools, signal: run.credentialAbort.signal }),
      audioContext: sessionAudio.liveContext(),
      workletUrl,
      openMicrophone: () => openMicrophone(micSettings),
      onMicrophone: (stream) => sessionAudio.attachMicrophone(stream),
      onRemoteStream: (stream) => sessionAudio.attachRemoteStream(stream),
    });
  }

  function end() {
    if (!run.session) return;
    const { session, recorder } = run;
    for (const unsubscribe of run.unsubscribers.splice(0)) unsubscribe();
    run.session = null;
    run.transport = null;
    run.recorder = null;
    run.credentialAbort.abort();
    session.close({ immediate: true });
    sessionAudio.end();
    sessionAudio.setMuted(run.soundMuted);
    onEnd(recorder.isEmpty() ? null : recorder.finish({ summary: run.metrics.summary(), cost: run.cost }));
  }

  function receive(event) {
    const summary = run.metrics.record(event);
    run.recorder.recordEvent(event, summary);
    if (event.type === 'state') run.state = event.state;
    if (event.type === 'state' && event.state === 'closing') sessionAudio.setMuted(true);
    if (event.type === 'interrupted') sessionAudio.flush();
    onEvent(event, summary);
    if (event.type === 'state' && ENDED_STATES.includes(event.state)) end();
  }

  function start({ connectionMode, platformId, adapter, settings, tools = [], micSettings }) {
    run.metrics = createMetrics();
    run.cost = null;
    run.micMuted = false;
    run.credentialAbort = new AbortController();
    run.recorder = createSessionRecorder({ startedAt: new Date().toISOString(), connectionMode, platformId, adapterId: adapter.id, settings, tools });
    run.transport = connectionMode === 'mock' ? demoTransport(adapter) : liveTransport({ platformId, adapter, settings, tools, micSettings });
    run.session = createSession({ adapter, settings, tools, transport: run.transport, prices: pricesFor(settings.model), clock });
    run.unsubscribers = [
      run.session.on('event', receive),
      run.session.on('raw', (entry) => {
        run.recorder.recordRaw(entry);
        onRaw(entry);
      }),
      run.session.on('audio', ({ pcmBase64 }) => sessionAudio.enqueuePcm(pcmBase64)),
      run.session.on('cost', (cost) => {
        run.cost = cost;
        onCost(cost);
      }),
    ];
    run.session.start();
  }

  function stop({ immediate = false } = {}) {
    if (!run.session) return;
    run.credentialAbort.abort();
    run.session.close({ immediate });
  }

  function toggleSound() {
    run.soundMuted = !run.soundMuted;
    sessionAudio.setMuted(run.soundMuted);
  }

  function toggleMicrophone() {
    run.micMuted = !run.micMuted;
    run.transport?.setMicrophoneMuted?.(run.micMuted);
  }

  return {
    isActive: () => run.session !== null,
    state: () => run.state,
    summary: () => run.metrics.summary(),
    cost: () => run.cost,
    soundMuted: () => run.soundMuted,
    micMuted: () => run.micMuted,
    canMuteMicrophone: () => Boolean(run.transport?.setMicrophoneMuted),
    start,
    stop,
    sendText: (text) => run.session?.sendText(text) ?? false,
    recordApproval: (callId, approval) => run.recorder?.recordApproval(callId, approval),
    answerTool: (callId, answer) => run.session?.answerTool(callId, answer) ?? false,
    applySettings: (settings) => run.session.applySettings(settings),
    toggleSound,
    toggleMicrophone,
  };
}
