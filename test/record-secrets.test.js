import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRecordSecrets, withoutRecordSecrets } from '../src/lib/record-secrets.js';
import { createSessionRecorder } from '../src/lib/session-record.js';
import { createSession } from '../src/lib/session.js';

const SUMMARY = { sessionSeconds: 1, latencyByTurn: {} };

test('a kept record hides values under secret names, wherever they turn up again', () => {
  const recorder = createSessionRecorder({ startedAt: '2026-01-01T00:00:00Z', connectionMode: 'live', platformId: 'openai', adapterId: 'x', settings: {} });
  recorder.recordEvent({ type: 'tool.call', callId: '1', name: 'sign_in', args: { user: 'kim', password: 'hunter2-secret' } });
  recorder.recordEvent({ type: 'tool.result', callId: '1', output: '{"accessToken":"tok-998877","max_tokens":5}', durationMs: 3 });
  recorder.recordRaw({ direction: 'server', at: 1, message: { type: 'response.function_call_arguments.delta', delta: '{"password":"hunt' } });
  recorder.recordRaw({ direction: 'server', at: 2, message: { item: { arguments: '{"password":"hunter2-secret"}' } } });
  recorder.recordEvent({ type: 'bot.final', turnId: 't', text: 'Your token is tok-998877.' });
  const record = recorder.finish({ summary: SUMMARY, cost: null });
  const kept = JSON.stringify(record);
  assert.equal(kept.includes('hunter2-secret'), false);
  assert.equal(kept.includes('tok-998877'), false);
  assert.equal(kept.includes('hunt'), false, 'a piece of streamed arguments is hidden too');
  assert.match(record.turns[0].args, /"user":"kim"/);
  assert.match(record.turns[0].output, /"max_tokens":5/, 'a count of tokens is not a secret');
});

test('the event log never carries a secret value, not even before the record is kept', () => {
  const logged = [];
  let deliver = null;
  const transport = {
    open: (request, handlers) => {
      deliver = handlers.onMessage;
    },
    send: () => {},
    close: () => {},
  };
  const adapter = { id: 'x', openRequest: () => ({}), createState: () => ({}), normalize: () => [] };
  const session = createSession({ adapter, settings: {}, transport });
  session.on('raw', (entry) => logged.push(entry.message));
  session.start();
  deliver({ item: { arguments: '{"user":"kim","password":"hunter2-secret"}' } });
  deliver({ text: 'The password is hunter2-secret.' });
  assert.equal(JSON.stringify(logged).includes('hunter2-secret'), false);
  session.close();
  assert.equal(JSON.stringify(logged).includes('hunter2-secret'), false);
  assert.match(JSON.stringify(logged), /kim/);
});

test('secrets written inside text are hidden too, and counts and page tokens are not', () => {
  const { mask } = createRecordSecrets();
  const hidden = [
    'Result: {"password":"aaaa-1111","note":"ok"}',
    '{"db_pwd":"bbbb-2222","cut":"at the en',
    'login failed for password=cccc-3333 today',
    'postgres://kim:dddd-4444@db.example.com/app',
    'https://example.com/hook?key=eeee-5555&page=2',
    'Authorization: Bearer ffff-6666-gggg',
    '{"Authorization":["Bearer hhhh-7777"]}',
    { pin: 'iiii-8888', otp: 'jjjj-9999', sshKey: 'kkkk-0000' },
  ];
  const shown = JSON.stringify(mask(hidden));
  for (const secret of ['aaaa', 'bbbb', 'cccc', 'dddd', 'eeee', 'ffff', 'hhhh', 'iiii', 'jjjj', 'kkkk']) {
    assert.equal(shown.includes(`${secret}-`), false, secret);
  }
  const plain = [
    'max_tokens=500 page_token=abc123 Bearer authentication',
    '{"sort_key":"created","tokens":12}',
    { name: 'city', value: 'Seoul', passed: 'yes' },
  ];
  assert.deepEqual(mask(plain), plain);
  assert.deepEqual(mask(mask(hidden)), mask(hidden));
});

test('a tool that takes a password keeps its definition readable', () => {
  const { mask, scrub } = createRecordSecrets();
  const password = { type: 'string', description: 'the account password' };
  const definition = {
    type: 'object',
    properties: { password, user: { type: 'string' }, login: { $ref: '#/$defs/Credentials' } },
    $defs: { Credentials: { type: 'object', properties: { pin: { type: 'integer' } } } },
    required: ['password'],
  };
  assert.deepEqual(scrub(mask(definition)), definition);
});

