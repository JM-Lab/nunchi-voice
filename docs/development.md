# Development

How the code is put together, what the real providers do, and how to run and check it. The short version is in the [README](../README.md#how-it-works).

## Structure

Two layers, both in the browser and both without a server. The **engine** side (adapters, session, transports) is one client for several voice APIs. The **screen** side (the component) is the inspector and playground drawn on top of it. The screen never knows which company it is talking to.

- **Component** (`src/nunchi-voice.js`, `src/playground/`, `src/ui/`) knows no company. `mountPlayground` puts small parts together (the frame, the session bar, the key flow, the preset shelf, the tool shelf, the history drawer and the session runner in `src/playground/`), builds the shell in a Shadow DOM, draws the settings form from each adapter's `fields`, and draws the conversation, metrics, waveforms and voice mode from normalized events. Text that stays on the page is given as a function (`() => translate('control.close')`), which `src/ui/words.js` keeps with its node, so another language writes the words again in place; a part that is drawn from its state is drawn again. `src/auto.js` is the short page host: one script tag that mounts it and keeps the presets you save and the tools you switch on in this browser. The Usage screen (`src/playground/usage-screen.js`, also `mountUsage` for a page of its own) adds up the stored rows in `src/lib/usage-summary.js` and joins them with the saved sessions in `src/lib/usage-sessions.js`: a session has one id in both databases.
- **Adapters** (`src/adapters/`) hold everything company-specific: the capability table, the session config, mapping raw events to normalized ones, and reporting how much was used (`src/lib/cost.js` turns that into a cost). A new engine is a new adapter, and a new model is a line of data; one contract test asks every registered engine the same questions. The steps are in [docs/adding-an-engine.md](adding-an-engine.md).
- **Session** (`src/lib/session.js`) joins an adapter to a transport, keeps the raw log, handles interruptions and live setting changes, and passes tool answers back. It does not know who answers.
- **Settings** (`src/lib/common-settings.js`, `src/lib/presets.js`) keep the shared values once and each engine's own apart, and build what an engine actually gets from both. Presets use the same two parts, so one preset fits every engine.
- **Storage** (`src/storage/`) is the only place that touches what the browser keeps: `value-store.js` for `localStorage` and `sessionStorage`, `browser-database.js` for IndexedDB. Everything else asks for `preferences`, `keys`, `history`, `comparisons` or `usage` (one row per billed model of each live session) and never sees which one it is. When the browser refuses a storage, the same calls work in memory for the visit. The page host opens its own part with `src/page-storage.js`.
- **Links** (`src/lib/setup-link.js`) are read and written in one place, and everything in them counts as written by a stranger. `src/playground/setup-guide.js` leads from a link to the start and connects a server only on a press. The link is kept in `sessionStorage` while a sign-in to a server leaves the page.
- **Transports** move raw events. The demo one plays a script. The live ones talk to the API directly from the browser: WebRTC for OpenAI (`src/transports/openai-webrtc.js`), WebSocket for Gemini (`src/transports/gemini-websocket.js`, your microphone sent as 16 kHz PCM).
- **Audio** (`src/audio/`) plays model audio and feeds the waveforms, level meters and voice mode.
- **Compare** (`src/playground/comparison-*.js`) loads as a chunk of its own the first time it is opened. The runner asks one lane after another, and a lane is an ordinary session without a microphone: a recorded question is played into the line where the microphone would be. The delay counts to the first sound measured in the browser (`src/lib/answer-tracker.js`), not to an event of the API, so the delays of different engines can be compared. An answer is over when the sound has stopped after its `bot.final`; without that event the runner waits 8 seconds of quiet before it asks the next model.
- **Speech into text** (`src/playground/voice-input.js` over `src/audio/speech-recorder.js`) is one module for both screens. `question-draft.js` keeps the sound for the Compare screen, and `dictation.js` writes only the words into the message box while the runner holds the microphone of the session closed.
- **MCP Proxy Web** (`src/mcp-proxy/`) offers the tools of MCP servers and of the page as function tools, and carries out the calls. It imports nothing outside its folder and knows no engine. The tool shelf (`src/playground/tool-shelf.js`) is the only place that knows both the proxy and the session. The server window is the screen of [MCP Inspector Web](https://github.com/JM-Lab/mcp-inspector-web), bundled as a chunk of its own (`src/playground/inspector.js`) that loads the first time it is needed. The build writes the licenses of everything in that chunk to `dist/THIRD-PARTY-LICENSES.txt`.

Pure ES modules, no runtime dependencies, and dev dependencies only for the build (esbuild), the server window it bundles (`mcp-inspector-web`) and the checks (Prettier, ESLint, TypeScript). The build is a single `dist/` folder with relative paths, so it can be hosted under any path.

## Engine notes

What the real providers do, checked in Chrome with real keys.

- **Gemini Live** (speech and typed text, 2026-11-25). Google ends each connection after about 10 minutes, and the session resumes on a new one by itself. A session left silent for 2 minutes is closed with a note saying why. Both were checked on 2026-12-14.
- **OpenAI Realtime** (speech and typed text, 2026-12-23). Checked with a key typed into the page and with a host that exchanges the SDP on its server.
- **OpenAI GPT-Live** (speech and typed text, 2026-12-23). Checked the same two ways.
  - It does not report when you stop speaking, so its reply delay is measured for typed messages only.
  - It has no short-lived token. A typed key is used for one request that creates the session (`POST /v1/live/sessions`), and the conversation then runs over WebRTC without it.
  - OpenAI refuses a wrong key here in a way a web page cannot read, so a wrong key shows as "could not reach the provider" with a hint to check the key.
- **Tools** (2026-12-26). Sample tools on all three engines. A local MCP server, a spoken yes and no, and a destructive tool allowed with its button on `gemini-4-live`, `gpt-realtime-2.1-mini` and `gpt-live-1.2`. Realtime often says a few words before it calls a tool ("let me check"), and asks for your permission after the call. A yes counts from that question on. The words that count as a yes or a no are in `src/i18n/answer-words.js`.

## Develop

```bash
git clone https://github.com/JM-Lab/nunchi-voice.git
cd nunchi-voice
npm install
npm run build
npm run serve   # http://localhost:4173/tools/nunchi-voice/
```

Development, CI and releases use Node.js 26, the version in `.nvmrc`. To run the published package with `npx`, Node.js 22 or newer is enough.

Checks:

```bash
npm test                # units, every engine against stand-in servers, and the whole screen on a small fake DOM; no browser needed
npm run format          # lays out the code with Prettier; format:check only looks
npm run lint            # ESLint
npm run typecheck       # the type declarations, with TypeScript
npm run check:codeql    # the security queries GitHub runs, with a CodeQL CLI of your own
npm run check           # the rules of docs/code-style.md that the tools above do not know
npm run check:browser   # the built page in headless Chrome: four screen sizes, tool calls in the demo, a local MCP server from the server window to the tool cards, two tabs that save at the same time, a page opened from a link and the share window, the Usage and Compare screens, a phone turned sideways and back, the key dialog, voice mode, an embedded copy, the parts on their own, and every engine over real WebRTC and a real microphone worklet against a stand-in provider inside the page
npm run check:live      # one short conversation per engine with the real providers, for the keys in GEMINI_API_KEY and OPENAI_API_KEY
npm run screenshots     # retakes the images in the README
```

`node scripts/browser-check.js --only=screens` (or `tools`, `servers`, `hosts`, `usage`, `comparison`, `live`) runs one part of the browser check on the last build, and `node scripts/capture-screenshots.js --only=tools` (or `animation`, `desktop`, `phone`, `servers`, `usage`, `compare`, `share`) retakes one part of the images. `check:browser`, `check:live` and `screenshots` use the Chrome installed on your machine (set `CHROME_PATH` if it is somewhere unusual). The animation also needs ImageMagick.

`check:live` speaks a recorded sentence into a scripted microphone, waits for the transcript and an audible answer, types a message, stops, and checks that no key or token was kept. By default the key stays in a small local server that hands the browser a one-use token or the SDP answer, the way a host page would; add `-- --key-in-browser` to type it into the key dialog like a visitor. Add `-- --tools` to switch the sample tools on and ask for two of them in one sentence, and `-- --mcp` to start a small MCP server on your machine, answer the model's question with a recorded yes and a recorded no, and check that only the yes runs the tool. Without a key it only checks that the browser can reach each provider.
