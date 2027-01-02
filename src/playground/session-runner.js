import { createMockTransportFor } from '../adapters/mock/index.js';
import { openMicrophone as openRealMicrophone } from '../audio/microphone.js';
import { systemClock } from '../lib/clock.js';
import { createMetrics } from '../lib/metrics.js';
import { newSessionId } from '../lib/new-id.js';
import { createSessionRecorder } from '../lib/session-record.js';
import { createSession } from '../lib/session.js';
import { createLiveTransport, liveAudioDelivery } from '../transports/index.js';

const ENDED_STATES = ['failed', 'closed'];
const RECORD_SAVE_GAP_MS = 5000;

export function createSessionRunner({
  sessionAudio,
  credentials,
  priceBook,
  usageStore = null,
  historyStore = null,
  workletUrl,
  demoContent,
  onEvent,
  onRaw,
  onCost,
  onEnd,
  openMicrophone = openRealMicrophone,
  clock = systemClock,
}) {
  const run = {
    session: null,
    transport: null,
    recorder: null,
    recordSavedAt: -Infinity,
    ledger: null,
    credentialAbort: null,
    unsubscribers: [],
    metrics: createMetrics(),
    cost: null,
    costParts: [],
    state: 'idle',
    soundMuted: false,
    micMuted: false,
    micHeld: false,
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

  function saveUsage() {
    run.ledger?.save({ parts: run.costParts, sessionSeconds: run.metrics.summary().sessionSeconds });
  }

  function sessionRecord() {
    if (run.recorder.isEmpty() && !run.costParts.length) return null;
    return run.recorder.finish({ summary: run.metrics.summary(), cost: run.cost, costParts: run.costParts });
  }

  function saveRecord() {
    const record = sessionRecord();
    if (record) historyStore?.add(record);
    run.recordSavedAt = clock.now();
    return record;
  }

  function end() {
    if (!run.session) return;
    const { session } = run;
    for (const unsubscribe of run.unsubscribers.splice(0)) unsubscribe();
    run.session = null;
    run.transport = null;
    run.credentialAbort.abort();
    session.close({ immediate: true });
    saveUsage();
    run.ledger = null;
    sessionAudio.end();
    sessionAudio.setMuted(run.soundMuted);
    const record = saveRecord();
    run.recorder = null;
    onEnd(record);
  }

  function receive(event) {
    const summary = run.metrics.record(event);
    run.recorder.recordEvent(event, summary);
    if (event.type === 'state') run.state = event.state;
    if (event.type === 'state' && event.state === 'closing') sessionAudio.setMuted(true);
    if (event.type === 'interrupted') sessionAudio.flush();
    if (event.type === 'error' && historyStore) saveRecord();
    onEvent(event, summary);
    if (event.type === 'state' && ENDED_STATES.includes(event.state)) end();
  }

  function start({ connectionMode, platformId, adapter, settings, tools = [], micSettings, usageIds = {} }) {
    run.metrics = createMetrics();
    run.cost = null;
    run.costParts = [];
    run.micMuted = false;
    run.micHeld = false;
    run.credentialAbort = new AbortController();
    run.recordSavedAt = -Infinity;
    const startedAt = new Date().toISOString();
    const sessionId = newSessionId(startedAt);
    run.ledger = connectionMode === 'live' ? (usageStore?.openSession({ sessionId, startedAt, platformId, adapterId: adapter.id, ...usageIds }) ?? null) : null;
    run.recorder = createSessionRecorder({ id: sessionId, startedAt, connectionMode, platformId, adapterId: adapter.id, settings, tools });
    run.transport = connectionMode === 'mock' ? demoTransport(adapter) : liveTransport({ platformId, adapter, settings, tools, micSettings });
    run.session = createSession({ adapter, settings, tools, transport: run.transport, priceBook, clock });
    run.unsubscribers = [
      run.session.on('event', receive),
      run.session.on('raw', (entry) => {
        run.recorder.recordRaw(entry);
        onRaw(entry);
      }),
      run.session.on('audio', ({ pcmBase64 }) => sessionAudio.enqueuePcm(pcmBase64)),
      run.session.on('cost', (cost) => {
        run.cost = cost;
        run.costParts = run.session.cost().parts;
        saveUsage();
        if (historyStore && clock.now() - run.recordSavedAt >= RECORD_SAVE_GAP_MS) saveRecord();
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

  const isMicrophoneClosed = () => run.micMuted || run.micHeld;

  function changeMicrophone(fields) {
    Object.assign(run, fields);
    if (run.state !== 'closing') run.transport?.setMicrophoneMuted?.(isMicrophoneClosed(), { keepsAwake: run.micHeld });
  }

  return {
    isActive: () => run.session !== null,
    state: () => run.state,
    summary: () => run.metrics.summary(),
    cost: () => run.cost,
    costParts: () => run.costParts,
    soundMuted: () => run.soundMuted,
    micMuted: isMicrophoneClosed,
    isMicrophoneHeld: () => run.micHeld,
    canMuteMicrophone: () => Boolean(run.transport?.setMicrophoneMuted),
    start,
    stop,
    sendText: (text) => run.session?.sendText(text) ?? false,
    recordApproval: (callId, approval) => run.recorder?.recordApproval(callId, approval),
    answerTool: (callId, answer) => run.session?.answerTool(callId, answer) ?? false,
    applySettings: (settings) => run.session.applySettings(settings),
    toggleSound,
    toggleMicrophone: () => changeMicrophone({ micMuted: !run.micMuted }),
    holdMicrophone: (isHeld) => changeMicrophone({ micHeld: isHeld }),
  };
}