test('secrets in the shapes tools print are hidden', () => {
  const lines = [
    'password: aaaa-1',
    "{'password': 'bbbb-2', 'user': 'kim'}",
    'password = "cccc 3"',
    'x {\\"password\\":\\"dddd-4\\"}',
    'Authorization: Basic eeee5555',
    'Set-Cookie: sid=ffff6; Path=/',
    'see https://example.com/?token=hhhh%2F9&x=1',
    'note:token=iiii-10',
    'log {"message":"password=jjjj-11"} end',
    'text {"password": "gg\\"gg-7", "pin": 8888}',
  ];
  const shown = JSON.stringify(createRecordSecrets().mask(lines));
  for (const secret of ['aaaa', 'bbbb', 'cccc', 'dddd', 'eeee', 'ffff', 'gg-7', '8888', 'hhhh', 'iiii', 'jjjj'])
    assert.equal(shown.includes(secret), false, secret);
  assert.match(shown, /kim/);
});

test('a short or everyday word under a secret name does not blank the rest of the log', () => {
  const { mask, scrub } = createRecordSecrets();
  const shown = scrub(mask({ pass: 'fail', pin: 1234, note: 'token=required', text: 'did fail in room 1234, required' }));
  assert.equal(shown.text, 'did fail in room 1234, required');
  assert.equal(shown.pass, '[REDACTED]');
});

test('the settings of a kept record are masked too', () => {
  const settings = { model: 'x', instructions: 'Sign in with password=mmmm-1234.' };
  const recorder = createSessionRecorder({ startedAt: '2026-01-01T00:00:00Z', connectionMode: 'live', platformId: 'openai', adapterId: 'x', settings });
  const record = recorder.finish({ summary: SUMMARY, cost: null });
  assert.equal(JSON.stringify(record).includes('mmmm'), false);
  assert.equal(record.settings.model, 'x');
});

test('a token that stands for the user of an address is hidden, and a plain user name stays', () => {
  const token = 'ghp_nnnn2C3D4e5F6g7H8i9J0';
  const { mask, scrub } = createRecordSecrets();
  const shown = scrub(
    mask([
      `https://${token}@github.com/a`,
      `https://${token}:x-oauth-basic@github.com/a`,
      'https://kim@example.com/a',
      'https://www.acme-industries.com,kim@acme.com',
      `used ${token}`,
    ]),
  );
  assert.deepEqual(shown, [
    'https://[REDACTED]@github.com/a',
    'https://[REDACTED]@github.com/a',
    'https://kim@example.com/a',
    'https://www.acme-industries.com,kim@acme.com',
    'used [REDACTED]',
  ]);
});

test('what stands for a hidden value is not hidden again, whatever the secret is', () => {
  const { mask, scrub } = createRecordSecrets();
  const once = scrub(mask({ token: 'REDACTED', password: 'oooo-1234', text: 'password=oooo-1234 https://a.b/?token=oooo-1234' }));
  assert.deepEqual(once, { token: '[REDACTED]', password: '[REDACTED]', text: 'password=[REDACTED] https://a.b/?token=[REDACTED]' });
  const again = createRecordSecrets();
  assert.deepEqual(again.scrub(again.mask(once)), once);
});

test('a secret that comes back in another writing is hidden, and the shape of a message stays', () => {
  const { mask, scrub } = createRecordSecrets();
  const args = { password: 'pppp "1/2"', token: 'content' };
  const message = { content: [{ count: 846271930 }], link: `/?c=${encodeURIComponent(args.password)}` };
  const shown = scrub(mask({ args, message, said: JSON.stringify({ note: args.password }) }));
  assert.deepEqual(shown.message, { content: [{ count: 846271930 }], link: '/?c=[REDACTED]' });
  assert.equal(shown.said, '{"note":"[REDACTED]"}');
});

test('a secret that comes again as other languages write json, or in a form, is hidden', () => {
  const secrets = createRecordSecrets();
  secrets.mask({ password: 'otter/blue&1 \u00e9' });
  for (const written of ['otter\\/blue&1 \u00e9', 'otter/blue\\u00261 \u00e9', 'otter/blue&1 \\u00e9', 'otter%2Fblue%261+%C3%A9'])
    assert.equal(secrets.scrub(`is ${written}.`), 'is [REDACTED].');
});

test('a tool result made to be slow to hide does not hold the page up', () => {
  const inputs = [
    `${Array.from({ length: 60 }, (unused, index) => `token="${'/'.repeat(8)}${index}abcdef1" `).join('')}${'\\/'.repeat(6000)}abcdef1`,
    Array.from({ length: 900 }, (unused, index) => `${'\\'.repeat(index + 1)}"a${'\\'.repeat(index + 1)}":${'\\'.repeat(index + 1)}"`).join(''),
    { users: Array.from({ length: 12_000 }, (unused, index) => ({ token: `a1-${index}-xyz`, name: 'y' })) },
  ];
  for (const input of inputs) {
    const secrets = createRecordSecrets();
    const before = process.cpuUsage();
    secrets.scrub(secrets.mask(input));
    assert.ok(process.cpuUsage(before).user < 1_500_000);
  }
});

