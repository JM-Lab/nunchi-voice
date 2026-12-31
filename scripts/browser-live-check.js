import { ACCEPTED_KEY, FAKE_PROVIDERS_SCRIPT, ISSUED_SECRETS, REFUSED_KEY } from './browser-fake-providers.js';
import { SCRIPTED_RECOGNITION, SPOKEN_WORDS } from './browser-fake-recognition.js';
import { openPage } from './chrome.js';
import {
  AUDIBLE_DECIBELS,
  EVERYTHING_KEPT,
  NOTES,
  SAVED_RECORDS,
  SAVED_USAGE,
  SESSION_IDLE,
  chooseModel,
  click,
  count,
  lastText,
  loudest,
  sendTyped,
  setField,
  startWithKey,
  stateIs,
  textOf,
} from './playground-page.js';

const DESKTOP = { width: 1440, height: 900 };
const LAPTOP = { width: 1024, height: 768 };
const PHONE = { width: 390, height: 800, mobile: true, scale: 2 };
const COMMON_PROMPT = 'Answer in one short sentence.';
const MIC_CHUNK_BYTES = { atLeast: 3200, atMost: 3400 };
const SECRETS = [ACCEPTED_KEY, REFUSED_KEY, ...ISSUED_SECRETS];
const REPLY_DELAY_TAG = '.bubble.bot .tag:not(.warn)';
const COST_IN_VIEW = `(() => {
  const box = inApp('[part="session-cost"]').getBoundingClientRect();
  return box.width > 0 && box.left >= 0 && box.right <= window.innerWidth && box.top >= 0 && box.bottom <= window.innerHeight;
})()`;
const GOODBYES_HEARD = "fakeProvider.receivedTypes().filter((type) => type === 'session.close').length";

async function checkNoSecretsKept(page, expect) {
  const kept = await page.evaluate(EVERYTHING_KEPT);
  const found = SECRETS.filter((secret) => kept.includes(secret));
  expect(found.length === 0, `a key or token was kept in storage, the log or the conversation (${found.length})`);
}

const USAGE_NOTICES = 'window.usageNotices';
const LISTEN_FROM_ANOTHER_DOCUMENT = `(async () => {
  const frame = document.createElement('iframe');
  frame.hidden = true;
  document.body.append(frame);
  ${USAGE_NOTICES} = 0;
  window.usageChannel = new frame.contentWindow.BroadcastChannel('nunchi-voice-usage');
  window.usageChannel.onmessage = () => { ${USAGE_NOTICES} += 1; };
})()`;

async function checkUsageKept(page, expect) {
  await page.waitFor(`${USAGE_NOTICES} > 0`, { timeoutMs: 3000 }).catch(() => expect(false, 'another document was not told that the usage changed'));
  const [row, ...others] = await page.evaluate(SAVED_USAGE);
  expect(others.length === 0 && row?.dollars > 0 && row.usage.seconds === 30, `the running session is not in the usage ledger once: ${JSON.stringify(row)}`);
  expect(
    (await page.evaluate(textOf('[part="session-cost"]'))).endsWith(`$${row?.dollars.toFixed(4)}`),
    'the cost beside the model is not the one in the ledger',
  );
  return row;
}

