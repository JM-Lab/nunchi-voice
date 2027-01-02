export const ACCEPTED_KEY = 'browser-check-accepted-key-0123456789';
export const REFUSED_KEY = 'browser-check-refused-key-9876543210';
export const ISSUED_SECRETS = ['ek_browser_check_client_secret_0123', 'auth_tokens/browser-check-token-0123'];

function installFakeProviders(acceptedKey, clientSecret, geminiToken) {
  const OPENAI_ORIGIN = 'https://api.openai.com';
  const GEMINI_HOST = 'generativelanguage.googleapis.com';
  const addressOf = (target) => new URL(target, location.href);
  const GOODBYE_DELAY_MS = 900;
  const SOCKET_DELAY_MS = 20;
  const TONE_RATE = 24000;
  const TONE_HZ = 220;
  const ANSWER_MS = 1500;
  const QUIET_CHECKS = 2;
  const QUIET_CHECK_MS = 250;
  const REHEARSAL = {
    heard: 'Is anyone there?',
    answer: 'Yes, loud and clear.',
    typedAnswer: 'pong',
    longAnswer: 'For forty years the keeper climbed the winding stairs every single evening',
    toolAnswer: 'It is twenty-one degrees and the die shows a four.',
    earlyAnswer: 'I went on before every tool call was answered.',
  };
  const TOOLS_CALLED = [
    { name: 'get_sample_weather', args: { city: 'Seoul' } },
    { name: 'roll_dice', args: { count: 1 } },
  ];
  const REALTIME_USAGE = { input_token_details: { audio_tokens: 40, text_tokens: 20 }, output_token_details: { audio_tokens: 60, text_tokens: 12 } };
  const GEMINI_USAGE = { promptTokensDetails: [{ modality: 'AUDIO', tokenCount: 40 }], responseTokensDetails: [{ modality: 'AUDIO', tokenCount: 60 }] };
  const realFetch = window.fetch.bind(window);
  const RealWebSocket = window.WebSocket;
  const provider = {
    requests: [],
    received: [],
    sockets: [],
    liveSession: null,
    liveOffer: null,
    realtimeOffer: null,
    channel: null,
    peer: null,
    toneGain: null,
    microphoneArrived: false,
    channelClosed: false,
    networkDown: false,
    answersAlone: false,
    lines: null,
  };
  let answerCount = 0;
  let toolStage = 'none';
  let typedAnswer = REHEARSAL.typedAnswer;
  let openAnswer = null;
  let unansweredCalls = 0;
  window.fakeProvider = provider;

  const pause = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

  async function playedToTheEnd(cutMessages = []) {
    const answer = { cutMessages };
    openAnswer = answer;
    await pause(ANSWER_MS);
    if (openAnswer !== answer) return false;
    openAnswer = null;
    return true;
  }

  function cutOpenAnswer(deliver) {
    openAnswer?.cutMessages.forEach(deliver);
    openAnswer = null;
  }

  async function toneAnswer(opening, closing, cutMessages) {
    for (const message of opening) provider.send(message);
    provider.speak(true);
    if (!(await playedToTheEnd(cutMessages))) return;
    provider.speak(false);
    for (const message of closing) provider.send(message);
  }

  async function packetsHeard() {
    const stats = await provider.peer.getStats();
    return [...stats.values()].find((entry) => entry.type === 'inbound-rtp' && entry.kind === 'audio')?.packetsReceived ?? 0;
  }

  const functionCallItems = () =>
    TOOLS_CALLED.map(({ name, args }, index) => ({
      id: `fc_alone_${index}`,
      type: 'function_call',
      status: 'completed',
      call_id: `call_alone_${index}`,
      name,
      arguments: JSON.stringify(args),
    }));

  const realtimeLines = {
    deliver: (message) => provider.send(message),
    isTypedText: (message) => message.type === 'conversation.item.create' && message.item.type === 'message',
    isTypedRequest: (message) => message.type === 'response.create',
    isCut: (message) => message.type === 'output_audio_buffer.clear',
    refusal: {
      type: 'error',
      error: { code: 'conversation_already_has_active_response', message: 'Conversation already has an active response in progress' },
    },
    toolAnswersIn: (message) => (message.item?.type === 'function_call_output' ? 1 : 0),
    continuesAfterTools: (message) => message.type === 'response.create',
    callTools() {
      const response = { id: 'resp_tools', status: 'completed', output: [], usage: REALTIME_USAGE };
      provider.send({ type: 'response.created', response: { id: response.id, status: 'in_progress' } });
      functionCallItems().forEach((item, index) => provider.send({ type: 'response.output_item.done', response_id: response.id, output_index: index, item }));
      provider.send({ type: 'response.done', response });
    },
    audioHeard: packetsHeard,
    hear(words) {
      provider.send({ type: 'input_audio_buffer.speech_started', item_id: 'item_heard' });
      provider.send({ type: 'input_audio_buffer.speech_stopped', item_id: 'item_heard' });
      provider.send({
        type: 'conversation.item.input_audio_transcription.completed',
        item_id: 'item_heard',
        transcript: words,
        usage: { type: 'duration', seconds: 2 },
      });
    },
    answer(words) {
      answerCount += 1;
      const responseId = `resp_alone_${answerCount}`;
      const doneAs = (status) => ({ type: 'response.done', response: { id: responseId, status, usage: REALTIME_USAGE } });
      const madeToTheEnd = [
        { type: 'response.output_audio.done', response_id: responseId },
        { type: 'response.output_audio_transcript.done', response_id: responseId, transcript: words },
        doneAs('completed'),
      ];
      const isLong = words === REHEARSAL.longAnswer;
      return toneAnswer(
        [
          { type: 'response.created', response: { id: responseId, status: 'in_progress' } },
          { type: 'response.output_audio_transcript.delta', response_id: responseId, delta: words },
          { type: 'output_audio_buffer.started', response_id: responseId },
          ...(isLong ? [] : madeToTheEnd),
        ],
        [...(isLong ? madeToTheEnd : []), { type: 'output_audio_buffer.stopped', response_id: responseId }],
        [{ type: 'output_audio_buffer.cleared', response_id: responseId }, ...(isLong ? [doneAs('cancelled')] : [])],
      );
    },
  };

  const liveLines = {
    deliver: (message) => provider.send(message),
    isTypedText: (message) => message.type === 'session.thinking.append',
    isTypedRequest: (message) => message.type === 'session.thinking.append',
    toolAnswersIn: (message) => (message.type === 'response.item.create' ? 1 : 0),
    continuesAfterTools: (message) => message.type === 'response.create',
    callTools() {
      const delegation = { id: 'item_delegation_alone', target: 'responses', response_id: 'resp_tools' };
      const sendBackend = (event) => provider.send({ type: 'response.event', delegation_id: delegation.id, event });
      provider.send({ type: 'session.delegation.created', delegation });
      sendBackend({ type: 'response.created', response: { id: delegation.response_id, status: 'in_progress' } });
      functionCallItems().forEach((item, index) => sendBackend({ type: 'response.output_item.done', output_index: index, item }));
      const usage = { input_tokens: 400, input_tokens_details: { cached_tokens: 0 }, output_tokens: 20, total_tokens: 420 };
      sendBackend({ type: 'response.completed', response: { id: delegation.response_id, status: 'completed', output: [], usage } });
    },
    audioHeard: packetsHeard,
    hear: (words) => provider.send({ type: 'session.input_transcript.delta', delta: words, start_ms: 7400, end_ms: 7600 }),
    answer: (words) =>
      toneAnswer(
        [{ type: 'session.output_transcript.delta', delta: words, start_ms: 7400, end_ms: 7600 }],
        [{ type: 'session.usage.updated', usage: { active_seconds: 20, seconds: 20, paused_seconds: 0 }, context_window: { usage_ratio: 0.1 } }],
        [{ type: 'session.thinking.appended', start_ms: 7600, end_ms: 7800 }],
      ),
  };

  const geminiLines = {
    deliver: (message) => provider.socket().deliver(message),
    isTypedText: (message) => typeof message.realtimeInput?.text === 'string',
    isTypedRequest: (message) => typeof message.realtimeInput?.text === 'string',
    toolAnswersIn: (message) => message.toolResponse?.functionResponses.length ?? 0,
    continuesAfterTools: (message, unanswered) => Boolean(message.toolResponse) && unanswered === 0,
    callTools() {
      const functionCalls = TOOLS_CALLED.map(({ name, args }, index) => ({ id: `call_alone_${index}`, name, args }));
      provider.socket().deliver({ toolCall: { functionCalls } });
    },
    audioHeard: async () => provider.socket().micChunkBytes.length,
    hear: (words) => provider.socket().deliver({ serverContent: { inputTranscription: { text: words } } }),
    async answer(words) {
      provider.geminiVoice(ANSWER_MS);
      provider.socket().deliver({ serverContent: { outputTranscription: { text: words } } });
      if (!(await playedToTheEnd([{ serverContent: { interrupted: true } }, { serverContent: { turnComplete: true } }]))) return;
      provider.socket().deliver({ serverContent: { turnComplete: true } });
      provider.socket().deliver({ usageMetadata: GEMINI_USAGE });
    },
  };

  function continueAfterTools(message) {
    unansweredCalls -= provider.lines.toolAnswersIn(message);
    if (!provider.lines.continuesAfterTools(message, unansweredCalls)) return;
    toolStage = 'none';
    provider.lines.answer(unansweredCalls > 0 ? REHEARSAL.earlyAnswer : REHEARSAL.toolAnswer);
  }

  function answerTypedAlone(message) {
    if (!provider.answersAlone) return;
    const { lines } = provider;
    if (toolStage === 'called') {
      continueAfterTools(message);
      return;
    }
    if (lines.isTypedText(message) && JSON.stringify(message).includes('Use your tools')) toolStage = 'asked';
    if (lines.isTypedText(message)) typedAnswer = JSON.stringify(message).includes('tell a story') ? REHEARSAL.longAnswer : REHEARSAL.typedAnswer;
    if (lines.isCut?.(message)) cutOpenAnswer(lines.deliver);
    if (!lines.isTypedRequest(message)) return;
    if (lines.refusal && openAnswer) {
      lines.deliver(lines.refusal);
      return;
    }
    cutOpenAnswer(lines.deliver);
    if (toolStage === 'asked') {
      toolStage = 'called';
      unansweredCalls = TOOLS_CALLED.length;
      lines.callTools();
    } else lines.answer(typedAnswer);
  }

  async function silenceFollows() {
    let heard = await provider.lines.audioHeard();
    for (let i = 0; i < QUIET_CHECKS; i++) {
      await pause(QUIET_CHECK_MS);
      const heardNow = await provider.lines.audioHeard();
      if (heardNow === heard) return false;
      heard = heardNow;
    }
    return true;
  }

  window.addEventListener('scripted-microphone-spoke', async () => {
    if (!provider.answersAlone || !(await silenceFollows())) return;
    provider.lines.hear(REHEARSAL.heard);
    provider.lines.answer(REHEARSAL.answer);
  });

  const jsonResponse = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  const refusal = (status, message) => jsonResponse(status, { error: { message } });

  function gathered(peer) {
    if (peer.iceGatheringState === 'complete') return Promise.resolve();
    return new Promise((resolve) => {
      peer.addEventListener('icegatheringstatechange', () => {
        if (peer.iceGatheringState === 'complete') resolve();
      });
    });
  }

  function addModelVoice(peer) {
    const context = new AudioContext();
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    const output = context.createMediaStreamDestination();
    gain.gain.value = 0;
    oscillator.frequency.value = TONE_HZ;
    oscillator.connect(gain);
    gain.connect(output);
    oscillator.start();
    provider.toneGain = gain;
    for (const track of output.stream.getAudioTracks()) peer.addTrack(track, output.stream);
  }

  function followChannel(channel, greeting) {
    const greet = () => channel.send(JSON.stringify(greeting));
    provider.channel = channel;
    provider.channelClosed = false;
    channel.addEventListener('message', (event) => {
      const message = JSON.parse(event.data);
      provider.received.push(message);
      answerTypedAlone(message);
      if (message.type !== 'session.close') return;
      setTimeout(() => {
        if (!provider.channelClosed) provider.send({ type: 'session.closed', reason: 'close_requested', usage: { seconds: 20, paused_seconds: 0 } });
      }, GOODBYE_DELAY_MS);
    });
    channel.addEventListener('close', () => {
      provider.channelClosed = true;
    });
    if (channel.readyState === 'open') greet();
    else channel.addEventListener('open', greet);
  }

  async function answerOffer(offerSdp, greeting) {
    const peer = new RTCPeerConnection();
    provider.peer = peer;
    provider.microphoneArrived = false;
    addModelVoice(peer);
    peer.addEventListener('track', () => {
      provider.microphoneArrived = true;
    });
    peer.addEventListener('datachannel', (event) => followChannel(event.channel, greeting));
    await peer.setRemoteDescription({ type: 'offer', sdp: offerSdp });
    await peer.setLocalDescription(await peer.createAnswer());
    await gathered(peer);
    return peer.localDescription.sdp;
  }

  async function openLiveSession(body) {
    const request = JSON.parse(body);
    provider.lines = liveLines;
    provider.liveSession = request.session;
    provider.liveOffer = request.transport.sdp;
    const answerSdp = await answerOffer(request.transport.sdp, { type: 'session.started', session: { id: 'live_browser_check', ...request.session } });
    return jsonResponse(201, { id: 'live_browser_check', transport: { type: 'webrtc', sdp: answerSdp } });
  }

  async function openRealtimeCall(offerSdp) {
    provider.lines = realtimeLines;
    provider.realtimeOffer = offerSdp;
    const answerSdp = await answerOffer(offerSdp, { type: 'session.created', session: { id: 'sess_browser_check' } });
    return new Response(answerSdp, { status: 201, headers: { 'Content-Type': 'application/sdp' } });
  }

  function respond(path, key, body) {
    if (path === '/v1beta/auth_tokens')
      return key === acceptedKey ? jsonResponse(200, { name: geminiToken }) : refusal(400, 'API key not valid. Please pass a valid API key.');
    if (path === '/v1/realtime/client_secrets')
      return key === acceptedKey ? jsonResponse(200, { value: clientSecret }) : refusal(401, 'Incorrect API key provided.');
    if (path === '/v1/realtime/calls') return key === clientSecret ? openRealtimeCall(body) : refusal(401, 'Invalid client secret.');
    if (path === '/v1/live/sessions') return key === acceptedKey ? openLiveSession(body) : refusal(401, 'Incorrect API key provided.');
    return refusal(404, `no fake route for ${path}`);
  }

  window.fetch = async (input, init = {}) => {
    const address = String(input?.url ?? input);
    if (addressOf(address).origin !== OPENAI_ORIGIN && addressOf(address).host !== GEMINI_HOST) return realFetch(input, init);
    const headers = new Headers(init.headers);
    const key = headers.get('x-goog-api-key') ?? (headers.get('Authorization') ?? '').replace('Bearer ', '');
    const path = new URL(address).pathname;
    provider.requests.push({ path, contentType: headers.get('Content-Type') });
    if (provider.networkDown) throw new TypeError('Failed to fetch');
    return respond(path, key, init.body);
  };

  class FakeGeminiSocket {
    constructor(address) {
      this.url = address;
      this.binaryType = 'blob';
      this.listeners = {};
      this.sent = [];
      this.micChunkBytes = [];
      this.loudestMicSample = 0;
      this.micMimeTypes = new Set();
      this.closed = false;
      provider.lines = geminiLines;
      provider.sockets.push(this);
      setTimeout(() => this.fire('open', {}), SOCKET_DELAY_MS);
    }

    addEventListener(type, listener) {
      this.listeners[type] = listener;
    }

    fire(type, event) {
      if (!this.closed) this.listeners[type]?.(event);
    }

    send(data) {
      const message = JSON.parse(data);
      const chunk = message.realtimeInput?.audio;
      if (chunk) {
        const bytes = Uint8Array.from(atob(chunk.data), (character) => character.charCodeAt(0));
        this.micChunkBytes.push(bytes.length);
        this.loudestMicSample = new Int16Array(bytes.buffer).reduce((loudest, sample) => Math.max(loudest, Math.abs(sample)), this.loudestMicSample);
        this.micMimeTypes.add(chunk.mimeType);
        return;
      }
      this.sent.push(message);
      answerTypedAlone(message);
      if (message.setup) setTimeout(() => this.deliver({ setupComplete: {} }), SOCKET_DELAY_MS);
    }

    deliver(message) {
      this.fire('message', { data: new TextEncoder().encode(JSON.stringify(message)).buffer });
    }

    drop(code, reason) {
      this.fire('close', { code, reason });
    }

    close() {
      this.closed = true;
    }
  }

  window.WebSocket = function chooseSocket(address, protocols) {
    return addressOf(address).host === GEMINI_HOST ? new FakeGeminiSocket(address) : new RealWebSocket(address, protocols);
  };

  function tonePcmBase64(milliseconds) {
    const samples = new Int16Array(Math.round((TONE_RATE * milliseconds) / 1000));
    for (let i = 0; i < samples.length; i++) samples[i] = Math.round(12000 * Math.sin((2 * Math.PI * TONE_HZ * i) / TONE_RATE));
    const bytes = new Uint8Array(samples.buffer);
    let binary = '';
    for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
    return btoa(binary);
  }

  provider.send = (message) => provider.channel.send(JSON.stringify(message));
  provider.speak = (on) => {
    provider.toneGain.gain.value = on ? 0.5 : 0;
  };
  provider.socket = () => provider.sockets.at(-1);
  provider.geminiVoice = (milliseconds) =>
    provider.socket().deliver({
      serverContent: { modelTurn: { parts: [{ inlineData: { mimeType: `audio/pcm;rate=${TONE_RATE}`, data: tonePcmBase64(milliseconds) } }] } },
    });
  provider.receivedTypes = () => provider.received.map((message) => message.type);
}

export const FAKE_PROVIDERS_SCRIPT = `(${installFakeProviders.toString()})(${JSON.stringify(ACCEPTED_KEY)}, ${ISSUED_SECRETS.map((secret) => JSON.stringify(secret)).join(', ')});`;
