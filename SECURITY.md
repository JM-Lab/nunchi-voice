# Security

Please do not open a public issue for a security problem. Use [private vulnerability reporting](https://github.com/JM-Lab/nunchi-voice/security/advisories/new).

Fixes go into the latest release. How keys are handled: [Your API key](README.md#your-api-key).

What stays in the browser:

- A typed key is kept in `sessionStorage` only, and goes when you close the tab. It is never written into history, settings snapshots, host callbacks or the event log.
- Session history is on by default and kept in `IndexedDB` (the latest 500 sessions, saved while they run): transcripts, settings including the system prompt, metrics and up to 3,000 raw events each, never the key or audio. Clear it from the history panel or the Usage screen, or turn it off for an embedded playground with `features: { history: false }`.
- What live sessions used is kept in `IndexedDB` too: time, model, amounts, price and cost, never what was said. It stays when you delete a session from the history. Delete it on the Usage screen, or turn it off with `features: { history: false }`. With `features: { usage: false }` only the screen is gone: the usage is still kept, and is deleted where the host shows `mountUsage`.
- Comparisons are kept in `IndexedDB` until you delete them: the questions, the recordings of questions you speak, the profiles with their system prompts, and the answers as text, never the key or the voice of an answer.
- When you record a question or speak into the message box, the speech recognition of your browser writes it down, and it may send the sound to the maker of the browser. An embedded playground can leave both out with `features: { comparison: false, dictation: false }`. What you speak into the message box is never kept as sound.
- A link to the page can choose the model and name MCP servers. It carries no key, token or header, and a server it names is connected only when you press its button.
- MCP servers you connect stay in `localStorage`, with the names of their headers. In the server window, a header value or tool input marked **Secret**, which is the default, goes when you close the tab. Unmarked, it stays in `localStorage` until you remove the server. OAuth tokens and client secrets always go with the tab.