async function realtimeOverWebRtc(page, expect) {
  await page.evaluate(chooseModel('openai', 'gpt-realtime-2.1'));
  await startWithKey(page, ACCEPTED_KEY);
  await page.waitFor(stateIs('ready'));
  const paths = await page.evaluate('fakeProvider.requests.map((request) => request.path)');
  expect(paths.join(' ') === '/v1/realtime/client_secrets /v1/realtime/calls', `unexpected requests: ${paths.join(' ')}`);
  expect(await page.evaluate("fakeProvider.requests[1].contentType === 'application/sdp'"), 'the offer was not sent as sdp');
  expect(
    await page.evaluate("fakeProvider.realtimeOffer.includes('m=audio') && fakeProvider.realtimeOffer.includes('m=application')"),
    'the offer has no audio line or no data channel',
  );
  await page.waitFor('fakeProvider.microphoneArrived', { timeoutMs: 10000 }).catch(() => expect(false, 'the microphone track never reached the provider'));
  expect((await loudest(page, 'mic-wave')) > AUDIBLE_DECIBELS, 'the microphone meter never moved');

  await page.evaluate(`(() => {
    fakeProvider.send({ type: 'input_audio_buffer.speech_started', item_id: 'item_1' });
    fakeProvider.send({ type: 'input_audio_buffer.speech_stopped', item_id: 'item_1' });
    fakeProvider.send({ type: 'response.output_audio_transcript.delta', response_id: 'resp_1', delta: 'Three o clock.' });
    fakeProvider.send({ type: 'output_audio_buffer.started', response_id: 'resp_1' });
    fakeProvider.send({ type: 'conversation.item.input_audio_transcription.completed', item_id: 'item_1', transcript: 'What time is it?' });
    fakeProvider.send({ type: 'response.output_audio.done', response_id: 'resp_1' });
    fakeProvider.send({ type: 'response.output_audio_transcript.done', response_id: 'resp_1', transcript: 'Three o clock.' });
    fakeProvider.speak(true);
  })()`);
  await page.waitFor(`${count('.bubble.bot:not(.partial)')} >= 1`);
  expect((await page.evaluate(lastText('.bubble.user .text'))) === 'What time is it?', 'the spoken words did not reach the conversation');
  expect((await page.evaluate(lastText('.bubble.bot .text'))) === 'Three o clock.', 'the answer did not reach the conversation');
  expect((await loudest(page, 'model-wave')) > AUDIBLE_DECIBELS, 'the remote audio track never moved the model meter');
  expect((await page.evaluate(count(REPLY_DELAY_TAG))) === 1, 'the reply delay is not shown beside the answer');
  await page.evaluate(`(() => {
    fakeProvider.speak(false);
    fakeProvider.send({ type: 'output_audio_buffer.stopped', response_id: 'resp_1' });
  })()`);

  await page.evaluate(sendTyped('Tell me a joke'));
  await page.waitFor("fakeProvider.receivedTypes().includes('response.create')");
  expect(
    (await page.evaluate("fakeProvider.received.find((message) => message.type === 'conversation.item.create').item.content[0].text")) === 'Tell me a joke',
    'typed text did not arrive as a user message',
  );
  await page.evaluate(setField('field-instructions', COMMON_PROMPT, 'input'));
  await page.evaluate("inApp('.apply-row button').click()");
  await page.waitFor("fakeProvider.receivedTypes().includes('session.update')");
  expect(
    (await page.evaluate("fakeProvider.received.find((message) => message.type === 'session.update').session.instructions")) === COMMON_PROMPT,
    'the live update did not carry the new prompt',
  );

  await page.evaluate(click('session-toggle'));
  await page.waitFor(stateIs('closed'));
  await page.waitFor('fakeProvider.channelClosed', { timeoutMs: 10000 }).catch(() => expect(false, 'stopping did not close the connection to the provider'));
  const records = await page.evaluate(SAVED_RECORDS);
  expect(records.length === 1 && records[0].connectionMode === 'live', 'the live session was not saved as one record');
  await checkNoSecretsKept(page, expect);
}

