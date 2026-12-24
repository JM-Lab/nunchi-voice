import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findProblems, splitSource } from '../scripts/check-style.js';

const EM_DASH = String.fromCodePoint(0x2014);
const HANGUL_SAMPLE = String.fromCodePoint(0xd55c, 0xae00);

function messagesFor(text, path = 'src/lib/sample.js') {
  return findProblems({ path, text }).map((problem) => `${problem.line}: ${problem.message}`);
}

test('clean code following the style has no problems', () => {
  const text = [
    "import { readFile } from 'node:fs/promises';",
    '',
    'const RETRY_LIMIT = 3;',
    '',
    'export async function loadPreset(presetPath) {',
    '  for (let i = 0; i < RETRY_LIMIT; i++) {',
    "    const raw = await readFile(presetPath, 'utf8').catch(() => null);",
    '    if (raw !== null) return JSON.parse(raw);',
    '  }',
    "  const url = 'https://api.openai.com/v1/realtime';",
    '  return { url, pattern: /\\/\\/ not a comment/ };',
    '}',
    '',
  ].join('\n');
  assert.deepEqual(messagesFor(text), []);
});

test('comments are reported unless they are a single line', () => {
  const text = [
    '/** Loads things. */',
    'export const value = 1;',
    '/* block */',
    '// first line',
    '// second line',
    'export const other = 2; // a lone line comment is allowed',
    '',
  ].join('\n');
  assert.deepEqual(messagesFor(text), [
    '1: JSDoc comment (the code is the comment)',
    '3: block comment (the code is the comment)',
    '4: multi-line comment run (keep at most one line, or rename instead)',
  ]);
});

test('comment markers inside strings and templates are not comments', () => {
  const { comments, code } = splitSource('const link = `wss://${host}/v1 /* x */`;\nconst note = "// y";\n');
  assert.deepEqual(comments, []);
  assert.match(code, /\$\{host\}/, 'template expressions stay as code');
});

test('single-letter names are reported outside for loop indexes', () => {
  const text = [
    'export const sorted = items.sort((a, b) => a - b);',
    'export const doubled = items.map(x => x * 2);',
    'export function pick(k) { return k; }',
    'try { run(); } catch (e) { report(e); }',
    'for (let i = 0; i < 2; i++) run(i);',
    'const n = 1;',
    'export { n };',
    '',
  ].join('\n');
  assert.deepEqual(messagesFor(text), [
    '1: single-letter name "a"',
    '1: single-letter name "b"',
    '2: single-letter name "x"',
    '3: single-letter name "k"',
    '4: single-letter name "e"',
    '6: single-letter name "n"',
  ]);
});

test('old syntax and module shapes are reported', () => {
  const text = [
    "const fs = require('node:fs');",
    'var count = 0;',
    'if (count == 1 || count != 2) count += 1;',
    "import * as path from 'node:path';",
    'export default count;',
    'export { fs, path };',
    '',
  ].join('\n');
  assert.deepEqual(messagesFor(text), [
    '1: require (use ES module import)',
    '2: var (use const or let)',
    '3: loose equality == (use ===)',
    '3: loose inequality != (use !==)',
    '4: import * as (import the names you use)',
    '5: export default (use named exports)',
  ]);
});

test('unused imports are reported by their local name', () => {
  const text = [
    "import { join, resolve as resolvePath } from 'node:path';",
    "import esbuild from 'esbuild';",
    'export const target = join(`${esbuild.version}`);',
    '',
  ].join('\n');
  assert.deepEqual(messagesFor(text), ['1: unused import "resolvePath"']);
});

test('indentation, whitespace and the final newline are checked', () => {
  const text = 'export function run() {\n    return 1; \n}\n\tconst tabbed = 1;';
  assert.deepEqual(messagesFor(text), [
    '2: trailing whitespace',
    '2: indented 4 spaces (use 2)',
    '4: missing final newline',
    '4: tab indentation (use 2 spaces)',
  ]);
});

test('dashes are reported in every file and Korean only in code outside src/i18n', () => {
  assert.deepEqual(messagesFor(`a ${EM_DASH} b\n`, 'docs/notes.md'), ['1: em dash or en dash']);
  assert.deepEqual(messagesFor(`${HANGUL_SAMPLE}\n`, 'docs/notes.md'), []);
  assert.deepEqual(messagesFor(`export const label = '${HANGUL_SAMPLE}';\n`, 'src/i18n/ko.js'), []);
  assert.deepEqual(messagesFor(`export const label = '${HANGUL_SAMPLE}';\n`), [
    '1: Korean text in code (move it to src/i18n/)',
  ]);
});

test('absolute asset paths in html are reported', () => {
  const html = '<script src="/app.js"></script>\n<link href="./app.css">\n<a href="https://aljal.kr/">x</a>\n';
  assert.deepEqual(messagesFor(html, 'src/index.html'), ['1: absolute asset path (use ./)']);
});
