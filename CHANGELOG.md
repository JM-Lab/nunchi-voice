# Changelog

The format follows [Keep a Changelog](https://keepachangelog.com). Versions follow [semver](https://semver.org). While the version starts with 0, a minor release may change options or exports.

## 0.1.3 (2027-01-02)

### Added

- **Compare models side by side**: the new **Compare** screen puts each model in a lane of its own. Ask once, by typing or by recording your voice, and every model answers in turn, never two at once. You see each answer, how long it took to start and what it cost, with the metrics and events of each model in its lane, sized as you like, and can run the whole script again after changing a model or a setting. Comparisons and your recorded questions stay in this browser. A host can leave the screen out with `features: { comparison: false }`.
- **Speak into the message box**: the microphone beside it writes what you say as text, for you to correct and send. The model does not hear you meanwhile. It is there in browsers that can recognize the microphone they are given: Chrome, Edge and Firefox on a computer. The sound may go to the speech recognition service of the browser. A host can leave it out with `features: { dictation: false }`.
- **The cost while you talk**: the line above the conversation shows what the session has cost so far, beside the model name, on a phone too. It changes each time the API reports what was used. The metrics add the input and output tokens.
- **See what you used**: the new **Usage** screen, beside Talk and Compare, shows cost, tokens and time by date and model, for today, the last 7 or 30 days, or everything, with the cost per minute of each model, and saves the numbers as CSV. Drag over dates in the chart to zoom into them, press one date to see its hours, and press a model to see it alone; Back and Reset return. It counts live sessions in this browser from this version on, also when a tab is closed in the middle of a conversation. You can look at it while you talk. A host can leave the screen out with `features: { usage: false }`.
- **Every session with its log**: the Usage screen lists the sessions, also failed ones and the demo. They follow the dates and the model you chose; filter them by error, search in their events, and open one to read its raw log. Sessions of Compare are listed with their cost only. From there a saved session opens in Talk, and its cost in Talk leads back to its line.
- **Open from a link**: an address like `?model=gpt-realtime-2.1&r=com.microsoft/microsoft-learn-mcp` chooses the model and names MCP servers, by their name in the official registry (`r`) or by address (`u`). The conversation then shows what was chosen and what is still missing, one button at a time: connect the server, sign in to it, add your key, start. A server is connected only when you press the button, and one that cannot be says why. See [Open from a link](docs/embedding.md#open-from-a-link).
- **Share a link or a badge**: the button beside Model settings copies a link to the chosen model and servers, or a badge for a README as Markdown or HTML. Keys, tokens and your prompt are never in it, and servers only your computer can open stay out.
- **Your own prices**: `npx nunchi-voice --prices my-prices.json`, or the `prices.json` beside `auto.js` in your own copy of `dist/`. An edit counts when you come back to the page, and what was used before keeps its old price. See [Use your own prices](docs/embedding.md#use-your-own-prices).
- **Host options**: `mountUsage` from `nunchi-voice/components` puts the Usage screen on a page of your own. The playground has two new methods: `openRecord` opens a saved session, and `setPrices` changes the prices. `setupLink` with `readSetupLink` opens links on your page, and `sharePageUrl` adds the share button. `nunchi-voice/engine` has `createPriceBook`, `readPrices` and `priceUsage`, and a session has `cost()`, which says what the cost is made of. See [Show what was used](docs/embedding.md#show-what-was-used).

### Changed

- **Another language changes only the words**: the conversation, the event log, what you typed, the open groups and the connected servers stay as they are, and you can switch during a session. Before, the page was built again and a session locked the button. A host can switch with the new `setLanguage` method and hears of a switch through `onLanguageChange`.
- **The server window is MCP Inspector Web 0.1.7**: it changes its words with the page while it is open, and a long server address or token has room. In Chrome 159 the tab no longer crashes now and then when the window opens with rows of server cards.
- **The cost estimate counts every model a session is billed for**: on OpenAI Realtime also the one that writes down your speech, and on GPT-Live the one that takes over reasoning and tool calls. With more than one, each has a line of its own. Estimates can be higher than before for the same conversation. `gemini-3.8-live-extended-thinking`, which showed no cost before, has a price now, and what `gemini-live-1` reads from its cache counts at the lower price.
- **What has no known price is named, not counted as nothing**: the total then says "or more". This happens on Gemini Live, which counts some tokens without saying what kind they are. When you give a model a price for audio but none for text, its text is now left out this way too.
- **The latest 500 sessions are kept, each with its last 3,000 events**, instead of 30 with 300, and they are saved while they run. The history lists the latest 30, and the Usage screen all of them.
- **What `onSessionEnd` gets is larger**: up to 3,000 events, and `costParts`, which says what the `cost` is made of. A session that was billed but has no words comes too. The `id` is now the start time, a dot and 32 random letters and digits, so take the time from `startedAt`.
- **An embedded playground also keeps what live sessions used**: time, model, amounts, price and cost, never what was said, in an IndexedDB database named `<storagePrefix>-usage`. It stays when a session is deleted from the history. `features: { history: false }` keeps neither.
- **Adapters no longer price usage**: `accumulateUsage` and `estimateCost` are gone. Use `priceUsage`, or `cost()` of a session. In `strings`, `metrics.priceTable` takes the place of `metrics.costNote`, and `tool.allowedByVoice` is gone.
- **The session history is kept in IndexedDB**, no longer in `localStorage`. The records you have move over by themselves the first time the page opens.
- **A page that passes its own `localStorage` keeps the history in memory** until it says where with the new `indexedDB` option, so no conversation is written where the page did not ask for it.

### Fixed

- **Text typed over an answer in the demo no longer mixes two answers**: the answer stops where it was and is marked as interrupted, your message gets an answer of its own, and the rest of the demo conversation follows. Two answers no longer sound at once either.
- **GPT-Live answers typed text in a bubble of its own**: on the real server, the answer to text typed over another one was added to the bubble of the first. The model may finish its phrase first, and those few words then open the new bubble.
- **OpenAI Realtime answers text typed over an answer**: the real server refused it while it was still making the first answer, so you got an error and no reply. Now the first answer is cancelled and yours follows. When only its sound was left, that sound now stops too.
- **A spoken no closes the question**: when the model has answered your no without calling the tool, its card loses the buttons and says "Not run" with your words, and voice mode goes back to listening. Before, the question stayed open for a minute. If you change your mind, the model asks again.
- **A tool no longer runs on a spoken no**: any words after the question used to count as a yes when the model called the tool again. Now a no declines the call. Words that are neither, and an answer the provider sent no transcript of, make the model ask again for a clear answer, until a clear yes or the button. [What counts as a yes](README.md#tools-your-mcp-servers-by-voice).
- **The card and the saved session say how a tool was allowed**: with the button, for once or for the session, or by voice with your words, and the same for a no. Before, only a spoken yes showed, and the saved session had neither.
- **No empty "You" bubble**: typing over an answer of Gemini Live left one behind, and so could a sound that nobody could write down.
- **Gemini Live hears you from the first moment**: the microphone stream is made ready while the connection is, so what you say right after the start is no longer cut.
- **A reload keeps the language you switched to**: an address with `?lang=` used to bring the old one back.

## 0.1.2 (2026-12-31)

### Changed

- **A typed key is kept for the tab only**: "Remember on this device" is gone, and a key an earlier version remembered is deleted. Type it once more.
- **The event log and kept records hide secrets**: a value under a name like `password`, `token` or `apiKey` becomes `[REDACTED]`, also inside text, and so does the same value of six characters or more where it turns up again. It can miss one, and a secret under any other name is kept as it is, so read a log before you share it. Records kept by 0.1.1 are cleaned when the page opens.
- **The server window is MCP Inspector Web 0.1.6**: a header value marked **Secret** or given by the page, or a key in the address of a server, is now also hidden where the server repeats it in the description of a tool. A header value you unmark is shown, also one you unmarked before.
- **The demo can be left out of the full page**: `npx nunchi-voice --no-demo`, or `?demo=off` in the address. An embedded playground already could with `features: { demo: false }`.
- **The key field** is one full-width button that says whether a key is set.
- **Pull requests are welcome**, also those written with AI. [CONTRIBUTING.md](CONTRIBUTING.md) says what to send right away, and what to ask about first.

### Fixed

- **A link can no longer add an MCP server**: the page used to read `?u=<address>` of its own address as a link to a server, connect it and offer its tools without asking. Check the servers in **Tools** if you opened a link to the playground that you did not make.
- **A second press does not answer the next question**: the buttons that allow a tool wait half a second when a question comes up and take no key held down.
- **A button answers only its own question**: pressing **Decline** or **Allow** for one tool no longer counts as your spoken yes to another tool the model had asked about.
- **A yes is for the tool as it was**: when a server changes a tool after you allowed it, the new one asks again.
- **An answer is marked as interrupted only when it was cut**: with **Allow interruptions** off, or **it keeps talking** on Gemini Live, an answer that goes on while you talk no longer counts as interrupted.
- **The initials of a server read on every color**: white on the two greens was faint.
- **The server window opens again after a sign-in** to a server that is switched off for the voice, too.
- **`npx nunchi-voice` goes on after a malformed address** such as `http://localhost:4173//`, which stopped it.

## 0.1.1 (2026-12-28)

Test your MCP servers by voice, the ones on your own computer too.

### Added

- **Tool calls on every engine**: turn tools on in the new **Tools** group, and the model calls them while you talk. Three sample tools run in the page and work in the demo. Tool calls, a local MCP server and spoken answers have been checked with real keys on all three engines.
- **MCP servers, straight from the browser**: connect several at once by address or from the official registry, with OAuth (PKCE) or a header of your own. The connection window is [MCP Inspector Web](https://github.com/JM-Lab/mcp-inspector-web). Servers you used before connect again when a session starts, and one that does not make it is named.
- **A card for every call**: arguments, result, time, and the HTTP and JSON-RPC exchange in the conversation. A button opens the same tool with the same values in the server window. Cards are kept in the history, and the metrics count the calls and their average time.
- **You allow what runs, by voice or with a button**: a tool the server marks read-only runs at once and any other asks first, in the conversation and in voice mode. A tool marked destructive takes the button only, and the model is told that nothing has happened until you press it. Each tool can be set to run at once, ask first or stay off, and shows whether its server marks it read-only or destructive.
- **`gemini-4-live` and `gemini-live-1`**, with a setting for how much they think.
- **Host options**: functions of your page as tools (`tools`), MCP servers with their headers (`mcpServers`), the choices of the person (`toolSetup`, `onToolSetupChange`), switches for sample tools, adding servers and the registry (`features`), and your own words for the server window (`strings`). See [Give the model your tools](docs/embedding.md#give-the-model-your-tools).
- **MCP Proxy Web** (`nunchi-voice/mcp-proxy`): the MCP proxy behind this. It runs entirely in the browser page, and can be imported on its own.
- **The logo explained**: a one-eyed dokkaebi in the shape of its ghost flame, in [docs/brand.md](docs/brand.md).

### Changed

- **`gemini-4-live` is the default model** in place of `gemini-3.8-live`, which is still in the list.
- **The page may reach more addresses**: to connect to your MCP servers and show their icons, the page that `npx nunchi-voice` opens now allows any `https` address and your own computer in its security policy. Your API key still goes only to its provider. If your own page has such a policy, see [Content security policy](docs/embedding.md#content-security-policy).
- **The package is larger**, about 2.4 MB unpacked instead of 1 MB, because the server window comes with it. The window is a file of its own that loads only when it is needed.

### Fixed

- **Safari keeps your place**: the settings and the history no longer jump to the top when they are drawn again.
- **Turn groups fold apart**: opening or closing one of the two **Turn taking** groups, the common one and the engine's own, no longer does the same to the other.
- **Two tabs keep each other's work**: a session or a preset saved in one tab no longer removes what another open tab saved before it.
- **Extended thinking connects at the default level**: `gemini-3.8-live-extended-thinking` closes the connection when it gets no thinking level, so the default now sends `low`.

## 0.1.0 (2026-12-24)

First public version. Try it with your own key at [aljal.kr/nunchi](https://aljal.kr/nunchi), or run `npx nunchi-voice`.

### Added

- **Three engines in one browser tab**: Google Gemini Live (`gemini-3.8-live`, `-extended-thinking`), OpenAI Realtime (`gpt-realtime-2.1`, `-mini`) and OpenAI GPT-Live (`gpt-live-1.2`, `gpt-live-1.1`, `gpt-live-1`). All three have been checked with a real key in Chrome, with speech and typed text, both with a key typed into the page and with a host that keeps the key on its server.
- **One HTML file is the whole tool**: a single script tag (`nunchi-voice/auto`) fills the page with the playground and keeps the presets you save in your browser. `npx nunchi-voice` serves the same page on your own computer.
- **Demo without a key**: a recorded sample conversation in each API's real message format, in English and Korean, one tap away on the first screen.
- **Settings that follow you across engines**: the system prompt, language and turn pauses are kept once and used by every engine that has them, so switching from Gemini to OpenAI keeps the same setup. An engine that lacks one says so.
- **Presets for every engine**: Support agent, Quick turns, Let me finish, Noisy room and Interpreter are built in, each with the shared settings and each engine's own. A preset is a whole setup: what it leaves out goes back to the defaults, and one without a system prompt empties the one you typed. The page saves your own presets in your browser; a host gets them through `onSavePreset` and `onDeletePreset`.
- **Gemini Live sessions that outlast the connection**: Google ends each connection after about 10 minutes, and the session resumes on a new one with the same context (`sessionResumption`, `goAway`). A session closed after 2 minutes of silence says why, the extended thinking model shows that it is still thinking after its turn, and a voice language can be chosen (`languageCode`).
- **Inspector**: waveforms and level meters for the model audio and your microphone, every raw event with filters and full JSON, and metrics for connection time, reply delay, time to first transcript, interruptions and a cost estimate. Reply delay runs from the end of speech the provider reports to the first sign of its reply (a start-of-sound signal, audio or words), not to the moment your speakers play it. GPT-Live reports no end of speech, so its reply delay is measured for typed messages only.
- **Settings from each engine's capability table**: the settings every voice API shares and the ones only one engine has, drawn by the same screen. An **i** beside each setting says what it does.
- **Voice mode**: a full-screen conversation drawn from the real audio, with the logo's flame whose mouth bars follow the model's voice, rings for the model and your microphone, ripples on each burst of speech, and optional captions.
- **Session history in the browser**: each session is saved with its conversation, settings, metrics and raw events (never the key or audio), the latest 30 are kept, and a record can be reopened or copied as JSON.
- **Keys stay between you and the provider**: there is no server of ours in between. A typed key lives in `sessionStorage` unless you choose to remember it, and is used only to get a short-lived token (Gemini Live, OpenAI Realtime) or to create the session (GPT-Live).
- **Embeddable component**: `mountPlayground` draws everything in a Shadow DOM that follows the width of its box, with `--nunchi-*` colors and fonts, `::part()` styling, replaceable text, its own storage prefix and `destroy()`.
- **Host control**: a host page can hand in keys, short-lived tokens or an SDP exchange on its own server (`credentials`), presets, the platform and model list with prices (`catalog`), field rules (`fields`), first settings and feature switches, and gets settings changes and finished sessions back. A locked field keeps the host's value whatever a preset, the first settings or applied settings say. Each engine declares the credentials it accepts (`credentialKinds`).
- **npm package `nunchi-voice`** with four entry points and type declarations: the whole playground, the engine without a screen (`nunchi-voice/engine`), audio helpers (`nunchi-voice/audio`) and screen parts as their own components (`nunchi-voice/components`). They share code through chunks and load from a CDN or a bundler (`assetBaseUrl`).
- **English and Korean**: every text on the screen is in both languages. A button switches and the choice is remembered, and a host can change any text or add a language (`strings`).
- **Phones and themes**: tabs on narrow screens, room for the conversation on a phone held sideways in Safari, Korean text that wraps between words, and light and dark themes that follow the system or a one-click switch.
- **Resilience**: where site storage is blocked the playground keeps keys and preferences in memory for the visit, a failed session lets go of the microphone and the connection at once, and secrets in server events are masked in the log.
- **Sessions that end cleanly**: a session that fails, or that the provider ends, goes back to Start by itself with the reason on the screen. Stopping GPT-Live says goodbye first (`session.close`) and waits a moment for the provider's last usage numbers; a second press ends it at once. Stopping while a session is still connecting drops the request in flight and sends none after it.
- **Errors in plain words**: a refused, missing or busy microphone, a request the browser could not get through (with a hint to check the key, because some providers refuse a wrong key in a way a web page cannot read), and a credential an engine cannot use each have their own sentence in the page language.
- **Checks you can run**: `npm test` runs every engine end to end against stand-in servers, `npm run check:browser` does the same in headless Chrome over real WebRTC and a real microphone worklet, and `npm run check:live` holds one short conversation per engine with the real providers, keeping the key out of the browser by default.