async function gptLiveOverWebRtc(page, expect) {
  await page.evaluate(setField('preset', 'default.quick', 'change'));
  await page.evaluate(setField('field-instructions', COMMON_PROMPT, 'input'));
  await page.evaluate(chooseModel('openai', 'gpt-live-1.2'));
  await page.evaluate(LISTEN_FROM_ANOTHER_DOCUMENT);
  await startWithKey(page, ACCEPTED_KEY);
  await page.waitFor(stateIs('ready'));
  expect(await page.evaluate("fakeProvider.liveOffer.includes('a=candidate')"), 'the offer was sent before the browser had gathered its network paths');
  expect((await page.evaluate('fakeProvider.liveSession.instructions')) === COMMON_PROMPT, 'the common prompt did not follow the switch of engine');
  expect((await page.evaluate('fakeProvider.liveSession.speech_eagerness')) === 'high', 'the preset did not reach this engine');
  await page.waitFor('fakeProvider.microphoneArrived', { timeoutMs: 10000 }).catch(() => expect(false, 'the microphone track never reached the provider'));

  await page.evaluate(`(() => {
    fakeProvider.send({ type: 'session.input_transcript.delta', delta: 'Is the store open', start_ms: 1600, end_ms: 1800 });
    fakeProvider.send({ type: 'session.output_transcript.delta', delta: 'Yes, until nine.', start_ms: 1800, end_ms: 2000 });
    fakeProvider.send({ type: 'session.input_transcript.delta', delta: '?', start_ms: 2000, end_ms: 2200 });
    fakeProvider.send({ type: 'session.usage.updated', usage: { active_seconds: 30, seconds: 30, paused_seconds: 0 }, context_window: { usage_ratio: 0.25 } });
  })()`);
  await page.waitFor(`${count('.bubble.bot')} >= 1`);
  const firstRow = await checkUsageKept(page, expect);
  expect((await page.evaluate(lastText('.bubble.user .text'))) === 'Is the store open?', 'words written down after the answer began did not join the sentence');
  expect((await page.evaluate(lastText('.bubble.bot .text'))) === 'Yes, until nine.', 'the transcript pieces did not build an answer');
  expect((await page.evaluate(count(REPLY_DELAY_TAG))) === 0, 'a reply delay is shown though the provider never said when the caller stopped');
  await page.evaluate(sendTyped('What is nunchi?'));
  await page.waitFor("fakeProvider.receivedTypes().includes('session.thinking.append')");

  await page.evaluate(click('session-toggle'));
  await page.waitFor(stateIs('closing'), { timeoutMs: 3000 }).catch(() => expect(false, 'stopping did not show the ending state'));
  await page.waitFor(stateIs('closed'));
  expect(await page.evaluate("fakeProvider.receivedTypes().includes('session.close')"), 'stopping did not ask the provider to close the session');

  await page.evaluate(click('session-toggle'));
  await page.waitFor(stateIs('ready'));
  await page.evaluate("fakeProvider.send({ type: 'session.closed', reason: 'expired', usage: { seconds: 5 } })");
  await page.waitFor(stateIs('closed'));
  expect(await page.evaluate(SESSION_IDLE), 'a session the provider ended left the stop button on');
  expect(
    (await page.evaluate(NOTES)).some((note) => note.includes('time limit')),
    'the reason the provider ended the session is not shown',
  );

  await page.evaluate(click('session-toggle'));
  await page.waitFor(stateIs('ready'));
  await page.evaluate("window.dispatchEvent(new Event('pagehide'))");
  await page.waitFor(stateIs('closed'));
  await page
    .waitFor(`${GOODBYES_HEARD} === 2`, { timeoutMs: 3000 })
    .catch(() => expect(false, 'leaving the page did not ask the provider to close the session'));
  const usageRows = await page.evaluate(SAVED_USAGE);
  expect(
    usageRows[0]?.id === firstRow?.id && new Set(usageRows.map(({ sessionId }) => sessionId)).size === usageRows.length,
    'the ledger mixes up the sessions',
  );
  await checkNoSecretsKept(page, expect);
}

