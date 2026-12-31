import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createComparisonLane } from '../src/playground/comparison-lane.js';
import { FakeAudioContext, installFakeAudio } from './helpers/fake-audio.js';
import { createManualClock } from './helpers/manual-clock.js';

installFakeAudio();
const LOUD = 0.5;
const turnOfEvents = () => new Promise((resolve) => setImmediate(resolve));

function laneWith({ takesText = true, hasMicrophone = true, saysGoodbye = false } = {}) {
  const clock = createManualClock();
  const audioContext = new FakeAudioContext();
  const seen = { starts: 0, typed: [], stops: [], costs: [], changes: 0, raws: [], logResets: 0 };
  const run = { state: 'idle', isActive: false, cost: null, costParts: [] };
  let on = null;

  function end() {
    if (!run.isActive) return;
    run.isActive = false;
    run.state = 'closed';
    on.sessionAudio.end();
    on.onEnd(null);
  }

  const lane = createComparisonLane({
    engine: { settings: {} },
    connectionMode: 'live',
    audioContext,
    clock,
    debug: {
      append: (entry) => seen.raws.push(entry),
      showSummary: () => {},
      reset: () => {
        seen.logResets += 1;
      },
    },
    onChange: () => {
      seen.changes += 1;
    },
    onCost: (cost) => seen.costs.push(cost),
    createRunner: (handlers) => {
      on = handlers;
      return {
        isActive: () => run.isActive,
        state: () => run.state,
        cost: () => run.cost,
        costParts: () => run.costParts,
        start: () => {
          seen.starts += 1;
          Object.assign(run, { isActive: true, state: 'connecting', cost: null, costParts: [] });
          on.sessionAudio.beginPcmPlayback();
          if (hasMicrophone) on.openMicrophone();
        },
        stop: (options) => {
          seen.stops.push(options);
          if (saysGoodbye && run.state === 'ready' && !options?.immediate) run.state = 'closing';
          else end();
        },
        sendText: (text) => {
          seen.typed.push(text);
          return takesText;
        },
      };
    },
  });

  return {
    lane,
    seen,
    clock,
    audioContext,
    end,
    fail: (message) => {
      on.onEvent({ type: 'error', message });
      end();
    },
    becomeReady: async () => {
      run.state = 'ready';
      on.onEvent({ type: 'state', state: 'ready' });
      await turnOfEvents();
    },
    spend: (cost, missing = []) => {
      Object.assign(run, { cost, costParts: [{ missing }] });
      on.onCost(cost);
    },
    hear: (event) => on.onEvent(event),
    log: (entry) => on.onRaw(entry),
    say: (text) => on.onEvent({ type: 'bot.final', turnId: 'answer', text }),
    sound: (ms) => {
      audioContext.outputLevel = LOUD;
      clock.advance(ms);
      audioContext.outputLevel = 0;
    },
  };
}

async function askAndAnswer(subject, question, words) {
  const asked = subject.lane.ask(question);
  await turnOfEvents();
  if (subject.lane.phase() === 'connecting') await subject.becomeReady();
  subject.clock.advance(500);
  subject.say(words);
  subject.sound(1000);
  subject.clock.advance(1500);
  return asked;
}

test('a typed question connects first, is answered, and the next one uses the same connection', async () => {
  const subject = laneWith();
  const first = await askAndAnswer(subject, { text: 'Is it open?' }, 'Yes.');
  assert.deepEqual({ ...first, delayMs: null }, { status: 'done', text: 'Yes.', heard: '', delayMs: null, sentAs: 'typed', error: '', isFresh: true });
  assert.ok(first.delayMs >= 500 && first.delayMs <= 540, `${first.delayMs}`);
  assert.equal(subject.lane.phase(), 'ready');
  const second = await askAndAnswer(subject, { text: 'Until when?' }, 'Ten.');
  assert.equal(second.isFresh, false);
  assert.deepEqual([subject.seen.starts, subject.seen.logResets], [1, 1], 'the events go on in one list');
  assert.deepEqual(subject.seen.typed, ['Is it open?', 'Until when?']);
});

test('a recorded question is played into the line, and the delay counts from its end', async () => {
  const subject = laneWith();
  const asked = subject.lane.ask({ text: 'Is it open?', clip: { duration: 2 } });
  await turnOfEvents();
  await subject.becomeReady();
  subject.clock.advance(2000);
  const played = subject.audioContext.sources.at(-1);
  assert.equal(played.buffer.duration, 2);
  played.listeners.ended();
  await turnOfEvents();
  subject.clock.advance(700);
  subject.say('Yes.');
  subject.sound(600);
  subject.clock.advance(1500);
  const result = await asked;
  assert.equal(result.sentAs, 'voice');
  assert.ok(result.delayMs >= 700 && result.delayMs <= 740, `${result.delayMs}`);
  assert.deepEqual(subject.seen.typed, []);
});

