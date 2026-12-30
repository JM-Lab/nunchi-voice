# AGENTS.md

Rules for AI agents that work in this repository. People: see [CONTRIBUTING.md](CONTRIBUTING.md).

## Before you write

- Read CONTRIBUTING.md: what the project is for, what can be sent right away, and what needs an issue labeled `accepted` first. When the task needs one and has none, stop and tell your user.
- A security problem that someone could use today is reported privately ([SECURITY.md](SECURITY.md)). Do not write it into an issue, a pull request or a commit.
- Do not open an issue or a pull request by yourself. A person reads the change and sends it.

## What stays as it is

- No server, no tracking, no outside scripts or fonts: everything runs in the browser page.
- A key goes only to its provider. Never put one in storage that outlives the tab, in the history, the event log, a callback, an address or a test. Do not weaken a check that keeps it so, nor its test.
- A tool of an MCP server that is not marked read-only runs only after the person allows it, or when the person set it to run at once.
- Shared code never names an engine. What is special to one goes in its adapter ([docs/adding-an-engine.md](docs/adding-an-engine.md)).
- Do not add options, dependencies or abstractions that the task does not ask for.

## Code

- Follow [docs/code-style.md](docs/code-style.md): no comments by default, no one-letter names, no em dash or en dash. Copy the way the file around your change does it.
- Every change of the code comes with its tests. A bug fix has a test that fails without the fix.
- Words on the screen live in `src/i18n/`, in English and in Korean with the same meaning.
- Model names, prices and defaults live in `src/data/`.
- `src/mcp-proxy/` imports nothing outside its folder.
- Unless the maintainer asks for it, do not touch the version, `CHANGELOG.md` or `dist/`.

## Checks

On Node.js 26 (`.nvmrc`), with Chrome installed: `npm run check`, `npm run format:check`, `npm run lint`, `npm run typecheck`, `npm test` and `npm run check:browser`. All must pass, and none needs a key. Do not run `npm run check:live`: it talks to the real providers and costs money.