async function geminiOverWebSocket(page, expect) {
  await startWithKey(page, ACCEPTED_KEY);
  await page.waitFor(stateIs('ready'));
  expect(
    await page.evaluate("fakeProvider.socket().url.includes('access_token=') && !fakeProvider.socket().url.includes('key=')"),
    'the socket address does not carry a token alone',
  );
  await page
    .waitFor('fakeProvider.socket().micChunkBytes.length >= 5', { timeoutMs: 10000 })
    .catch(() => expect(false, 'the microphone worklet sent no sound'));
  const chunkSizes = await page.evaluate('fakeProvider.socket().micChunkBytes');
  const aboutTenthOfSecond = (bytes) => bytes % 2 === 0 && bytes >= MIC_CHUNK_BYTES.atLeast && bytes <= MIC_CHUNK_BYTES.atMost;
  expect(chunkSizes.every(aboutTenthOfSecond), `a microphone chunk is not about 100 ms of 16 kHz 16-bit sound: ${[...new Set(chunkSizes)].join(', ')} bytes`);
  expect(await page.evaluate("[...fakeProvider.socket().micMimeTypes].join() === 'audio/pcm;rate=16000'"), 'the microphone chunks have the wrong type');

  await page.evaluate(`(() => {
    const socket = fakeProvider.socket();
    socket.deliver({ serverContent: { inputTranscription: { text: 'Hello' } } });
    fakeProvider.geminiVoice(2500);
    socket.deliver({ serverContent: { outputTranscription: { text: 'Hi there.' } } });
  })()`);
  await page.waitFor(`${count('.bubble.bot')} >= 1`);
  expect((await loudest(page, 'model-wave')) > AUDIBLE_DECIBELS, 'the pcm answer never moved the model meter');
  await page.evaluate(`fakeProvider.socket().deliver({
    serverContent: { turnComplete: true },
    usageMetadata: { promptTokensDetails: [{ modality: 'AUDIO', tokenCount: 1000 }], responseTokensDetails: [{ modality: 'AUDIO', tokenCount: 500 }] },
  })`);
  await page.waitFor(COST_IN_VIEW, { timeoutMs: 3000 }).catch(() => expect(false, 'the running cost is not in view beside the model on a phone'));

  await page.evaluate(`(() => {
    const socket = fakeProvider.socket();
    socket.deliver({ sessionResumptionUpdate: { resumable: true, newHandle: 'browser-check-handle' } });
    socket.deliver({ goAway: { timeLeft: '50s' } });
  })()`);
  await page.waitFor('fakeProvider.sockets.length === 2');
  await page.waitFor(stateIs('ready'));
  expect(
    (await page.evaluate('fakeProvider.socket().sent[0].setup.sessionResumption.handle')) === 'browser-check-handle',
    'the new socket did not resume from the last handle',
  );
  await page
    .waitFor('fakeProvider.socket().micChunkBytes.length >= 3', { timeoutMs: 10000 })
    .catch(() => expect(false, 'the microphone did not carry on after the reconnect'));
  expect((await page.evaluate(count('.bubble'))) >= 2, 'the conversation was lost in the reconnect');

  await page.evaluate("fakeProvider.socket().drop(1008, 'Session closed due to inactivity.')");
  await page.waitFor(stateIs('closed'));
  expect(await page.evaluate(SESSION_IDLE), 'an idle close left the stop button on');
  expect((await page.evaluate(NOTES)).length === 1, 'an idle close is not explained once');
  expect((await page.evaluate(SAVED_RECORDS)).length === 1, 'the reconnect split one session into several records');
  await checkNoSecretsKept(page, expect);
}

async function failuresAreReadable(page, expect) {
  await page.evaluate(chooseModel('openai', 'gpt-realtime-2.1'));
  await startWithKey(page, REFUSED_KEY);
  await page.waitFor(stateIs('failed'));
  expect(await page.evaluate(SESSION_IDLE), 'a refused key left the stop button on');
  expect(
    (await page.evaluate(NOTES)).some((note) => note.includes('HTTP 401')),
    'a refused key is not explained',
  );

  await page.evaluate('fakeProvider.networkDown = true');
  await page.evaluate(chooseModel('openai', 'gpt-live-1.2'));
  await page.evaluate(click('session-toggle'));
  await page.waitFor(stateIs('failed'));
  expect(
    (await page.evaluate(NOTES)).some((note) => note.includes('could not reach')),
    'a request the browser cannot make is shown in the browser words only',
  );
  await page.evaluate('fakeProvider.networkDown = false');

  const requestsBefore = await page.evaluate('fakeProvider.requests.length');
  await page.evaluate("navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('Permission denied', 'NotAllowedError'))");
  await page.evaluate(click('session-toggle'));
  await page.waitFor(stateIs('failed'));
  expect(
    (await page.evaluate(NOTES)).some((note) => note.includes('Microphone access was not allowed')),
    'a refused microphone is not explained',
  );
  expect((await page.evaluate('fakeProvider.requests.length')) === requestsBefore, 'the key was sent before the microphone was allowed');
  expect(await page.evaluate(SESSION_IDLE), 'a refused microphone left the stop button on');
  await checkNoSecretsKept(page, expect);
}