test('a recording is sent in writing when the connection has no microphone line', async () => {
  const subject = laneWith({ hasMicrophone: false });
  const result = await askAndAnswer(subject, { text: 'Is it open?', clip: { duration: 2 } }, 'Yes.');
  assert.equal(result.sentAs, 'typed');
  assert.deepEqual(subject.seen.typed, ['Is it open?']);
});

test('a connection that fails, is lost, takes too long or takes no text gives its reason', async () => {
  const refused = laneWith();
  const asked = refused.lane.ask({ text: 'Hello' });
  await turnOfEvents();
  refused.fail('wrong key');
  assert.deepEqual({ status: 'failed', error: 'wrong key' }, pick(await asked));

  const lost = laneWith();
  const halfway = lost.lane.ask({ text: 'Hello' });
  await turnOfEvents();
  await lost.becomeReady();
  lost.end();
  assert.deepEqual({ status: 'failed', error: 'error.connectionLost' }, pick(await halfway));
  assert.equal(lost.lane.phase(), 'idle');

  const slow = laneWith();
  const waiting = slow.lane.ask({ text: 'Hello' });
  await turnOfEvents();
  slow.clock.advance(30_000);
  assert.deepEqual({ status: 'failed', error: 'compare.connectTimeout' }, pick(await waiting));

  const deaf = laneWith({ takesText: false });
  const unheard = deaf.lane.ask({ text: 'Hello' });
  await turnOfEvents();
  await deaf.becomeReady();
  assert.deepEqual({ status: 'failed', error: 'conversation.textUnsupported' }, pick(await unheard));
});

function pick({ status, error }) {
  return { status, error };
}

test('no answer ends the connection, so that a late one cannot mix with the next question', async () => {
  const subject = laneWith();
  const asked = subject.lane.ask({ text: 'Hello' });
  await turnOfEvents();
  await subject.becomeReady();
  subject.clock.advance(31_000);
  assert.equal((await asked).status, 'silent');
  assert.equal(subject.lane.phase(), 'idle');
});

test('skipping before the answer begins ends the connection, also while it is being made', async () => {
  const connecting = laneWith();
  const first = connecting.lane.ask({ text: 'Hello' });
  await turnOfEvents();
  connecting.lane.skip();
  assert.equal((await first).status, 'skipped');
  assert.equal(connecting.lane.phase(), 'idle');

  const unanswered = laneWith();
  const second = unanswered.lane.ask({ text: 'Hello' });
  await turnOfEvents();
  await unanswered.becomeReady();
  unanswered.lane.skip();
  assert.equal((await second).status, 'skipped');
  assert.equal(unanswered.lane.phase(), 'idle');
});

test('skipping an answer that is being spoken mutes it, and the next question waits until it is over', async () => {
  const subject = laneWith();
  const asked = subject.lane.ask({ text: 'Tell me a story' });
  await turnOfEvents();
  await subject.becomeReady();
  subject.say('Once upon a time');
  subject.sound(500);
  subject.lane.skip();
  const skipped = await asked;
  assert.deepEqual([skipped.status, skipped.text], ['skipped', 'Once upon a time']);
  assert.equal(subject.audioContext.gains[0].gain.value, 0, 'the rest is not heard');
  const next = subject.lane.ask({ text: 'And now?' });
  await turnOfEvents();
  assert.deepEqual(subject.seen.typed, ['Tell me a story']);
  subject.clock.advance(1500);
  await turnOfEvents();
  assert.deepEqual(subject.seen.typed, ['Tell me a story', 'And now?']);
  assert.ok(subject.audioContext.gains[0].gain.value > 0, 'the next answer is heard again');
  subject.clock.advance(100);
  subject.say('The end.');
  subject.sound(500);
  subject.clock.advance(1500);
  assert.deepEqual([(await next).status, (await next).text], ['done', 'The end.']);
});

test('a skipped answer that never ends is cut, and the next question starts a new connection', async () => {
  const subject = laneWith();
  const asked = subject.lane.ask({ text: 'Tell me a story' });
  await turnOfEvents();
  await subject.becomeReady();
  subject.say('Once upon a time');
  subject.sound(500);
  subject.lane.skip();
  await asked;
  subject.audioContext.outputLevel = LOUD;
  const next = subject.lane.ask({ text: 'And now?' });
  await turnOfEvents();
  subject.clock.advance(15_000);
  subject.audioContext.outputLevel = 0;
  await turnOfEvents();
  assert.equal(subject.seen.starts, 2);
  subject.lane.end({ immediate: true });
  assert.equal((await next).isFresh, true);
});

