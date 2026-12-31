# Adding an engine or a model

The screen, the session, the history, the presets and the metrics know no company. Everything that differs from one company to the next sits in one adapter file and a few lines of data. So an addition is one of three things.

| What you add | What you touch |
| --- | --- |
| A new model of an engine that exists | One entry in `src/data/engines.js` |
| A new engine over a connection that exists | An adapter, a demo script, data and text |
| A new engine with its own connection | The same, plus one transport file |

The shared code (`src/lib/`, `src/ui/`, `src/nunchi-voice.js`) never names an engine. If an addition makes you want to change it, a normalized event or a field rule is missing. Widen that contract instead of branching on the engine.

## 1. A new model

1. In `src/data/engines.js`, add one entry to `MODELS`: its `id`, its `engine` (the adapter's `id`) and its `price`. The order is the order on screen, and the first model of an engine is its default.
2. Take the price from the official price page, [Google](https://aistudio.google.com/docs/pricing) or [OpenAI](https://developers.openai.com/api/docs/pricing), and set `PRICE_TABLE_DATE` to the day you checked. The names of the rates are in the table at the top of `src/lib/cost.js`. If no price is published, write `price: null`: the cost stays empty rather than guessed. A model that only adds to the bill, such as one that writes down speech or works behind the voice, gets an entry without `engine`: it is priced but not listed.
3. Add it to the table in `README.md`. A Gemini model with a thinking level also goes in `thinkingModels`.
4. Some tests hold the model list and the prices (`test/live-check.test.js`, `test/<engine>.test.js`): update them too.

The platform's model list (`PLATFORMS`) is built from the adapter's `model` field, so it is not written twice. For a field that only some models have, add `showWhen: { key: 'model', values: [...] }`.

## 2. A new engine

### 2.1 The adapter (`src/adapters/<engine>.js`)

An adapter exports one value. This is all the shared code reads.

| Name | What it does |
| --- | --- |
| `id`, `platformId`, `labelKey` | The engine's name, its platform (`src/data/platforms.js`) and the text key of its name on screen |
| `liveTransport` | The transport for real connections, by name (`LIVE_TRANSPORTS` in `src/transports/index.js`) |
| `credentialKinds` | The credentials it accepts, out of `token`, `exchangeSdp` and `apiKey` |
| `capabilities` | `textInput` (typed messages), `liveSettings` (settings that change during a session) |
| `fields` | The settings. The screen draws the form from these alone. The **i** beside a field shows the text `help.<field key>`, or the one its `helpKey` names when the field works differently on this engine |
| `openRequest(settings, { tools })` | The request that opens the connection, with the tools declared in the provider's shape when there are any (2.1.1). It never holds a key |
| `updateMessages(settings)` | Messages that change settings during a session (when `liveSettings` is true) |
| `textMessages(text, state)` | Messages for typed text (when `textInput` is true). If the server does not say what cut an answer, note in `state` that text was typed over it (`noteTypedText` in `turns.js`). If the server refuses a new answer while it makes one, cancel that one here and ask for the new one in `replyMessages`, as OpenAI Realtime does |
| `interruptMessages({ itemId, playedMs })` | Messages to send when an answer is cut (`interrupted`). An empty list if the server truncates by itself |
| `createState()`, `normalize(message, state, at)` | Turns a server message into a list of normalized events. An unknown message gives an empty list |
| `createMockScript(mockContent)` | The demo script (2.2) |

Only when needed:

| Name | What it does |
| --- | --- |
| `tick(state, at)` | Closes a turn that has gone quiet, for an engine that sends no end event |
| `audioChunk(message)` | Takes the base64 PCM out, when audio arrives in messages |
| `noteMicrophoneStart(state, at)` | Told when the microphone opened, for a server that does not report the start of speech |
| `farewellMessages()` | What to say before hanging up. With it, the session waits in `closing` for the adapter's `closed`, up to 3 seconds |
| `replyMessages(message, state)` | An immediate reply to a server message |
| `billedModels(settings, tools)` | The model behind each `part` of the usage, when more than the voice model is billed: `{ voice, transcription }` or `{ voice, delegate }` |
| `toolSupport(settings)`, `toolAnswerMessages(answer, state)` | Tool calls (2.1.1) |
| `webrtc` | Signaling for the `openai-webrtc` transport: `exchangeSdp(context)` and `waitForIceGathering` |

The normalized events are `state` (`connecting`, `connected`, `ready`, `reconnecting`, `closing`, `failed`, `closed`), `vad.start`, `vad.stop`, `user.partial`, `user.final`, `bot.partial`, `bot.final`, `audio.out.start`, `audio.out.end`, `usage`, `interrupted`, `error`, `disconnected`, `work.start`, `work.end`, `standby.start`, `standby.end`, `tool.call`, `tool.cancel` and `notice`. The session itself adds `tool.result`. An engine that has to count turns itself uses `src/adapters/turns.js`, as Gemini Live and GPT-Live do.

Rules for the events:

- Send `vad.stop` only for a turn that announced `vad.start`, because reply delay is measured from `vad.stop`. `turns.js` takes care of this, and the contract test checks it with the demo. For a turn opened without announcing speech, such as words transcribed late, pass `announce: false` to `openUserTurn`.
- When the server does not report the end of speech and you guess it from the transcript, mark that `vad.start` and `vad.stop` with `inferred: true`. The metrics do not measure reply delay from a guess: a transcript arrives later than the speech, so the number would come out close to 0, as it did with GPT-Live on the real server.
- Send `audio.out.start` and `audio.out.end` when the sound really starts and stops. Text that arrives first is not the start of sound, and "all audio generated" is not its end. With OpenAI Realtime the text comes about 0.2 seconds early, and generation ends seconds before playback does. Gemini Live and GPT-Live send no such signal, so `turns.js` goes by the first audio or words.
- Send `interrupted` just before `audio.out.end` when the server cut the answer, not whenever speech starts over it: a person can choose that the model keeps talking. It drops the sound still waiting to play and marks the answer in the conversation. GPT-Live does not report a cut, so its adapter takes words spoken over an answer as one, and the `session.thinking.appended` that follows text typed over it. The real model may say a few more words of the old answer after that, and nothing in the events marks where they end.
- `usage` carries amounts only, under the names in the table at the top of `src/lib/cost.js` (`inputAudioTokens`, `seconds` and so on). That module multiplies them by the rates of the model, so an adapter holds no formula. Each event is added to the ones before it. When the server reports the total of the session so far, as GPT-Live does, add `cumulative: true` to the event. Usage of another model than the voice carries its `part` (`transcription` or `delegate`), and `billedModels` says which model that is. Tokens the server counts without saying their kind go in `inputOtherTokens` and `outputOtherTokens`. No model has a rate for them, so they stay out of the cost, and the screen names them and marks the total with "or more". A new `part` needs its name on the screen (`cost.<part>` in `src/i18n/`), and a new rate the words for when it is missing (`leftOut.<rate>`). A provider that bills by a new unit needs one more line in that table.
- `usage` may carry `contextRatio` (0 to 1), and the metrics then show how full the context is.
- The `reason` of `disconnected` is `idle` (a long silence), `expired` (a time limit), `content` (a content limit) or `other`. To give a new reason its own sentence, add `disconnect.<reason>` in `src/i18n/` and one line to the table in `src/ui/conversation-panel.js`.
- Audio that arrives in messages (`audioChunk`) is taken as 24 kHz PCM16 (`OUTPUT_SAMPLE_RATE` in `src/data/engines.js`, `src/audio/pcm-player.js`). For an engine with another rate, first let the adapter decide it.

A field named `instructions`, `language`, `prefixPaddingMs` or `silenceDurationMs` becomes a shared setting, and its value follows the person across engines. If the meaning is the same, use the same name and the same kind.

#### 2.1.1 Tools

The adapter only translates. It does not know where a tool comes from or who runs it.

- `toolSupport(settings)` returns `{ calls, chooser }`. `calls` says whether this model takes function tools. `chooser` is `voice` when the voice model picks the tool, or `delegate` when a second model behind it does; the screen then says that this model is billed apart.
- `openRequest(settings, { tools })` gets `[{ name, description, inputSchema }]`. The list is fixed for the session. Without tools the request must stay exactly as it was.
- `normalize` turns a call into `{ type: 'tool.call', callId, name, args, origin }` once its arguments are complete. `origin` is `model` or `delegate`. When the arguments are not a JSON object, `args` is `{}` and `argsText` holds what came. A call the provider takes back becomes `{ type: 'tool.cancel', callIds }`.
- `toolAnswerMessages({ callId, name, output, isError }, state)` returns the messages for one answer, and whatever has to follow so that the model speaks. `output` is any JSON value.

When to let the model go on is the part that goes wrong. If one response makes two calls, wait for both answers. The two OpenAI engines share `src/adapters/tool-replies.js`: it sends `response.create` once, after the response has ended, every call in it is answered, no other response is open and nobody is speaking. Gemini Live gets all the answers to one message in one message, because on the real server it called a tool again, or said a wrong value, when they came one by one.

### 2.2 The demo script (`src/adapters/mock/<engine>-script.js`)

It plays the conversation in `src/i18n/mock-content.js` in the shape of the messages the engine really sends. The demo and the tests run this script through the same session code. An engine that takes typed text answers it in `reply`. Wrap each exchange in `turnEntries` (`timeline.js`), with the messages the server sends when an answer is cut: text typed over an answer then cuts it, and the rest of the conversation waits until the typed text is answered. When the adapter cancels the answer with a message of its own, say which one it is in `cancelsAnswer(message)`. With `farewellMessages`, also return the last event that answers the farewell. When the request declares the tool named in `toolScene`, the script starts with that scene: it makes the call, waits for the answer, speaks the result (or `failedBot` after an error) and carries on with the conversation.

### 2.3 Registration and data

1. Add it to `ADAPTERS` in `src/adapters/index.js`.
2. Put its models with their prices (`MODELS`) and its voices in `src/data/engines.js`. Model names and prices never go into the code.
3. For a new company, add a platform to `src/data/platforms.js`: the shape of its key, where to get one, and whether it has a free tier.
4. In `src/i18n/en.js` and `ko.js`, add the engine's name, any new group (`group.<name>`), and for each new field its label (`field.<name>`) and one line on what it does (`help.<name>`).
5. If a built-in preset should differ on this engine, add it under `engines` in `src/data/presets.js`. This is optional.

### 2.4 A new connection, only when needed

For OpenAI's WebRTC way (exchange SDP, then receive events over a data channel), `liveTransport: 'openai-webrtc'` and `webrtc.exchangeSdp` are enough. Otherwise add a file in `src/transports/` and a line in `LIVE_TRANSPORTS`. A transport has `open(request, handlers)`, `send(message)`, `close()`, `setMicrophoneMuted(muted, { keepsAwake })` (with `keepsAwake` the server must not take the pause for an abandoned session, so send silence if it would) and `capabilities.serverTruncates`. Checking credentials and explaining what is missing is shared code (`src/transports/credential.js`).

## 3. Checking it

- `test/adapter-contract.test.js` goes through `ADAPTERS` and asks every engine the same questions: fields and text, no key in the request, unknown messages, the whole demo in both languages, typed text, stopping. A new engine passes without changes to this file.
- What only this engine does goes in `test/<engine>.test.js`, with messages in the exact shape of the provider's documentation.
- A test that runs the engine end to end goes in `test/integration-<engine>.test.js`. `test/helpers/fake-browser.js` gives a fake `fetch`, `WebSocket`, `RTCPeerConnection` and microphone, and `test/helpers/playground-harness.js` presses the screen. Cover starting with a key, a spoken turn, typed text, cutting in, the server ending the session, a wrong key and a host's credentials.
- For a new company, add its stand-in (its address and the few messages it answers) to `scripts/browser-fake-providers.js`, because the rehearsal in `npm run check:browser` runs every registered engine, tools included. For a new kind of connection, add to `SERVER_CREDENTIALS` in `scripts/key-host.js` how a server gets a token or exchanges the SDP.
- Run `npm run check`, `npm test` and `npm run check:browser`.
- Check with a real key using `npm run check:live`. The key is read from `<PLATFORM_ID>_API_KEY`, so a new platform needs nothing more. Add `-- --tools` for an engine with tool calls: it asks for two sample tools in one sentence and checks that the answer uses the result.
- An order of events taken from documentation can differ from the real one. On the first run with a real key, save the raw events from the history and copy their order into `test/<engine>.test.js` and `scripts/browser-fake-providers.js`.