const SESSION_TRACK_IS_ON = 'openedStreams[0].getAudioTracks()[0].enabled';

async function speakingIntoTheMessageBox(page, expect) {
  await page.evaluate(`(() => {
    window.openedStreams = [];
    const open = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async (constraints) => {
      openedStreams.push(await open(constraints));
      return openedStreams.at(-1);
    };
  })()`);
  await page.evaluate(chooseModel('openai', 'gpt-realtime-2.1'));
  await startWithKey(page, ACCEPTED_KEY);
  await page.waitFor(stateIs('ready'));
  await page.evaluate(click('dictate'));
  await page.waitFor("inApp('[part=\"dictate\"]').dataset.muted === 'true'");
  expect(!(await page.evaluate(SESSION_TRACK_IS_ON)), 'the model still hears what is said into the message box');
  expect(await page.evaluate('inApp(\'[part="mic-toggle"]\').disabled'), 'the microphone of the session could be opened while speaking into the box');
  expect(await page.evaluate('document.documentElement.scrollWidth <= innerWidth'), 'speaking into the box made the page wider than the screen');
  await page.evaluate(click('dictate'));
  await page.waitFor("inApp('[part=\"dictate\"]').dataset.muted === 'false'");
  expect((await page.evaluate("inApp('.composer input').value")) === SPOKEN_WORDS, 'the spoken words are not in the message box');
  expect(await page.evaluate(SESSION_TRACK_IS_ON), 'the model does not hear again afterwards');
  expect(await page.evaluate("openedStreams[1].getAudioTracks()[0].readyState === 'ended'"), 'the microphone of the message box stayed open');
  expect(!(await page.evaluate("fakeProvider.receivedTypes().includes('response.create')")), 'the words were sent without being asked');
  await page.evaluate("inApp('.composer').requestSubmit()");
  await page.waitFor("fakeProvider.receivedTypes().includes('response.create')");
  expect(
    (await page.evaluate("fakeProvider.received.find((message) => message.type === 'conversation.item.create').item.content[0].text")) === SPOKEN_WORDS,
    'the spoken words did not arrive as a typed message',
  );
  await page.evaluate(click('session-toggle'));
  await page.waitFor(stateIs('closed'));
  await checkNoSecretsKept(page, expect);
}

const LIVE_SCENARIOS = [
  { name: 'realtime over real webrtc', viewport: DESKTOP, language: 'en', run: realtimeOverWebRtc },
  { name: 'gpt-live over real webrtc', viewport: LAPTOP, language: 'en', run: gptLiveOverWebRtc },
  { name: 'gemini over a socket with the real microphone worklet', viewport: PHONE, language: 'en', run: geminiOverWebSocket },
  { name: 'speaking into the message box', viewport: PHONE, language: 'ko', run: speakingIntoTheMessageBox },
  { name: 'live failures', viewport: DESKTOP, language: 'en', run: failuresAreReadable },
];

async function runLiveScenario(scenario, baseUrl) {
  const failures = [];
  const expect = (condition, message) => {
    if (!condition) failures.push(`${scenario.name}: ${message}`);
  };
  const page = await openPage({ ...scenario.viewport, fakeMicrophone: true, initScript: `${FAKE_PROVIDERS_SCRIPT}${SCRIPTED_RECOGNITION}` });
  try {
    await page.goto(`${baseUrl}?lang=${scenario.language}`);
    await scenario.run(page, expect);
    expect(page.problems.length === 0, `console problems: ${page.problems.join(' | ')}`);
  } catch (error) {
    failures.push(`${scenario.name}: ${error.message}`);
  } finally {
    await page.close();
  }
  return failures;
}

export const LIVE_SCENARIO_COUNT = LIVE_SCENARIOS.length;

export async function runLiveScenarios(baseUrl) {
  return (await Promise.all(LIVE_SCENARIOS.map((scenario) => runLiveScenario(scenario, baseUrl)))).flat();
}
