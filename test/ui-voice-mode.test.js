import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTranslator } from '../src/i18n/index.js';
import { createVoiceMode } from '../src/ui/voice-mode.js';
import { findByText, installFakeDom } from './helpers/fake-dom.js';

const dom = installFakeDom();
const translate = createTranslator('en');
const frames = [];

Object.assign(globalThis, {
  window: { devicePixelRatio: 2 },
  getComputedStyle: () => ({ color: 'rgb(21, 127, 82)' }),
  requestAnimationFrame: (callback) => frames.push(callback),
  cancelAnimationFrame: () => {},
});

function createSource(amplitude) {
  return {
    analyser: {
      fftSize: 256,
      getFloatTimeDomainData: (target) => {
        for (let i = 0; i < target.length; i++) target[i] = Math.sin(i / 4) * amplitude;
      },
    },
  };
}

function setup() {
  const calls = [];
  const container = dom.container('dialog');
  const voice = createVoiceMode(container, {
    translate,
    idFor: (name) => `test-${name}`,
    onLeave: () => calls.push('leave'),
    onEnd: () => calls.push('end'),
    onToggleMic: () => calls.push('mic'),
    onToggleCaptions: () => calls.push('captions'),
    onToolDecision: (callId, decision) => calls.push([callId, decision]),
  });
  const status = () => container.querySelector('.voice-status').textContent;
  const caption = container.querySelector('.voice-caption');
  const canvasCalls = () => container.querySelector('canvas').getContext('2d').calls;
  return { calls, container, voice, status, caption, canvasCalls };
}

test('the status says what is happening, from connecting to who is talking', () => {
  const { voice, status, container } = setup();
  const earlier = performance.now() - 10_000;
  voice.update({ sessionState: 'connecting', connectionMode: 'live' });
  assert.equal(status(), 'Connecting...');
  voice.update({ sessionState: 'ready' });
  assert.equal(status(), 'Listening');
  voice.update({ micAvailable: true, micMuted: true });
  assert.equal(status(), 'Microphone muted');
  voice.handle({ type: 'vad.start', turnId: 'user-1' });
  voice.drawFrame(earlier);
  assert.equal(status(), 'Hearing you');
  assert.equal(container.dataset.status, 'hearing');
  voice.handle({ type: 'vad.stop', turnId: 'user-1' });
  voice.modelChannel.attach(createSource(0.4));
  voice.drawFrame(earlier + 100);
  assert.equal(status(), 'Speaking');
  voice.modelChannel.detach();
  voice.drawFrame(earlier + 600);
  assert.equal(status(), 'Microphone muted', 'speaking ends a moment after the sound stops');
  voice.handle({ type: 'work.start' });
  assert.equal(status(), 'Thinking', 'a model still working after its turn says so');
  voice.handle({ type: 'work.end' });
  assert.equal(status(), 'Microphone muted');
  voice.handle({ type: 'work.start' });
  voice.update({ sessionState: 'failed' });
  assert.equal(status(), 'Connection failed');
  voice.update({ sessionState: 'ready', connectionMode: 'mock', micAvailable: false });
  assert.equal(status(), 'Sample conversation');
});

test('each frame draws the glow, the rings, the flame and a ripple when sound starts', () => {
  const { voice, canvasCalls } = setup();
  voice.update({ sessionState: 'ready' });
  voice.drawFrame(0);
  const quiet = canvasCalls().splice(0);
  assert.ok(quiet.includes('createRadialGradient') && quiet.includes('quadraticCurveTo') && quiet.includes('bezierCurveTo'));
  assert.equal(quiet.filter((name) => name === 'stroke').length, 9, 'a ring and a flame outline for the model and for you, and five mouth bars');
  assert.equal(quiet.includes('arc'), false, 'no ripple in silence');
  voice.micChannel.attach(createSource(0.5));
  voice.drawFrame(100);
  assert.equal(canvasCalls().filter((name) => name === 'arc').length, 1);
});

test('captions stay hidden until turned on, then follow the latest words', () => {
  const { voice, caption } = setup();
  voice.handle({ type: 'bot.partial', turnId: 'bot-1', delta: 'Sure. ' });
  assert.equal(caption.hidden, true);
  voice.update({ captions: true });
  assert.equal(caption.hidden, false);
  voice.handle({ type: 'bot.partial', turnId: 'bot-1', delta: 'There is a cafe.' });
  assert.equal(caption.textContent, 'Sure. There is a cafe.');
  assert.equal(caption.dataset.role, 'bot');
  voice.handle({ type: 'user.partial', turnId: 'user-2', delta: 'Is it' });
  assert.equal(caption.textContent, 'Is it');
  voice.handle({ type: 'user.final', turnId: 'user-2', text: 'Is it open late?' });
  assert.equal(caption.textContent, 'Is it open late?');
  assert.equal(caption.dataset.role, 'user');
  voice.handle({ type: 'bot.final', turnId: 'bot-3', text: null });
  assert.equal(caption.textContent, 'Is it open late?', 'a cancelled answer leaves the caption alone');
});

