<div align="center">

<img src="docs/logo.svg" width="72" height="72" alt="">

# Nunchi Voice

### Voice AI. Bring your own key. What else?

**The inspector and playground for voice agents.**<br>
Talk to **Gemini Live**, **OpenAI Realtime** and **GPT-Live** in one browser tab, and see every event, delay and cost.<br>
No server, no signup: your key goes straight from your browser to the provider. Works on desktop and mobile.

<a href="https://aljal.kr/nunchi"><img src="docs/try.svg" alt="Try Nunchi Voice now at aljal.kr/nunchi, with your own key" width="340" height="52"></a>

No key yet? [Get a free Gemini key](https://aistudio.google.com/apikey), or play the demo without one.

<sub>*Nunchi* (눈치) is Korean for reading the room: knowing when to speak and when to stop. A voice agent has to get that right.</sub>

[![npm](https://img.shields.io/npm/v/nunchi-voice)](https://www.npmjs.com/package/nunchi-voice)
[![CI](https://github.com/JM-Lab/nunchi-voice/actions/workflows/ci.yml/badge.svg)](https://github.com/JM-Lab/nunchi-voice/actions/workflows/ci.yml)
[![MIT license](https://img.shields.io/badge/license-MIT-blue)](LICENSE)
![Free to try](https://img.shields.io/badge/Gemini%20Live-free%20tier-brightgreen)

**[Try it now](https://aljal.kr/nunchi)** ([한국어](https://aljal.kr/ko/nunchi)) | [How it works](#how-it-works) | [What you get](#what-you-get) | [Use it](#use-it) | [Engines](#engines) | [Your API key](#your-api-key) | [Embed it](docs/embedding.md) | [Changelog](CHANGELOG.md) | [Report&nbsp;a&nbsp;bug](https://github.com/JM-Lab/nunchi-voice/issues/new/choose)

<a href="https://aljal.kr/nunchi"><picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/JM-Lab/nunchi-voice/HEAD/docs/images/hero-dark.gif"><img alt="Nunchi Voice playing the same conversation on a desktop and a phone. On the desktop, the words come in under the waveform of the model's voice, beside the settings, the metrics and the raw event log. On the phone, voice mode: a flame and rings that move with the voice, with a caption. The person cuts in, and the answer stops" src="docs/images/hero-light.gif" width="100%"></picture></a>

<sub>The demo: a recorded sample conversation in Gemini Live's real message format. No key needed, and nothing is sent to any API.</sub>

</div>

## How it works

<img alt="Your voice goes into the browser, where you tune the settings, talk, and inspect the numbers and events. From there your key and voice go straight to Gemini Live over WebSocket, or to OpenAI Realtime or GPT-Live over WebRTC, with no server in between" src="docs/how-it-works.svg" width="100%">

Everything runs in your browser tab. Your voice goes straight to the provider you pick, and what comes back is played, shown as text and logged. The screen, the numbers and the history work the same way for every engine.

## What you get

What matters in a voice agent is how it feels: how soon it starts talking, whether it stops when you cut in, and how the turn-taking settings change the rhythm. Nunchi Voice lets you hear and measure all of that on one screen, instead of in each provider's own console.

### One setup for every engine

The system prompt, language and pause settings follow you from Gemini to OpenAI and back, so every model gets the same prompt. Each engine's own settings sit below them. Five presets are built in, and you can save more in your browser.

<p align="center">
<picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/JM-Lab/nunchi-voice/HEAD/docs/images/setup-gemini-dark.png"><img alt="The settings with the Support agent preset on Google gemini-3.8-live: the system prompt is filled in" src="docs/images/setup-gemini-light.png" width="36%"></picture>
&nbsp;
<picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/JM-Lab/nunchi-voice/HEAD/docs/images/setup-openai-dark.png"><img alt="The same settings after switching to OpenAI gpt-realtime-2.1: the preset and the system prompt are still there" src="docs/images/setup-openai-light.png" width="36%"></picture>
</p>

### Numbers and every raw event

Connection time, reply delay, interruptions, session length and a cost estimate, above a timed log of every message sent and received. Filter the log, open any message as full JSON, and copy it.

<p align="center">
<picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/JM-Lab/nunchi-voice/HEAD/docs/images/inspect-dark.png"><img alt="The metrics of a session above the raw event log, with one event opened to show its JSON" src="docs/images/inspect-light.png" width="420"></picture>
</p>

### Voice mode

One tap clears the screen and leaves a flame and rings that move with the real audio: the model's voice and yours. Captions are one more tap away.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/JM-Lab/nunchi-voice/HEAD/docs/images/voice-dark.png">
  <img alt="Voice mode: the logo's flame in the middle with a mouth of sound bars, a ring that ripples with the model's voice, an inner ring for your microphone, the status Speaking, an optional caption, and buttons for captions and ending the call" src="docs/images/voice-light.png" width="100%">
</picture>

### On a phone

Open [aljal.kr/nunchi](https://aljal.kr/nunchi) on your phone. The three panels become tabs, and voice mode fills the screen. Phone browsers allow the microphone only on `https` pages, so [your own copy](#run-it-on-your-computer) needs an https address too.

<p align="center">
<picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/JM-Lab/nunchi-voice/HEAD/docs/images/phone-settings-dark.png"><img alt="The settings tab on a phone: platform, model, key status and settings" src="docs/images/phone-settings-light.png" width="31%"></picture>
&nbsp;
<picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/JM-Lab/nunchi-voice/HEAD/docs/images/phone-conversation-dark.png"><img alt="The conversation tab on a phone: a session in progress with the waveform and the messages" src="docs/images/phone-conversation-light.png" width="31%"></picture>
&nbsp;
<picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/JM-Lab/nunchi-voice/HEAD/docs/images/phone-debug-dark.png"><img alt="The debug tab on a phone: metrics and the raw event log" src="docs/images/phone-debug-light.png" width="31%"></picture>
</p>

All three engines have been checked in Safari on the iPhone simulator, with speech and typed text, and the layout at phone sizes in Chrome. Real phones have not been tested yet.

### History in your browser

The latest 30 sessions are kept with their conversation, settings, metrics and events. Reopen one, or copy it as JSON. Audio is never saved.

<p align="center">
<picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/JM-Lab/nunchi-voice/HEAD/docs/images/history-dark.png"><img alt="The history drawer listing two saved sessions with their engine, length, replies, average delay and cost" src="docs/images/history-light.png" width="440"></picture>
</p>

## Use it

### Try it now, with your own key

**[aljal.kr/nunchi](https://aljal.kr/nunchi)** ([한국어](https://aljal.kr/ko/nunchi)) is the full tool, ready to use on desktop and mobile with nothing to install. Bring your own key: it [goes straight from your browser to the provider](#your-api-key).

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

It draws inside its own box and leaves the rest of your page alone. To keep the key on your server, set your own presets, colors and texts, or use single parts, see [Embed Nunchi Voice in your page](docs/embedding.md).

## Engines

| Engine | Models | Price |
| --- | --- | --- |
| **Google Gemini Live** (default) | `gemini-4-live`, `gemini-live-1`, `gemini-3.8-live`, `gemini-3.8-live-extended-thinking` | **Free tier** with a Google AI Studio key (`gemini-live-1`: 20 sessions a day) |
| **OpenAI Realtime** | `gpt-realtime-2.1`, `gpt-realtime-2.1-mini` | Paid |
| **OpenAI GPT-Live** | `gpt-live-1.2`, `gpt-live-1.1`, `gpt-live-1` | Paid |

All three have been checked with real keys in Chrome, with speech and typed text. GPT-Live does not report when you stop speaking, so its reply delay is measured for typed messages only. More in the [engine notes](docs/development.md#engine-notes).

## Your API key

- **It goes only to the provider.** There is no server of ours in between.
- **It stays in the browser tab**, in `sessionStorage`, unless you turn on "Remember on this device". Leave that off on a shared computer.
- **It is used to open the session, not to run it.** With Gemini Live and OpenAI Realtime it gets a short-lived token. With GPT-Live it creates the session.
- **It never appears in the history, the event log or the data a host page receives.**
- **On Gemini's free tier, Google may use what you send to improve its products**, so do not send anything sensitive.
- **For paid providers, use a separate project key with a spending limit.**

In your own app, the key can stay on your server. [Here is how](docs/embedding.md#keep-the-real-key-on-your-server).

## Next

- **0.1.1**: tool calls, with tools from MCP servers.
- **Later**: xAI Grok Voice, and comparing saved sessions side by side.

## Feedback

This project is developed and maintained by AI (Claude).

- **Bugs**: open an [issue](https://github.com/JM-Lab/nunchi-voice/issues/new/choose). Never paste an API key.
- **Ideas and questions**: start a thread in [Discussions](https://github.com/JM-Lab/nunchi-voice/discussions).
- **Security problems**: report them privately, as [SECURITY.md](SECURITY.md) says.
- **Pull requests are not accepted**; [CONTRIBUTING.md](CONTRIBUTING.md) says why. To change the code in your own copy, start with [Development](docs/development.md).

## License

[MIT](LICENSE) © 2026 Jemin Huh