test('a password with brackets and an escaped number are hidden whole', () => {
  const { mask } = createRecordSecrets();
  assert.equal(mask('password=p@ss{word}9 x'), 'password=[REDACTED] x');
  assert.equal(mask('see {\\"pin\\":123456}'), 'see {\\"pin\\":[REDACTED]}');
  assert.equal(mask('call(token=abc123) then'), 'call(token=[REDACTED]) then');
});

test('a secret that stands where a long tool result is cut leaves no part of itself', () => {
  const recorder = createSessionRecorder({ startedAt: '2026-01-01T00:00:00Z', settings: {} });
  recorder.recordEvent({ type: 'tool.call', callId: 'c1', name: 'login', args: { password: 'heron-marsh-998877' } }, SUMMARY);
  recorder.recordEvent({ type: 'tool.result', callId: 'c1', output: `${'x'.repeat(1990)} heron-marsh-998877`, durationMs: 1 }, SUMMARY);
  assert.doesNotMatch(JSON.stringify(recorder.finish({ summary: SUMMARY, cost: null })), /heron/);
});

test('streamed pieces of arguments are hidden, and their words stay readable in the rest of a record', () => {
  const pieces = ['{"', 'timezone', '":"', 'Europe', '/L', 'ondon', '"}'];
  const said = 'In the Europe/London timezone it is ten.';
  const messages = [...pieces.map((delta) => ({ type: 'response.function_call_arguments.delta', delta })), { transcript: said }];
  const record = {
    settings: { instructions: 'Say which timezone you used.' },
    turns: [{ role: 'bot', text: said }],
    notes: [],
    events: messages.map((message, at) => ({ direction: 'server', at, message })),
  };
  const shown = withoutRecordSecrets(record);
  assert.deepEqual([shown.settings, shown.turns, shown.events.at(-1)], [record.settings, record.turns, record.events.at(-1)]);
  assert.equal(shown.events[1].message.delta, '[REDACTED]');
});

test('a secret in json that does not parse whole is hidden: after an escaped &, two levels down, with a quote in it', () => {
  const twice = (value) => JSON.stringify(JSON.stringify(value)).slice(1, -1);
  const lines = [
    'Got: {"url":"https://a.example/d?id=7\\u0026token=heron77marsh"}',
    'Got: {"url":"https://a.example/d?id=7\\u0026sig=heron77marsh"}',
    `Got: {"body":"${twice({ note: 'x', inner: JSON.stringify({ user: 'kim', password: 'heron77marsh' }) })}"}`,
    `Got: ${JSON.stringify({ body: JSON.stringify({ password: 'otter"heron77marsh' }) })}`,
  ];
  for (const line of lines) assert.doesNotMatch(createRecordSecrets().mask(line), /heron77marsh/, line);
});

test('the token of an async job is hidden, and the one that syncs a list is not', () => {
  const { mask } = createRecordSecrets();
  assert.deepEqual(mask({ asyncToken: 'heron', async_token: 'heron', syncToken: 'heron' }), {
    asyncToken: '[REDACTED]',
    async_token: '[REDACTED]',
    syncToken: 'heron',
  });
});

test('a value without a digit found in a text is hidden there, and stays readable elsewhere', () => {
  const { mask, scrub } = createRecordSecrets();
  assert.equal(mask('PWD=/Users/kim/project token: read-only'), 'PWD=[REDACTED] token: [REDACTED]');
  assert.equal(scrub('I changed /Users/kim/project/a.js, which was read-only.'), 'I changed /Users/kim/project/a.js, which was read-only.');
});

test('a group under a secret name inside json text is hidden, and so is the whole line of a header', () => {
  const { mask } = createRecordSecrets();
  assert.equal(mask('{"client_secret":{"value":"zebra-99"},"city":"Seoul"}'), '{"client_secret":[REDACTED],"city":"Seoul"}');
  assert.equal(
    mask('Authorization: token zebra-99\nCookie: theme=dark; session=zebra-99\nHost: a.b'),
    'Authorization: [REDACTED]\nCookie: [REDACTED]\nHost: a.b',
  );
  assert.equal(mask('{"Authorization":["ApiKey zebra-99"]}'), '{"Authorization":[REDACTED]}');
});

test('a secret equal to the direction of an event leaves the record whole', () => {
  const events = [{ direction: 'server', at: 1, message: { password: 'server' } }];
  assert.deepEqual(withoutRecordSecrets({ settings: {}, turns: [], notes: [], events }).events, [{ ...events[0], message: { password: '[REDACTED]' } }]);
});
