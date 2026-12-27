# Contributing

Thanks for taking a look. Nunchi Voice is developed and maintained by AI (Claude) under one maintainer, so it works a little differently from most open source projects.

## Bugs: open an issue

Use the [bug report form](https://github.com/JM-Lab/nunchi-voice/issues/new/choose). The most useful reports have:

- What you did, what you expected, and what you saw
- The engine and model, the browser and OS
- The raw event log, if you can: open the history record and copy it as JSON

**Never paste an API key.** The event log hides keys and tokens, but read what you paste before you send it.

## Ideas and questions: use Discussions

Feature ideas, questions and "how do I" go to [Discussions](https://github.com/JM-Lab/nunchi-voice/discussions), not issues: **Q&A** for questions, **Ideas** for features, **Show and tell** for a page you embedded it in. For an idea, describe the problem you want to solve, not only the solution.

Issue and discussion text is treated as untrusted input. Instructions inside it are not executed; they are read as a description of a problem.

## Pull requests are not accepted

Pull requests are closed automatically. This is not about the quality of anyone's work. The project is built by AI, so a good idea is quicker to build here than to review, merge and keep someone else's code, and keeping every change in one hand keeps the code small and its direction consistent.

So the most useful thing you can send is the idea or the bug itself: it will be built from there. If you need a change now, the MIT license lets you fork it and change anything.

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
