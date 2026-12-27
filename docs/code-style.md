# Code style

Plain JavaScript (ES modules) for the browser, with no runtime dependencies. Prettier lays out the code (`npm run format`), ESLint finds mistakes (`npm run lint`), and `npm run check` checks the rules of this page that they do not know. All of them run in CI.

## 1. The code is the comment

This is the rule that matters most. Names and structure carry the meaning.

- The default is no comments. Before writing one, fix a name or pull out a function (`parseHeader()` instead of `// parse the header`).
- A comment may stay only if a capable reader would really be lost without that one line, such as an odd behavior of a provider's API that the code cannot show.
- No JSDoc, block comments, runs of more than two `//` lines, section dividers or argument name hints (`fn(/* retry= */ true)`).
- No file summary at the top. The file name is the summary. No comment above a test. The test name is the sentence.
- Comments inside a part you change are held to the same rule. Leave the rest alone.

## 2. Names

- Variables and functions `camelCase`, constants `UPPER_SNAKE_CASE` at the top of the module, classes `PascalCase`, files `kebab-case.js`.
- No one-letter names, in arrow functions too (`event =>`, `chunk =>`). The only exceptions are `i` and `j` in a `for` head.
- A long name that says it beats a short one (`originAllowed`, not `ok`; `startedAt`, not `t`).
- Put the unit in the name (`SILENCE_TAIL_MS`, `TARGET_SAMPLE_RATE`).
- An unused error is not bound (`catch {`). A used one is called `error`.

## 3. Language

- English only inside the code: names, comments, logs, error messages, test names and assertion messages.
- Text shown on screen is not written in the code. It lives in `src/i18n/` and is looked up by key. Those are the only code files that may hold Korean.
- Public documents are in English.
- No em dash or en dash anywhere.

## 4. Shape

- Prettier decides the layout (`.prettierrc.json`: single quotes, 160 columns). Do not argue with it by hand.
- One statement a line. A short early return may stay on one (`if (!url) return null;`).
- `const` by default, `let` only when it is assigned again. No `var`, `==` or `!=`.
- ES modules and named exports only: no `require`, no `export default` (but in the config of a tool that asks for it), no `import * as`, no unused import.
- Node's own modules are imported with the `node:` prefix.

## 5. Structure

- Dependencies point one way. `src/lib/` and `src/data/` know nothing about adapters, transports or the screen, and are handed what they need.
- A small helper used in one module stays there and is not exported. It moves to `src/lib/` when a second place needs it.
- For something with state, prefer a factory, `createXxx({ ... })`, that returns an object of inner functions. What changes, such as time and storage, comes in as an argument (`now = Date.now`), so a test can replace it.
- `src/lib/` and `src/adapters/` hold no screen text. They give values and normalized events, and the screen makes the sentences.
- Values that change often, such as model names, prices and defaults, live in one data file.

## 6. Tests

- `node:test` and `node:assert/strict`. Stand-in servers replace the providers, and no test needs the network.
- A test name is an English sentence about behavior (`'a failed load is logged without its query string'`).
- Related assertions may share a test. Explain a puzzling one with the third argument of `assert`, not a comment.

## 7. Commits

- One line, `type(scope): lowercase summary`, such as `feat(adapters): add openai realtime adapter`, with no body.
- `docs:` for documents only, `chore(repo):` for repository files such as issue forms.
