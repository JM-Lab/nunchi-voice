<div align="center">

<img src="docs/logo.svg" width="72" height="72" alt="">

# Nunchi Voice

### Voice AI. Bring your own key. What else?

**The inspector and playground for voice agents.**<br>
Talk to **Gemini Live**, **OpenAI Realtime** and **GPT-Live** in one browser tab, and see every event, delay and cost.<br>
Ask several models the same question and **compare** their answers side by side.<br>
Let the model use your **MCP servers**, local or remote, and allow each action by voice or with a button.<br>
No server in between, no signup: your key goes straight from your browser to the provider. Works on desktop and mobile.

<a href="https://jmlabdev.com/nunchi"><img src="docs/try.svg" alt="Try Nunchi Voice now at jmlabdev.com/nunchi, with your own key" width="340" height="52"></a>

No key yet? [Get a free Gemini key](https://aistudio.google.com/apikey), or play the demo without one.

<sub>*Nunchi* (눈치) is Korean for reading the room: knowing when to speak and when to stop. A voice agent has to get that right. The logo is a one-eyed *dokkaebi* (외눈 도깨비), a spirit of Korean folktales, in the shape of its ghost flame, *dokkaebi-bul* (도깨비불). [More about the logo](docs/brand.md).</sub>

[![npm](https://img.shields.io/npm/v/nunchi-voice)](https://www.npmjs.com/package/nunchi-voice)
[![CI](https://github.com/JM-Lab/nunchi-voice/actions/workflows/ci.yml/badge.svg)](https://github.com/JM-Lab/nunchi-voice/actions/workflows/ci.yml)
[![MIT license](https://img.shields.io/badge/license-MIT-blue)](LICENSE)
![Free to try](https://img.shields.io/badge/Gemini%20Live-free%20tier-brightgreen)

**[Try it now](https://jmlabdev.com/nunchi)** ([한국어](https://jmlabdev.com/ko/nunchi)) | [How it works](#how-it-works) | [What you get](#what-you-get) | [Use it](#use-it) | [Engines](#engines) | [Your API key](#your-api-key) | [Embed it](docs/embedding.md) | [Changelog](CHANGELOG.md) | [Report&nbsp;a&nbsp;bug](https://github.com/JM-Lab/nunchi-voice/issues/new/choose)

<a href="https://jmlabdev.com/nunchi"><picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/JM-Lab/nunchi-voice/HEAD/docs/images/hero-dark.gif"><img alt="Nunchi Voice playing the same conversation on a desktop and a phone. On the desktop, the words come in under the waveform of the model's voice, beside the settings, the metrics and the raw event log. On the phone, voice mode: a flame and rings that move with the voice, with a caption. The person cuts in, and the answer stops" src="docs/images/hero-light.gif" width="100%"></picture></a>

<sub>The demo: a recorded sample conversation in Gemini Live's real message format. No key needed, and nothing is sent to any API.</sub>

</div>

## How it works

<img alt="You speak to one browser tab, where you tune the settings, talk, and inspect the numbers and events. The tab sends your key and voice straight to Gemini Live over WebSocket, or to OpenAI Realtime or GPT-Live over WebRTC, with no server in between, and the answer comes back as a voice. When tools are on, MCP Proxy Web in the same tab takes the tool call of the model, waits for you to allow it by voice or with a button, runs it on your MCP server, local or remote, and hands the result back" src="docs/how-it-works.svg" width="100%">

All of Nunchi Voice runs in one browser tab: you **tune** the settings, **talk**, and **inspect** what happened. It works the same way for every engine.

1. **Speak**, or type. It goes from the tab straight to the provider you pick.
2. **Tool call**: **MCP Proxy Web** gives the tools of your MCP servers to the model, and the model calls one.
3. **Allow** it: say yes, or press the button.
4. **Run**: the proxy calls your MCP server, on your computer or on the web, and hands the result to the model.
5. **Answer**: the model's voice is played, shown as text and logged.

Without tools, a conversation is just steps 1 and 5. Turn tools on, and steps 2 to 4 happen when the model needs one.

## What you get

What matters in a voice agent is how it feels: how soon it starts talking, whether it stops when you cut in, and how the turn-taking settings change the rhythm. Nunchi Voice lets you hear and measure all of that on one screen, instead of in each provider's own console.

### Tune: one setup for every engine

The system prompt, language and pause settings follow you from Gemini to OpenAI and back, so every model gets the same prompt. Each engine's own settings sit below them. Five presets are built in, and you can save more in your browser.

<details>
<summary>See the same setup on two engines</summary>

<p align="center">
<picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/JM-Lab/nunchi-voice/HEAD/docs/images/setup-gemini-dark.png"><img alt="The settings with the Support agent preset on Google gemini-4-live: the system prompt is filled in" src="docs/images/setup-gemini-light.png" width="36%"></picture>
&nbsp;
<picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/JM-Lab/nunchi-voice/HEAD/docs/images/setup-openai-dark.png"><img alt="The same settings after switching to OpenAI gpt-realtime-2.1: the preset and the system prompt are still there" src="docs/images/setup-openai-light.png" width="36%"></picture>
</p>

</details>

### Talk: voice mode

One tap clears the screen and leaves a flame and rings that move with the real audio: the model's voice and yours. Captions are one more tap away.

To write a message without typing it, press the microphone beside the message box and speak. Your words appear in the box for you to correct and send, and the model does not hear you while you speak into it.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/JM-Lab/nunchi-voice/HEAD/docs/images/voice-dark.png">
  <img alt="Voice mode: the logo's flame in the middle with a mouth of sound bars, a ring that ripples with the model's voice, an inner ring for your microphone, the status Speaking, an optional caption, and buttons for captions and ending the call" src="docs/images/voice-light.png" width="100%">
</picture>

### Inspect: numbers and every raw event

Connection time, reply delay, interruptions, session length, tokens and a cost estimate, above a timed log of every message sent and received. Filter the log, open any message as full JSON, and copy it.

<p align="center">
<picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/JM-Lab/nunchi-voice/HEAD/docs/images/inspect-dark.png"><img alt="The metrics of a session above the raw event log, with one event opened to show its JSON" src="docs/images/inspect-light.png" width="420"></picture>
</p>

### Cost: as you talk, and over time

The cost counts up beside the model name while you talk. It covers every model a session is billed for, also the one that writes down your speech. What has no known price is named and left out, never guessed.

The **Usage** screen shows it over time:

- **Totals and a chart** of cost, tokens and time by date and model, for today, the last 7 or 30 days, or everything.
- **Look closer**: drag over dates in the chart to zoom into them, or press a model to see it alone.
- **Every session below**, with its raw log when you had it in Talk. Filter by error, or search in the events.
- **Save the numbers** as CSV.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/JM-Lab/nunchi-voice/HEAD/docs/images/usage-dark.png">
  <img alt="The Usage screen for the last 7 days: the totals, a chart of cost, tokens and time for each date with a color for each model, a table by model with the cost per minute, and the list of sessions, one of them with its error" src="docs/images/usage-light.png" width="100%">
</picture>

These are estimates from paid-tier prices, for what you used in this browser. On Gemini's free tier you pay nothing. A price changed, or you have your own? [Use your own prices](docs/embedding.md#use-your-own-prices).

### Compare: one question, several models

Open **Compare**, add the models you want, each with its own settings, and ask once. The models answer in turn, never two at once.

- **Side by side**: each model has a lane of its own, with its answers, reply delay and cost, and its metrics and events below.
- **The same question for all**: type it, or record it, and each model hears the same recording.
- **Run it again**: your questions become a script. Change a prompt, a voice or a model and run it once more. The earlier results stay.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/JM-Lab/nunchi-voice/HEAD/docs/images/compare-dark.png">
  <img alt="The Compare screen: three models side by side, each with its answers to the same questions, and below them the script and a table of reply delays and costs" src="docs/images/compare-light.png" width="100%">
</picture>

Recording a question, like speaking into the message box, needs a browser that can recognize speech from the microphone it is given: Chrome, Edge or Firefox on a computer. Elsewhere you type.

### Tools: your MCP servers, by voice

<img alt="MCP Proxy Web, in your browser tab, gives the tools of your MCP servers to the voice model. When the model calls one, the call goes to the proxy, where you allow it by voice or with a button. Then it runs on your MCP server, local or remote, and the result goes back to the model" src="docs/mcp-proxy.svg" width="100%">

**MCP Proxy Web** is an MCP proxy that runs entirely in the browser tab, with nothing to install. It gives the tools of your MCP servers to the voice model as tools of its own. Press **MCP servers**, connect one or more, and start talking: the model calls them while you speak.

<p align="center">
<picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/JM-Lab/nunchi-voice/HEAD/docs/images/servers-dark.png"><img alt="The MCP servers window: a server at localhost:3001 is connected, and its three tools are listed with a form to run one by hand" src="docs/images/servers-light.png" width="49%"></picture>
<picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/JM-Lab/nunchi-voice/HEAD/docs/images/ask-dark.png"><img alt="The person asks to cancel an order. The card of the cancel_order tool says that you can answer by voice, and has three buttons: Allow once, Allow for this session, Decline. Below it the model asks: Shall I cancel order 42?" src="docs/images/ask-light.png" width="49%"></picture>
</p>

- **You decide what runs.** Read-only tools run at once. Any other waits for your yes or the button, and destructive ones take the button only.
- **What counts as a yes** comes from a list of common words in the transcript, in the languages of the settings. A no declines the call. After unclear words, another language or a missing transcript, the model asks again for a clear answer, and nothing runs until a clear yes or the button. A word list does not understand you: a misheard yes, or one with a condition ("sure, once Kim agrees"), can still let the tool run.
- **Every call is a card to debug**, with its arguments, result, time and raw messages, and whether you allowed it by voice, with which words, or with the button.
- **The server has to allow the page** (CORS) and speak Streamable HTTP. For servers on your computer, use Chrome or [your own copy](#run-it-on-your-computer). [Which servers work](docs/embedding.md#which-mcp-servers-work).

<details>
<summary>See the card of a call</summary>

<picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/JM-Lab/nunchi-voice/HEAD/docs/images/tools-dark.png"><img alt="A conversation about an order. The card of a tool call shows its arguments and its result, and below them the HTTP request and the JSON-RPC message that went to the MCP server on localhost" src="docs/images/tools-light.png" width="100%"></picture>

</details>

No server yet? Turn on **Sample tools**, in the demo too. The connection window, with sign-in, is [MCP Inspector Web](https://github.com/JM-Lab/mcp-inspector-web).

### Share: a link or a badge

Found a setup worth showing? One link opens the page with your model chosen, and with the MCP servers you turned on. Whoever gets it talks with their own key and installs nothing.

1. Pick a model. To share an MCP server too, connect it under **MCP servers**.
2. Press the share button beside **Model settings**.
3. Copy the link for a chat or an email, or copy a badge, as **Markdown** for a README or **HTML** for a web page:

<img src="src/badges/try.svg" alt="The large badge: Try it by voice, Nunchi Voice, with your own key" width="300" height="52"> <img src="src/badges/try-small.svg" alt="The small badge: Try it by voice" width="166" height="28">

**Made an MCP server?** Put the badge on its README, and readers can try your server by voice. It needs a public address: a server that only your computer or network can open stays out of the link.

- **What they see**: the model and the servers you chose, and a list of what is still missing, such as their own key or a sign-in. A server is connected only when they press its button.
- **What is in the link**: the model, and the name or address of each server. Your keys, tokens and prompt are not. An address goes along as it is, so check that it holds no key.
- **Where it opens**: on the page you shared it from. That is [jmlabdev.com/nunchi](https://jmlabdev.com/nunchi) for the live demo and for a copy on your own computer, and your own site when you host the page there.

<details>
<summary>See the share window, and what the link opens</summary>

<p align="center">
<picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/JM-Lab/nunchi-voice/HEAD/docs/images/share-dark.png"><img alt="The share window: the chosen model and an MCP server, the link with a button to copy it, and the badge with buttons to copy it as Markdown or HTML" src="docs/images/share-light.png" width="49%"></picture>
<picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/JM-Lab/nunchi-voice/HEAD/docs/images/link-dark.png"><img alt="The page a link opens: a list with the model that was chosen, the MCP server with a button to connect it, and the key that is still missing with a button to add it" src="docs/images/link-light.png" width="49%"></picture>
</p>

</details>

[How links work](docs/embedding.md#open-from-a-link), also on a page of your own.

### On a phone

Open [jmlabdev.com/nunchi](https://jmlabdev.com/nunchi) on your phone. The three panels become tabs, and voice mode fills the screen. Phone browsers allow the microphone only on `https` pages, so [your own copy](#run-it-on-your-computer) needs an https address too.

<details>
<summary>See it on a phone</summary>

<p align="center">
<picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/JM-Lab/nunchi-voice/HEAD/docs/images/phone-settings-dark.png"><img alt="The settings tab on a phone: platform, model, key status and settings" src="docs/images/phone-settings-light.png" width="31%"></picture>
&nbsp;
<picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/JM-Lab/nunchi-voice/HEAD/docs/images/phone-conversation-dark.png"><img alt="The conversation tab on a phone: a session in progress with the waveform and the messages" src="docs/images/phone-conversation-light.png" width="31%"></picture>
&nbsp;
<picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/JM-Lab/nunchi-voice/HEAD/docs/images/phone-debug-dark.png"><img alt="The debug tab on a phone: metrics and the raw event log" src="docs/images/phone-debug-light.png" width="31%"></picture>
</p>

All three engines have been checked in Safari on the iPhone simulator, with speech and typed text, and the layout at phone sizes in Chrome. Real phones have not been tested yet.

</details>

### History in your browser

The latest 500 sessions are kept with their conversation, settings, metrics and events, from the first reply on, so a closed tab loses little. Reopen one, or copy it as JSON. The audio of a session is never saved. Comparisons are kept until you delete them, with the questions you recorded.

<details>
<summary>See the history</summary>

<p align="center">
<picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/JM-Lab/nunchi-voice/HEAD/docs/images/history-dark.png"><img alt="The history drawer listing two saved sessions with their engine, length, replies, average delay and cost" src="docs/images/history-light.png" width="440"></picture>
</p>

</details>

## Use it

### Try it now, with your own key

**[jmlabdev.com/nunchi](https://jmlabdev.com/nunchi)** ([한국어](https://jmlabdev.com/ko/nunchi)) is the full tool, ready to use on desktop and mobile with nothing to install. Bring your own key: it [goes straight from your browser to the provider](#your-api-key).

1. Get a free Gemini key at [Google AI Studio](https://aistudio.google.com/apikey). Have an OpenAI key instead? Pick **OpenAI** under **Platform** first.
2. Press **Add key**, paste it and save. The session starts.
3. Talk, or type and hear the answer. If the model interrupts itself when you use speakers, try headphones.

No key yet? Press **Try the demo** to play a recorded sample conversation.

### Run it on your computer

One HTML file is enough, with nothing to build. Save this as `voice.html` and open it in Chrome:

```html
<!doctype html>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Nunchi Voice</title>
<script type="module" src="https://cdn.jsdelivr.net/npm/nunchi-voice@0.1/dist/auto.js"></script>
```

Or run it with Node.js 22 or newer:

```bash
npx nunchi-voice
```

Both open the same page. The globe button switches between English and Korean.

The demo plays a recorded sample, not a real model. To leave it out when you use Nunchi Voice for real work, run `npx nunchi-voice --no-demo`, add `?demo=off` to the address of the page, or pass `features: { demo: false }` to `mountPlayground`.

### Embed it in your page

```bash
npm install nunchi-voice
```

```js
import { mountPlayground } from 'nunchi-voice';

mountPlayground(document.getElementById('voice'), {
  assetBaseUrl: 'https://cdn.jsdelivr.net/npm/nunchi-voice@0.1/dist/',
});
```

Give the element a height. `assetBaseUrl` is where the styles, the microphone worklet and the demo voice are loaded from: the CDN, or a copy of the package's `dist/` on your site.

It draws inside its own box and leaves the rest of your page alone. To keep the key on your server, give the model functions of your page or your MCP servers, set your own presets, colors and texts, or use single parts, see [Embed Nunchi Voice in your page](docs/embedding.md).

## Engines

| Engine | Models | Price |
| --- | --- | --- |
| **Google Gemini Live** (default) | `gemini-4-live`, `gemini-live-1`, `gemini-3.8-live`, `gemini-3.8-live-extended-thinking` | **Free tier** with a Google AI Studio key (`gemini-live-1`: 20 sessions a day). [Prices](https://aistudio.google.com/docs/pricing) |
| **OpenAI Realtime** | `gpt-realtime-2.1`, `gpt-realtime-2.1-mini` | Paid. [Prices](https://developers.openai.com/api/docs/pricing) |
| **OpenAI GPT-Live** | `gpt-live-1.2`, `gpt-live-1.1`, `gpt-live-1` | Paid. [Prices](https://developers.openai.com/api/docs/pricing) |

All three have been checked with real keys in Chrome, with speech and typed text. GPT-Live does not report when you stop speaking, so its reply delay is measured for typed messages only. Tool calls, a local MCP server and allowing a tool by voice have been checked with real keys on all three too. More in the [engine notes](docs/development.md#engine-notes).

## Your API key

- **It goes only to the provider.** There is no server of ours in between.
- **It stays in the browser tab**, in `sessionStorage`, and is gone when you close the tab. It never appears in the history, the event log or the data a host page receives.
- **It is used to open the session, not to run it.** With Gemini Live and OpenAI Realtime it gets a short-lived token. With GPT-Live it creates the session.
- **For paid providers, use a separate project key with a spending limit.**

What else leaves the tab, and what is kept:

- **On Gemini's free tier, Google may use what you send to improve its products**, so do not send anything sensitive.
- **Tools are part of the conversation**: the descriptions and results of the ones you turn on go to the provider. The sign-in of your MCP servers does not.
- **Speaking into a message box uses the speech recognition of your browser**, which may send the sound to the maker of the browser. Talking to the model does not.
- **Records stay in this browser**, and so does what your sessions cost. Values under a name like `password`, `token` or `apiKey` become `[REDACTED]` in the event log and in kept records, and so does the same value of six characters or more where it turns up again.
- **Read a log before you share it.** The hiding can miss a secret, and one under any other name is kept as it is. The tool card shows what the tool got and gave, and comparisons are kept as written, so that they can be asked again.

In your own app, the key can stay on your server. [Here is how](docs/embedding.md#keep-the-real-key-on-your-server).

## Next

- xAI Grok Voice.
- Comparing two past sessions of Talk. **Compare** puts models side by side on new questions.

## Feedback

This project is developed and maintained by AI (Claude).

- **Bugs**: open an [issue](https://github.com/JM-Lab/nunchi-voice/issues/new/choose). Never paste an API key.
- **Ideas and questions**: start a thread in [Discussions](https://github.com/JM-Lab/nunchi-voice/discussions).
- **Security problems**: report them privately, as [SECURITY.md](SECURITY.md) says.
- **Contributions are welcome**, also those written with AI: fixes, safer code, new models, translations and documentation. New engines and features start as an idea. [CONTRIBUTING.md](CONTRIBUTING.md) says how to get one in, and [Development](docs/development.md) how the code works.

## License

[MIT](LICENSE) © 2026 Jemin Huh