test('the cost adds up over the connections of a lane, and stays partial once a price was missing', async () => {
  const subject = laneWith();
  const first = subject.lane.ask({ text: 'One' });
  await turnOfEvents();
  await subject.becomeReady();
  subject.spend(0.01);
  subject.spend(0.01, ['otherInputPerMillion']);
  subject.end();
  await first;
  const second = subject.lane.ask({ text: 'Two' });
  await turnOfEvents();
  await subject.becomeReady();
  subject.spend(0.02);
  subject.end();
  await second;
  assert.deepEqual(
    subject.seen.costs.map(({ dollars, isPartial }) => [Number(dollars.toFixed(2)), isPartial]),
    [
      [0.01, false],
      [0.01, true],
      [0.03, true],
    ],
  );
});

test('a connection that says goodbye is idle at once, and what it still reports is counted but not heard', async () => {
  const subject = laneWith({ saysGoodbye: true });
  const asked = subject.lane.ask({ text: 'Hello' });
  await turnOfEvents();
  await subject.becomeReady();
  subject.lane.skip();
  assert.equal((await asked).status, 'skipped');
  assert.deepEqual([subject.lane.phase(), subject.lane.isOpen()], ['idle', true]);
  subject.say('Too late');
  assert.equal(subject.clock.pendingCount(), 0, 'nobody listens to a late answer');
  subject.spend(0.02);
  subject.end();
  assert.deepEqual([subject.seen.costs.at(-1).dollars, subject.lane.isOpen()], [0.02, false]);
});

test('ending a connection twice does not cut its goodbye short, and the next question waits for it', async () => {
  const subject = laneWith({ saysGoodbye: true });
  const first = subject.lane.ask({ text: 'One' });
  await turnOfEvents();
  await subject.becomeReady();
  subject.lane.skip();
  subject.lane.end();
  await first;
  assert.deepEqual([subject.seen.stops.length, subject.lane.isOpen()], [1, true]);
  const second = subject.lane.ask({ text: 'Two' });
  await turnOfEvents();
  assert.deepEqual([subject.seen.starts, subject.lane.phase()], [1, 'connecting']);
  subject.spend(0.05);
  subject.end();
  await turnOfEvents();
  assert.equal(subject.seen.starts, 2);
  await subject.becomeReady();
  subject.say('Yes.');
  subject.clock.advance(3500);
  assert.equal((await second).status, 'done');
  subject.spend(0.01);
  assert.equal(subject.seen.costs.at(-1).dollars.toFixed(2), '0.06');
});

test('a question that waits for the goodbye of the last one can be skipped, and leaving cuts it', async () => {
  const subject = laneWith({ saysGoodbye: true });
  const first = subject.lane.ask({ text: 'One' });
  await turnOfEvents();
  await subject.becomeReady();
  subject.lane.skip();
  await first;
  const second = subject.lane.ask({ text: 'Two' });
  await turnOfEvents();
  subject.lane.skip();
  assert.equal((await second).status, 'skipped');
  assert.equal(subject.seen.starts, 1);
  subject.lane.end({ immediate: true });
  assert.equal(subject.lane.isOpen(), false);
});

test('a lane that was replaced writes nothing more into the events of its follower', async () => {
  const subject = laneWith({ saysGoodbye: true });
  await askAndAnswer(subject, { text: 'One' }, 'Yes.');
  subject.log('before');
  subject.lane.retire();
  subject.log('after');
  assert.deepEqual(subject.seen.raws, ['before']);
});

test('a problem on a connection that stays open is the reason of the missing answer, and is forgotten afterwards', async () => {
  const subject = laneWith();
  const refused = subject.lane.ask({ text: 'Hello' });
  await turnOfEvents();
  await subject.becomeReady();
  subject.hear({ type: 'error', message: 'quota' });
  subject.clock.advance(6000);
  assert.deepEqual(pick(await refused), { status: 'failed', error: 'quota' });

  const answered = laneWith();
  const first = answered.lane.ask({ text: 'One' });
  await turnOfEvents();
  await answered.becomeReady();
  answered.hear({ type: 'error', message: 'transcription' });
  answered.say('Yes.');
  answered.clock.advance(3500);
  assert.deepEqual(pick(await first), { status: 'done', error: '' });
  const second = answered.lane.ask({ text: 'Two' });
  await turnOfEvents();
  answered.end();
  assert.deepEqual(pick(await second), { status: 'failed', error: 'error.connectionLost' });
});

test('a model that speaks up between questions is not heard, and the next question waits for it', async () => {
  const subject = laneWith();
  await askAndAnswer(subject, { text: 'One' }, 'Yes.');
  const [{ gain }] = subject.audioContext.gains;
  assert.equal(gain.value, 0, 'a finished lane is muted');
  subject.say('Are you still there?');
  subject.sound(500);
  const next = subject.lane.ask({ text: 'Two' });
  await turnOfEvents();
  assert.deepEqual(subject.seen.typed, ['One']);
  subject.clock.advance(1500);
  await turnOfEvents();
  assert.deepEqual(subject.seen.typed, ['One', 'Two']);
  assert.ok(gain.value > 0);
  subject.say('Two it is.');
  subject.sound(500);
  subject.clock.advance(1500);
  assert.equal((await next).text, 'Two it is.');
});
