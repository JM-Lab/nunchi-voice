# Embed Nunchi Voice in your page

The playground is a component. The page in this repository is just one host for it. The short version is in the [README](../README.md#use-it); this page has every option.

## Load it

**The whole page in one tag.** This fills the page, or draws in the element whose id is `nunchi-voice` if there is one, and keeps the presets people save in their browser:

```html
<script type="module" src="https://cdn.jsdelivr.net/npm/nunchi-voice@0.1/dist/auto.js"></script>
```

**With options, from a CDN.** The style sheet, the microphone worklet and the demo voice are loaded from the same folder. Pin an exact version in production.

```html
<div id="voice-lab" style="height: 720px"></div>
<script type="module">
  import { mountPlayground } from 'https://cdn.jsdelivr.net/npm/nunchi-voice@0.1/dist/nunchi-voice.js';
  mountPlayground(document.getElementById('voice-lab'));
</script>
```

**From npm**, with types included:

```bash
npm install nunchi-voice
```

```js
import { mountPlayground } from 'nunchi-voice';
```

A bundler moves `nunchi-voice.js` away from its files, so copy `node_modules/nunchi-voice/dist/` to your site and pass that folder as `assetBaseUrl`, or point `assetBaseUrl` at the CDN folder above.

**Self-hosted**, with a host app that hands in keys, presets and limits:

```html
<link rel="modulepreload" href="https://your.site/tools/nunchi-voice/nunchi-voice.js">
<div id="voice-lab" style="height: 720px"></div>
<script type="module">
  import { mountPlayground } from 'https://your.site/tools/nunchi-voice/nunchi-voice.js';

  const playground = mountPlayground(document.getElementById('voice-lab'), {
    language: 'en',
    storagePrefix: 'voice-lab',
    strings: { en: { 'app.title': 'Voice Lab' } },
    credentials: {
      google: async ({ model, sessionRequest }) => ({ token: await myServer.geminiToken(model, sessionRequest) }),
    },
    catalog: { platforms: ['google'] },
    fields: { 'gemini-live': { voice: { options: ['Kore', 'Puck'], default: 'Puck' }, instructions: { locked: true, default: 'Answer in one short sentence.' } } },
    presets: await myServer.presets(),
    onSavePreset: (preset) => myServer.savePreset(preset),
    onDeletePreset: ({ id }) => myServer.deletePreset(id),
    onSessionEnd: (record) => myServer.saveRecord(record),
  });
</script>
```

## Use your own prices

The cost is counted with the prices in this release. To correct one, or to add a model that is not in the table, give a table of your own:

```json
{ "pricesDate": "2027-01-15", "prices": { "gpt-live-1.2": { "activePerMinute": 0.04, "standbyPerMinute": 0.02, "minimumBilledSeconds": 15 } } }
```

A model in it takes the place of the whole built-in entry, so write everything it has, here also the shortest time that is billed. The names of the rates are the ones in `MODEL_PRICES` in `src/data/engines.js`. `pricesDate` is any text you want to see beside the cost.

| You use | Give the prices as |
| --- | --- |
| `npx nunchi-voice` | `npx nunchi-voice --prices my-prices.json`. With a mistake in the file the command says where it is and does not start. |
| the whole page, from a copy of `dist/` on your site | `prices.json` beside `auto.js`. The build writes it with every built-in price, so change the numbers there. Replace it when you put up a new version, or its old prices win over the new ones. With the script tag from a CDN this file is not yours to change: copy `dist/`, or use `mountPlayground`. |
| `mountPlayground` | `catalog: { prices, pricesDate }` at the start, and `setPrices({ prices, pricesDate })` later |

The page reads the file when it opens and each time the person comes back to its window, so an edit counts without a reload. What a session has used so far keeps the price it was counted with, and only what comes after gets the new one; the metrics then show a line for each. A file that is gone or cannot be read changes nothing, a model with a mistake keeps its built-in price, and the browser console says which.

## Give the model your tools

```js
mountPlayground(element, {
  tools: [{
    name: 'get_order',
    description: 'Looks up an order by its number.',
    inputSchema: { type: 'object', properties: { number: { type: 'string' } }, required: ['number'] },
    annotations: { readOnlyHint: true },
    run: ({ number }, { signal }) => fetch(`/orders/${encodeURIComponent(number)}`, { signal }).then((response) => response.json()),
  }],
  mcpServers: [{ name: 'Shop', url: 'https://mcp.your.site/mcp', headers: { Authorization: `Bearer ${sessionToken}` } }],
  features: { sampleTools: false, mcpServers: false },
});
```

- A function runs at once. Give it `approval: 'ask'` to ask the person first. One with `annotations: { destructiveHint: true }` asks unless you set `approval` yourself.
- A tool of an MCP server runs at once only when the server marks it `readOnlyHint`. The person can change that for each tool.
- A header value is in your page, where the person can find it. Use a token that belongs to that person and expires soon, never a secret of your company.
- The person can still turn a tool off. `onToolSetupChange` hands you the choice, without any header.

### Which MCP servers work

The page connects to them by itself, through MCP Proxy Web, which runs in the page. It is not `mcp-proxy`, a program you start on your computer.

- **Streamable HTTP only.** A browser cannot start a stdio program; `supergateway` or `mcp-proxy` can put one behind HTTP.
- **The server must allow your page's origin** (CORS). This [guide](https://github.com/JM-Lab/mcp-inspector-web/blob/main/docs/cors.md) lists the headers.
- **For a server on `http://localhost`, open your page from `localhost` too.** From a public `https` page, Chrome may ask for permission and Safari blocks it.

## Open from a link

A link can choose the model and name MCP servers, so that whoever opens it can try them by voice:

```text
https://jmlabdev.com/nunchi?model=gpt-realtime-2.1&r=com.microsoft/microsoft-learn-mcp
```

| In the address | |
| --- | --- |
| `model` | the model to choose |
| `r` | an MCP server by its name in the [official MCP registry](https://registry.modelcontextprotocol.io), which is asked for its address when the link is opened |
| `u` | an MCP server by its address. `https://` can be left out. |

`r` and `u` can be repeated, up to five servers in all. The full page (`nunchi-voice/auto`, `npx nunchi-voice`) reads them by itself. The links it shares open at its own address, or at `jmlabdev.com/nunchi` when it runs on `localhost`, where nobody else could open them. On your own page, pass them on:

```js
import { mountPlayground, readSetupLink } from 'nunchi-voice';

mountPlayground(element, {
  setupLink: readSetupLink(location.search),
  sharePageUrl: 'https://your.site/voice',
});
```

- **A link connects nothing by itself.** The conversation opens with a list of what the link chose and what is still missing: each server with its address and a button to connect it, its sign-in or token, and the API key. A server that cannot be connected says why.
- **A link carries no key, token or header.** Nothing like that is read from the address either.
- **What the link can do is up to your page.** With `features: { mcpServers: false }` it only chooses the model, and with `mcpRegistry: false` it cannot name a server of the registry. `mcpRegistryUrl` is asked in place of the official one.
- **With `sharePageUrl` the settings have a share button.** It copies the link, or a badge for a README as Markdown or HTML. Servers that only this computer or network can open stay out, and so do addresses with a query, which can hold a key. A key in the path of an address is not noticed, so read the link before you share it.

## Use the parts on their own

Besides `nunchi-voice/auto` (the tag above), the package has five entry points. The whole playground is one of them; the engine, the audio helpers, each screen part and MCP Proxy Web can be used without it.

| Import | What it gives you |
| --- | --- |
| `nunchi-voice` | `mountPlayground`: the whole screen. `readSetupLink`: reads [a link](#open-from-a-link) |
| `nunchi-voice/engine` | `ADAPTERS`, `findAdapter`, `PLATFORMS`, `createSession`, `createLiveTransport`, `liveAudioDelivery`, `createDemoTransport`, `loadDemoVoice`, `createSampleTools`, `defaultSettings`, `sanitizeSettings`, `createMetrics`, `createSessionRecorder`, `createPriceBook`, `readPrices`, `priceUsage`, `MODEL_PRICES`, `PRICE_TABLE_DATE`: one client for every engine, no screen |
| `nunchi-voice/audio` | `createSessionAudio`, `openMicrophone`, `microphoneConstraints`, `MICROPHONE_FIELDS`, `createPcmPlayer`, `startPcmCapture`, `createStreamMonitor`, `createLevelAnalyser`: playback, microphone and level meters |
| `nunchi-voice/components` | `mountConversation`, `mountEventLog`, `mountMetrics`, `mountWaveform`: each screen part in its own Shadow DOM, with the same colors, text and themes as the playground. `mountUsage`: the [Usage screen](#show-what-was-used) on a page of its own |
| `nunchi-voice/mcp-proxy` | MCP Proxy Web, `createMcpProxy`: offers the tools of MCP servers and of your page to a model as function tools. MCP servers also need `mcp-inspector-web` 0.1.6 or later, passed as `loadInspector`: an earlier one connects a server that a link to your page names (`?u=`). The server window changes its words while it is open from 0.1.7 on |

```js
import { createDemoTransport, createSession, defaultSettings, findAdapter } from 'nunchi-voice/engine';
import { mountConversation, mountEventLog } from 'nunchi-voice/components';

const adapter = findAdapter('gemini-live');
const session = createSession({ adapter, settings: defaultSettings(adapter.fields), transport: createDemoTransport(adapter.id) });
mountConversation(document.getElementById('chat')).connect(session);
mountEventLog(document.getElementById('log')).connect(session);
session.start();
```

To follow what a session costs, pass `priceBook: createPriceBook()` to `createSession` and listen to its `cost` event. It holds the built-in prices of every model that is billed, also the one that writes down your speech and the one behind GPT-Live, and takes your own as `createPriceBook({ prices, pricesDate })`, or later with its `set({ prices, pricesDate })`. `readPrices(given)` checks such a table and lists its `problems`, and `priceUsage(usage, price)` prices one amount of usage, for example of an old record with a corrected price. `session.cost()` gives the whole sum at any time: `dollars`, `isPartial` (some of what was used has no known price, so the real cost is higher than `dollars`; when nothing could be priced, `dollars` is `null` and `isPartial` is `false`), and `parts`, one line per model with its `usage`, the `price` it was counted with, `pricesId` and `pricesDate` of that price table, its `dollars`, and in `missing` the rates that were not known. `mountMetrics` shows the same lines. The older `prices` option knows the price of the voice model only.

A real connection needs a microphone and somewhere to play the answer. An engine sends its voice either as a WebRTC stream or as PCM chunks inside events (`liveAudioDelivery(adapter)` says which), and this wiring covers both, so the same code runs every engine:

```js
import { createLiveTransport, createSession, defaultSettings, findAdapter, liveAudioDelivery } from 'nunchi-voice/engine';
import { createSessionAudio, openMicrophone } from 'nunchi-voice/audio';

const adapter = findAdapter('gemini-live');
const audio = createSessionAudio();
audio.beginLive();
if (liveAudioDelivery(adapter) === 'pcm') audio.beginPcmPlayback();
const transport = createLiveTransport(adapter, {
  getCredential: () => ({ apiKey }),
  openMicrophone: () => openMicrophone({ echoCancellation: true, noiseSuppression: true, autoGainControl: true }),
  audioContext: audio.liveContext(),
  onRemoteStream: (stream) => audio.attachRemoteStream(stream),
});
const session = createSession({ adapter, settings: defaultSettings(adapter.fields), transport });
session.on('audio', ({ pcmBase64 }) => audio.enqueuePcm(pcmBase64));
session.on('event', (event) => {
  if (event.type === 'interrupted') audio.flush();
  if (event.type === 'state' && ['failed', 'closed'].includes(event.state)) audio.end();
});
session.start();
```

To let the model call tools, pass `tools` and answer each `tool.call` event. Any function tool works, and `nunchi-voice/mcp-proxy` can supply and run them:

```js
const session = createSession({ adapter, settings, transport, tools: proxy.tools() });
session.on('event', async (event) => {
  if (event.type === 'tool.call') session.answerTool(event.callId, await proxy.call(event.name, event.args, { callId: event.callId }));
  if (event.type === 'tool.cancel') event.callIds.forEach(proxy.cancel);
});
```

`getCredential` returns the same `{ apiKey }`, `{ token }` or `{ exchangeSdp }` as the `credentials` [option](#options). A session that fails or that the provider ends reaches `failed` or `closed` by itself, so that is the one place to tidy up. Every part has `destroy()`, and `connect()` again to follow a new session. Types ship with each entry.

## Show what was used

The **Usage** screen of the playground shows what live sessions used in this browser: cost, tokens and time by date and model, a table with the cost per minute, a CSV file with one line for each billed model of a session, and a button that deletes it all. Drag over dates in the chart to zoom into them, or press one date to see its hours; **Back** returns one step and **Reset** all the way. Press a model to see its numbers alone. Below that it lists every session, also failed ones and the demo, which has no cost: they follow the dates and the model, and you can filter them by error, search in their events, and open one to read its raw log. A session that a comparison opened is there with its cost only, once the provider has reported what it used. It follows a running conversation, also one in another tab. A host can leave the screen out with `features: { usage: false }`.

To put the same screen on a page of its own, use `mountUsage`:

```js
import { mountUsage } from 'nunchi-voice/components';

const usage = mountUsage(document.getElementById('usage'), { storagePrefix: 'voice-lab' });
```

Give it the `storagePrefix` of your playground, and the same `localStorage` and `indexedDB` if you pass them there. It also takes `language`, `strings`, `theme` and `assetBaseUrl`, and has `destroy()` and a `title` in its language for the title of your page. Its part to style is `usage`. To keep the filters in the address of your page, or to lead from a session to its conversation:

| Option | |
| --- | --- |
| `onOpenRecord` | gives each saved session a button that opens its conversation, and is called with the id of the session. Show your playground there and call `playground.openRecord(sessionId)`. |
| `view` | what to open with: any of `{ period, zoom, model, onlyErrors, session }`. `period` is `today`, `week`, `month` or `all`. `zoom` lists the ranges zoomed into, the latest last, each as `{ from, to }` with the local dates of two columns in the chart (`2026-12-31`, hours such as `2026-12-31T09`, or months such as `2026-12`). `model` is the model to show alone, and `session` is the id of a session to open. |
| `onViewChange` | called with all of these when the person changes one |

## Layout

It renders inside a Shadow DOM, so your page's CSS does not reach in and its CSS does not leak out. The layout follows the width of its box (container queries), not the screen, so a 700 px box gets the tabbed layout. Give the element a height.

## Options

| Option | Default | |
| --- | --- | --- |
| `language` | the saved choice, then English | the language to open in: `'en'`, `'ko'`, or any language you add in `strings`. When given, it wins over the saved choice. |
| `strings` | none | `{ [language]: { key: text } }` over the built-in text, see `src/i18n/en.js` for the keys. A new language falls back to English for keys you leave out; give it a `language.name`. The demo script and voice exist in English and Korean, and other languages play the English demo. For a text of the MCP server window, put `mcpWindow.` before its name in the [`ui` of MCP Inspector Web](https://github.com/JM-Lab/mcp-inspector-web/blob/main/src/strings.js), such as `'mcpWindow.tokenNote'`. |
| `theme` | the system's | `'light'` or `'dark'` until the user picks one |
| `storagePrefix` | `nunchi-voice` | keeps typed keys, preferences, history and usage of two playgrounds apart |
| `assetBaseUrl` | the folder of `nunchi-voice.js` | where `style.css`, the microphone worklet and the demo voice live |
| `localStorage`, `sessionStorage` | the browser's | any object with `getItem`, `setItem`, `removeItem`, for choices and typed keys |
| `indexedDB` | the browser's | where the session history goes (the latest 500, each with its last 3,000 events), in a database named `<storagePrefix>-sessions`, and what live sessions used, in `<storagePrefix>-usage`: the time, model, amounts, price and cost of each, never what was said. Both are written while a session runs, so they stay when the tab is closed, and the usage also stays when the session is deleted from the history. The comparisons go to `<storagePrefix>-comparisons`, with their recorded questions. `null` keeps all three in memory until the page is left, so the Usage screen covers this visit only. When you pass your own `localStorage` and nothing here, they stay in memory too, so no conversation is written where you did not ask for it. `features: { history: false }` keeps none of them. Take each record with `onSessionEnd` to keep it yourself. |
| `credentials` | none | `{ [platformId]: value or function }`. A function is called at every live start with `{ platformId, adapterId, model, sessionRequest, signal }` (`signal` aborts when the person stops before the answer comes) and returns `{ apiKey }`, `{ token }`, or `{ exchangeSdp }`: a function that sends the browser's SDP offer to your server and returns the SDP answer (WebRTC engines). A platform listed here never asks for a key and nothing is stored. |
| `catalog` | built-in | `{ platforms, models, prices, pricesDate }`: which platforms and in what order, the model list per platform (`'id'`, or `{ id, adapterId }` for a new name on a platform with two engines), and [your own prices](#use-your-own-prices) per model |
| `fields` | built-in | `{ [adapterId or 'microphone']: { [fieldKey]: { options, default, min, max, step, hidden, locked } } }`. `hidden` still sends the value, `locked` shows it but neither the person nor a preset, `initial` or `applySettings` can change it (set its value with `default`), and `options` on a free text field (voice, transcription model) turns it into a closed list. |
| `initial` | defaults | a settings snapshot to start from |
| `setupLink` | none | `{ model, servers }` of a link that was opened, as `readSetupLink(location.search)` gives it. See [Open from a link](#open-from-a-link). |
| `sharePageUrl` | none | the address of a page that opens such links. Gives the settings a share button, for a link and a badge of the chosen model and servers. |
| `presets` | none | `[{ id, name, common, engines, platformId?, model? }]`, listed after the built-in presets in a picker above the platform. `common` holds the shared settings (`instructions`, `language`, `prefixPaddingMs`, `silenceDurationMs`) and `engines` each engine's own (`{ 'gemini-live': { voice: 'Puck' } }`). Without `platformId` or `model` a preset keeps the engine that is chosen. Choosing a preset resets everything it leaves out to the defaults, so one without `instructions` empties the system prompt. The component never saves presets itself. |
| `features` | all on | `{ keyInput, demo, history, comparison, usage, dictation, about, defaultPresets, tools, sampleTools, mcpServers, mcpRegistry }`. With `demo: false` the recorded sample conversation is left out and only the live API is offered, which is what a page people work with wants. With `comparison: false` there is no Compare screen, and its code is never loaded. With `usage: false` there is no Usage screen, while what was used is still kept, and is shown and deleted with `mountUsage`. With `dictation: false` there is no microphone beside the message box, so no sound goes to the speech recognition of the browser from there. With `history: false` neither sessions nor comparisons are kept after the page is left, and there is no Usage screen. With `keyInput: false` keys only come from `credentials`; with `defaultPresets: false` only your presets are listed; with `tools: false` there is no tools group and nothing is declared to the model. `sampleTools: false` leaves out the three sample tools, `mcpServers: false` lets nobody add a server so that only yours in `mcpServers` are used, and `mcpRegistry: false` takes the registry search out of the server window, and the servers' icons with it. |
| `tools` | none | functions of your page the model can call: `[{ name, description, inputSchema, annotations, approval, run }]`, on from the start. See [Give the model your tools](#give-the-model-your-tools). |
| `mcpServers` | none | MCP servers to connect when a live session starts: `[{ url, name, desc, icon, headers, timeouts }]`, on from the start. `icon` is an `https` address of a picture for the server. The values of `headers` are never shown, stored or handed back. |
| `mcpRegistryUrl` | the official registry | the address of another registry to search in the server window |
| `mcpOAuth` | none | `{ clientName, clientMetadataUrl }` for the sign-in to MCP servers, as MCP Inspector Web takes it. A sign-in comes back to the address of the page without the query it had (`?product=5` is gone), with `code` and `state` in its place. They are taken out of it, so do not use `code`, `state`, `error`, `iss` or `session_state` for a page of your own. If the login of your own site comes back to the same page, read them before you mount the playground. |
| `toolSetup` | none | which MCP servers and tools are on, as `getToolSetup()` or `onToolSetupChange` gave it. Without it the sample tools are off, and your own `tools` and `mcpServers` are on. Saved servers connect when a live session starts, not when the page opens. |
| `onToolSetupChange` | none | called with the tool setup whenever it changes. Save it and pass it back as `toolSetup`. It holds no header, and no query of an address, but the path of a server's address is in it as it is: treat it as a secret when a key is part of that path. |
| `onLanguageChange` | none | called with the new language, `'en'` for example, when the person switches it with the button |
| `onSettingsChange` | none | called with a snapshot whenever the person changes a setting or picks a preset |
| `onSavePreset` | none | shows a save button. The person names the preset and you get the current snapshot with its `name`; call `setPresets` to list it. A profile saved from the Compare screen comes with `keepsModel: true`: keep its `platformId`, `adapterId` and `model` too, so that the preset brings its model back. |
| `onDeletePreset` | none | shows a delete button on your presets (not the built-in ones) and hands you `{ id, name }` |
| `onSessionEnd` | none | called with each finished session record that has at least one turn, note or billed model (no key, no audio; `cost` is the estimate in dollars or `null`, and `costParts` holds the `parts` of `session.cost()` behind it; a tool call that the person allowed or declined has `approval`: `by` is `voice` or `button`, `decision` is `once`, `session`, `deny` or `none` (the question closed without a clear answer), and `words` holds what was said; values under names like `password` or `token` are replaced with `[REDACTED]`). The sessions a comparison opens do not come here, live ones included |

## Methods

`setLanguage('ko')` changes the language and nothing but the words: a running session, the log and what was typed stay. It returns `false` for a language the playground does not have, and does not change the saved choice.

`getSettings()` returns a snapshot `{ platformId, adapterId, model, common, engines, settings, microphone }`, the same shape as a preset and never with a key. `settings` is what the chosen engine will actually use: its defaults, then `common`, then its entry in `engines`. A snapshot with only a flat `settings` object is read too. `applySettings(snapshot)` applies a whole snapshot while no session runs (a setting it leaves out goes back to its default, while microphone values are merged into the current ones) and returns `false` during a session or for anything that is not an object. `openRecord(id)` shows a session of the history, by the `id` of its record, and resolves to `false` when it is not there, or while a session runs or a comparison is being answered. `setPresets(list)` replaces the preset list. `setPrices({ prices, pricesDate })` replaces the prices you gave before, also during a session, and returns a list of what it could not use (empty when all is well); `setPrices(null)` goes back to the built-in ones. `getToolSetup()` and `applyToolSetup(toolSetup)` read and change which tools are on; a session keeps the tools it started with. `destroy()` removes the playground, stops any session and drops its listeners; the element keeps an empty shadow root, so mount again into the same element or use a new one.

## Colors, fonts and parts

Colors and fonts are CSS variables you set on the element: `--nunchi-accent`, `--nunchi-accent-fill`, `--nunchi-accent-text`, `--nunchi-bg`, `--nunchi-panel`, `--nunchi-text`, `--nunchi-muted`, `--nunchi-line`, `--nunchi-user-bubble`, `--nunchi-model-bubble`, `--nunchi-user-color`, `--nunchi-model-color`, `--nunchi-warn`, `--nunchi-danger`, `--nunchi-danger-fill`, `--nunchi-shadow`, `--nunchi-radius`, `--nunchi-radius-small`, `--nunchi-font`, `--nunchi-font-size`, `--nunchi-mono-font`. Use `light-dark(light, dark)` for a value that should change with the theme.

Parts can be styled from outside with `::part()`. The buttons are `session-toggle`, `try-demo`, `voice-open`, `dictate`, `compare-record`, `screen-switch`, `connection-switch`, `history-toggle`, `about-toggle`, `theme-toggle`, `language-toggle` and `share-open`. The areas are `title`, `settings`, `setup-guide`, `conversation`, `session-cost`, `metrics`, `event-log`, `history`, `voice-mode`, `key-dialog`, `share-dialog`, `comparison`, `comparison-report`, `profile-dialog` and `usage`. The buttons in the list of a link are `guide-key`, `guide-start`, and for each server `guide-connect-0` and `guide-open-0`, counted from 0. Each tool call in the conversation is a `tool-card`.

## Keep the real key on your server

With a short-lived token from your server, the real key never reaches the browser.

- Gemini Live: your server calls `POST https://generativelanguage.googleapis.com/v1beta/auth_tokens` with its key (`x-goog-api-key`) and returns the `name` it gets as `{ token }`. The playground then connects to `BidiGenerateContentConstrained` with `access_token`. Checked with a real key on 2026-11-26. A typed `{ apiKey }` takes the same road: the browser buys a one-use token with the key first (30 minutes of talk, one minute to connect, no setup lock), so the key never goes into the socket address. If that call fails the session stops with the reason; it never falls back to `?key=`.
- OpenAI Realtime: your server creates a client secret with `POST /v1/realtime/client_secrets` (`sessionRequest.body` is the exact body the playground would send) and returns its `value` as `{ token }`. The playground skips that call, connects with the token and sends its settings as `session.update`. Built from the docs, not yet confirmed with a real key. It can also take `{ exchangeSdp }` like GPT-Live, which is confirmed with a real key (2026-12-23).
- OpenAI GPT-Live: return `{ exchangeSdp: (offerSdp) => answerSdp }`. Your server posts `{ ...sessionRequest.body, transport: { type: 'webrtc', sdp: offerSdp } }` to `POST https://api.openai.com/v1/live/sessions` with its key and returns `transport.sdp` from the reply. This is the flow in OpenAI's GPT-Live WebRTC guide, and the key never reaches the browser. Confirmed with a real key on 2026-12-23.

## Typed keys

A typed key is kept in `sessionStorage` until the tab is closed. Scripts on your page can read it there. Pass `credentials` and set `features: { keyInput: false }` so no key is ever typed into your page, or put the playground on its own subdomain and embed it with `<iframe src="https://voice.your.site/" allow="microphone">`.

## Content security policy

Your page's content security policy must allow `connect-src https://api.openai.com https://generativelanguage.googleapis.com wss://generativelanguage.googleapis.com` plus the origin that hosts the files (the demo voice, and `prices.json` for the whole page, are fetched from there), and scripts and styles from that origin. To let people connect MCP servers, also allow the addresses of those servers: `https:` for any public one, and `http://localhost:* http://127.0.0.1:*` for the ones on their own computer. The registry search in the server window needs `https:` too. The window shows each server's icon from that server's own site: allow `img-src https:` for them, or initials are shown instead. With `features: { tools: false }` none of this is needed.
