# Security

Please do not open a public issue for a security problem. Use [private vulnerability reporting](https://github.com/JM-Lab/nunchi-voice/security/advisories/new).

Fixes go into the latest release. How keys are handled: [Your API key](README.md#your-api-key).

What stays in the browser:

- A typed key is kept in `sessionStorage` for the tab, or in `localStorage` only when "Remember on this device" is on. It is never written into history, settings snapshots, host callbacks or the event log.
- Session history is on by default and kept in `localStorage` (the latest 30 sessions): transcripts, settings including the system prompt, metrics and raw events, never the key or audio. Clear it from the history panel, or turn it off for an embedded playground with `features: { history: false }`.
