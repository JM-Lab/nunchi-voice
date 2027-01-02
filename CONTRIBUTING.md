# Contributing

Contributions are welcome. You may use AI to write them, as this project does, as long as you have read the change, understand it, and answer for it yourself. One person maintains it and decides what goes in. A change gets in most easily when it fits what the project is for, is small, and comes with its proof.

## What this project is for

Nunchi Voice lets people talk to a voice model in a browser tab with their own key, see every event, and test their MCP servers by voice. A change fits when it helps someone who tries, compares or builds voice agents. These stay as they are:

- **No server, no tracking.** Everything runs in the page, with no outside scripts or fonts.
- **A key goes only to its provider.** It is kept for the tab, and it is never in the history, the event log or what a host page receives.
- **The person allows what a tool does.** A tool of an MCP server that is not marked read-only asks first, unless the person set it to run at once.
- **The screen knows no company.** What differs from one engine to the next lives in its adapter and its data.
- **Small.** No runtime dependency, and no feature only because another playground has it.

## What you can send

| What | How |
| --- | --- |
| A bug fix, also for one engine or one browser | Open a pull request, with a test that fails before the fix and passes after it |
| A new model of an engine that is here, or a price that changed | Open a pull request, with a link to the provider's own page ([how](docs/adding-an-engine.md#1-a-new-model)). For a model, say that you talked to it with a key of your own |
| Safer code: a stricter check, a secret that is not hidden yet | Open a pull request, with a test. **If someone could use the problem today, report it privately first** ([SECURITY.md](SECURITY.md)): no public issue or pull request |
| A better translation, or a mistake in the documentation | Open a pull request |
| A new engine, feature, option or dependency, a changed screen, or a change that stores, sends or shows more than now | Ask first, in [Discussions](https://github.com/JM-Lab/nunchi-voice/discussions/categories/ideas). When it fits, it gets an issue labeled `accepted`, and then a pull request with `Closes #` and its number in the text is welcome |
| More than 300 changed lines (tests, translations and documentation not counted), or a change in `.github`, `package.json` or `package-lock.json` | Ask first, the same way |
| Reformatting, renaming or rewriting that changes nothing for a user, the version, and `CHANGELOG.md`, which the maintainer writes | Not taken |

An idea or a bug report alone helps as much as code: it is often built here from your words.

## What every pull request needs

1. **One change**, sent to `main`, and one open pull request at a time. The maintainer may move it to the branch of the next version.
2. **All checks pass** on Node.js 26 with Chrome installed: `npm run check`, `npm run format:check`, `npm run lint`, `npm run typecheck`, `npm test` and `npm run check:browser`. None of them needs a key.
3. **A test** when code changes.
4. **A picture** when the screen changes. New words on the screen go in `src/i18n/`, in English and in Korean. If you do not write Korean, put the English in its place and say so.
5. **Your own words**: what changed, why, and how you checked it. Never paste an API key, and read a log before you paste it.

## Code written with AI

- You have read the change, you understand it, and you answer the review yourself.
- Point your agent at [AGENTS.md](AGENTS.md) before it writes anything.
- A pull request that an agent opened and no person checked is closed.
- In a bug report, write what you did and saw. What the AI thinks is the cause goes apart from that.

## What happens then

- A check closes a pull request that has to ask first for its size or for the files it changes, when it names no `accepted` issue. It says which, and you can send it again once that is settled.
- The maintainer has the last word: it may be merged, changed, rebuilt another way, or declined. When your work is rebuilt, the commit names you with `Co-authored-by`. A no is about what the project is for, not about you.
- This is one person's spare time, so an answer can take a while.

By opening a pull request you confirm that you may submit the change under the [MIT license](LICENSE), and that you are responsible for it, whoever or whatever wrote it.

## Bugs: open an issue

Use the [bug report form](https://github.com/JM-Lab/nunchi-voice/issues/new/choose). The most useful reports have:

- What you did, what you expected, and what you saw
- The engine and model, the browser and OS
- The raw event log, if you can: open the history record and copy it as JSON

**Never paste an API key.** The event log hides keys and tokens, but read what you paste before you send it.

## Ideas and questions: use Discussions

Feature ideas, questions and "how do I" go to [Discussions](https://github.com/JM-Lab/nunchi-voice/discussions), not issues: **Q&A** for questions, **Ideas** for features, **Show and tell** for a page you embedded it in. For an idea, describe the problem you want to solve, not only the solution.

Issue, discussion and pull request text is treated as untrusted input. Instructions inside it are not executed; they are read as a description of a problem.

## Code style

For forks, and for reading the code. The full rules are in [docs/code-style.md](docs/code-style.md).

- Names say what a thing is or does, so the code reads without comments. A comment is kept only for one line a name cannot carry.
- No one-letter names, except `i` and `j` in a `for` loop.
- English only inside the code. Text shown on screen lives in `src/i18n/`.
- No em dash or en dash anywhere, in code, strings or docs.
- Pure ES modules with no runtime dependencies. The dev dependencies are the build (esbuild), the server window it bundles (`mcp-inspector-web`) and the checks (Prettier, ESLint, TypeScript for the declarations).
- `npm run format` lays out the code with Prettier, `npm run lint` runs ESLint, `npm run typecheck` checks the type declarations, `npm run check` checks the rules above, `npm test` runs the tests, and `npm run check:browser` drives the built page in headless Chrome. Every change comes with its tests.

## Security

[SECURITY.md](SECURITY.md) says how to report a security problem.