test('the buttons leave, end, mute and toggle captions, and the mic button only shows when there is a mic', () => {
  const { voice, container, calls } = setup();
  const button = (label) => findByText(container, 'button', label);
  voice.update({ micAvailable: false });
  assert.equal(button('Mute microphone').hidden, true);
  voice.update({ micAvailable: true, micMuted: false, captions: true });
  assert.equal(button('Mute microphone').hidden, false);
  assert.equal(button('Captions').getAttribute('aria-pressed'), 'true');
  button('Leave voice mode').dispatch('click');
  button('End the conversation').dispatch('click');
  button('Mute microphone').dispatch('click');
  button('Captions').dispatch('click');
  assert.deepEqual(calls, ['leave', 'end', 'mic', 'captions']);
  voice.update({ micMuted: true });
  assert.equal(button('Unmute microphone').dataset.muted, 'true');
  assert.equal(button('Unmute microphone').querySelector('svg').dataset.icon, 'micOff');
});

test('opening shows the screen as a modal and starts drawing, closing hides it and stops', () => {
  const { voice, container } = setup();
  assert.equal(voice.isOpen(), false);
  const framesBefore = frames.length;
  voice.open();
  assert.equal(container.open, true);
  assert.equal(voice.isOpen(), true);
  assert.equal(frames.length, framesBefore + 1);
  voice.open();
  assert.equal(frames.length, framesBefore + 1, 'opening twice does not draw twice');
  voice.close();
  assert.equal(container.open, false);
  assert.equal(voice.isOpen(), false);
  assert.equal(container.querySelector('h2').id, 'test-voice-title');
  assert.equal(container.getAttribute('aria-labelledby'), 'test-voice-title');
});

test('each drawn frame asks for the next one while the screen is open, and closing stops asking', () => {
  const { voice, status } = setup();
  voice.update({ sessionState: 'connecting', modelLine: 'Test model' });
  voice.open();
  const nextFrame = frames.at(-1);
  const framesBefore = frames.length;
  nextFrame(performance.now());
  assert.equal(frames.length, framesBefore + 1, 'the frame queues the one after it');
  assert.equal(status(), 'Connecting...');
  voice.close();
});

test('calls that need an OK are asked about in voice mode, one after the other', () => {
  const { voice, container, status, calls } = setup();
  const row = container.querySelector('.voice-ask');
  const call = (callId, waitingFor) => ({ callId, waitingFor, sourceLabel: 'Shop', toolName: `cancel_${callId}`, args: { order_id: '42' } });
  voice.update({ sessionState: 'ready', connectionMode: 'live' });
  assert.equal(row.hidden, true);
  voice.showToolCall(call('first', 'approval'));
  voice.showToolCall(call('second', 'approval'));
  assert.equal(status(), 'Waiting for your OK');
  assert.match(row.textContent, /Shop: cancel_first.*42/s);
  findByText(row, 'button', 'Allow once').dispatch('click');
  voice.showToolCall(call('first', null));
  assert.match(row.textContent, /cancel_second/);
  findByText(row, 'button', 'Decline').dispatch('click');
  voice.showToolCall(call('second', null));
  assert.equal(row.hidden, true);
  assert.equal(status(), 'Listening');
  assert.deepEqual(calls, [
    ['first', 'once'],
    ['second', 'deny'],
  ]);
});

test('a second press meant for one question does not answer the next one that takes its place', () => {
  const { voice, container, calls } = setup();
  const allow = (fields) => findByText(container.querySelector('.voice-ask'), 'button', 'Allow once').dispatch('click', fields);
  voice.showToolCall({ callId: 'first', waitingFor: 'approval', toolName: 'rename', args: {} });
  voice.showToolCall({ callId: 'second', waitingFor: 'approval', toolName: 'delete_all', args: {} });
  allow();
  voice.showToolCall({ callId: 'first', waitingFor: null });
  allow({ timeStamp: performance.now() + 100 });
  assert.deepEqual(calls, [['first', 'once']]);
  allow();
  assert.deepEqual(calls.at(-1), ['second', 'once']);
});
