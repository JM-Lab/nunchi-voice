import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const DASH_PATTERN = /[\u2013\u2014]/;
const HANGUL_PATTERN = /[\u3131-\u318e\uac00-\ud7a3]/;
const HANGUL_ALLOWED_PREFIXES = ['src/i18n/', 'test/fixtures/'];
const JS_EXTENSIONS = ['.js', '.mjs'];
const LOOP_INDEX_NAMES = new Set(['i', 'j']);
const REGEX_PRECEDING_WORDS = new Set([
  'return', 'typeof', 'case', 'do', 'else', 'in', 'of', 'new', 'delete', 'void', 'throw', 'yield', 'await',
]);
const REGEX_PRECEDING_CHARS = new Set([...'(,=:[!&|?{};+-*%<>~^']);
const INDENT_OPENERS = new Set(['{', '[', '(']);
const INDENT_STEP = 2;

function blankKeepingNewlines(segment) {
  return segment.replace(/[^\n]/g, ' ');
}

function previousSignificantToken(codeChars) {
  const tail = codeChars.join('').trimEnd();
  if (!tail) return { char: '', word: '' };
  const wordMatch = tail.match(/[A-Za-z_$][\w$]*$/);
  return { char: tail.at(-1), word: wordMatch ? wordMatch[0] : '' };
}

function regexCanStartHere(codeChars) {
  const { char, word } = previousSignificantToken(codeChars);
  if (!char) return true;
  if (word) return REGEX_PRECEDING_WORDS.has(word);
  return REGEX_PRECEDING_CHARS.has(char);
}

function readQuoted(text, start, quote) {
  let cursor = start + 1;
  while (cursor < text.length && text[cursor] !== quote && text[cursor] !== '\n') {
    cursor += text[cursor] === '\\' ? 2 : 1;
  }
  return cursor + 1;
}

function readRegex(text, start) {
  let cursor = start + 1;
  let inClass = false;
  while (cursor < text.length && text[cursor] !== '\n') {
    const current = text[cursor];
    if (current === '\\') {
      cursor += 2;
      continue;
    }
    if (current === '[') inClass = true;
    else if (current === ']') inClass = false;
    else if (current === '/' && !inClass) break;
    cursor += 1;
  }
  cursor += 1;
  while (cursor < text.length && /[a-z]/.test(text[cursor])) cursor += 1;
  return cursor;
}

export function splitSource(text) {
  const codeChars = [];
  const comments = [];
  const templateBraceDepths = [];
  let cursor = 0;
  let line = 1;
  let inTemplate = false;

  function emitBlank(end) {
    const segment = text.slice(cursor, end);
    codeChars.push(...blankKeepingNewlines(segment));
    line += segment.split('\n').length - 1;
    cursor = end;
  }

  function emitCode(length = 1) {
    const segment = text.slice(cursor, cursor + length);
    codeChars.push(...segment);
    line += segment.split('\n').length - 1;
    cursor += length;
  }

  while (cursor < text.length) {
    const current = text[cursor];
    const next = text[cursor + 1];

    if (inTemplate) {
      if (current === '\\') {
        emitBlank(cursor + 2);
      } else if (current === '`') {
        inTemplate = false;
        emitCode();
      } else if (current === '$' && next === '{') {
        inTemplate = false;
        templateBraceDepths.push(0);
        emitCode(2);
      } else {
        emitBlank(cursor + 1);
      }
      continue;
    }

    if (current === '/' && next === '/') {
      const end = text.indexOf('\n', cursor);
      const stop = end === -1 ? text.length : end;
      comments.push({ line, kind: 'line', text: text.slice(cursor, stop) });
      emitBlank(stop);
    } else if (current === '/' && next === '*') {
      const end = text.indexOf('*/', cursor + 2);
      const stop = end === -1 ? text.length : end + 2;
      const kind = text[cursor + 2] === '*' ? 'jsdoc' : 'block';
      comments.push({ line, kind, text: text.slice(cursor, stop) });
      emitBlank(stop);
    } else if (current === '\'' || current === '"') {
      codeChars.push(current);
      cursor += 1;
      const end = readQuoted(text, cursor - 1, current);
      emitBlank(end - 1);
      emitCode();
    } else if (current === '`') {
      inTemplate = true;
      emitCode();
    } else if (current === '/' && regexCanStartHere(codeChars)) {
      codeChars.push(current);
      cursor += 1;
      emitBlank(readRegex(text, cursor - 1));
    } else if (templateBraceDepths.length && current === '{') {
      templateBraceDepths[templateBraceDepths.length - 1] += 1;
      emitCode();
    } else if (templateBraceDepths.length && current === '}') {
      if (templateBraceDepths.at(-1) === 0) {
        templateBraceDepths.pop();
        inTemplate = true;
      } else {
        templateBraceDepths[templateBraceDepths.length - 1] -= 1;
      }
      emitCode();
    } else {
      emitCode();
    }
  }

  return { code: codeChars.join(''), comments };
}

function lineNumberAt(text, offset) {
  return text.slice(0, offset).split('\n').length;
}

function parameterNames(parameterList) {
  return parameterList
    .split(',')
    .map((parameter) => parameter.replace(/=.*$/s, '').replace(/^\s*\.\.\./, '').trim())
    .filter((parameter) => /^[A-Za-z_$][\w$]*$/.test(parameter));
}

function findSingleLetterNames(code) {
  const found = [];
  const report = (name, offset) => {
    if (name.length === 1) found.push({ line: lineNumberAt(code, offset), message: `single-letter name "${name}"` });
  };
  for (const match of code.matchAll(/\(([^()]*)\)\s*=>/g)) {
    for (const name of parameterNames(match[1])) report(name, match.index);
  }
  for (const match of code.matchAll(/(?<![\w$.)\]])([A-Za-z_$][\w$]*)\s*=>/g)) report(match[1], match.index);
  for (const match of code.matchAll(/\bfunction\b\s*[\w$]*\s*\(([^()]*)\)/g)) {
    for (const name of parameterNames(match[1])) report(name, match.index);
  }
  for (const match of code.matchAll(/\bcatch\s*\(\s*([A-Za-z_$][\w$]*)\s*\)/g)) report(match[1], match.index);
  for (const match of code.matchAll(/(\bfor\s*\(\s*)?\b(?:const|let)\s+([A-Za-z_$][\w$]*)\s*(?=[=;,]|\bof\b|\bin\b)/g)) {
    if (match[1] && LOOP_INDEX_NAMES.has(match[2])) continue;
    report(match[2], match.index);
  }
  return found;
}

function findUnusedImports(code) {
  const found = [];
  for (const match of code.matchAll(/\bimport\s+([^'"`;]+?)\s+from\s*['"]/g)) {
    const clause = match[1];
    const names = [];
    const braced = clause.match(/\{([^}]*)\}/);
    if (braced) {
      for (const entry of braced[1].split(',')) {
        const localName = entry.trim().split(/\s+as\s+/).at(-1);
        if (localName) names.push(localName);
      }
    }
    const defaultName = clause.replace(/\{[^}]*\}/, '').replace(/,/g, ' ').trim();
    if (/^[A-Za-z_$][\w$]*$/.test(defaultName)) names.push(defaultName);
    const rest = code.slice(0, match.index) + code.slice(match.index + match[0].length);
    for (const name of names) {
      if (!new RegExp(`(?<![\\w$])${name.replace(/\$/g, '\\$')}(?![\\w$])`).test(rest)) {
        found.push({ line: lineNumberAt(code, match.index), message: `unused import "${name}"` });
      }
    }
  }
  return found;
}

function findCommentProblems(comments) {
  const found = [];
  for (const comment of comments) {
    if (comment.kind === 'jsdoc') found.push({ line: comment.line, message: 'JSDoc comment (the code is the comment)' });
    if (comment.kind === 'block') found.push({ line: comment.line, message: 'block comment (the code is the comment)' });
  }
  const lineComments = comments.filter((comment) => comment.kind === 'line');
  for (let i = 1; i < lineComments.length; i++) {
    const previous = lineComments[i - 1];
    const current = lineComments[i];
    const startsRun = i === 1 || lineComments[i - 2].line !== previous.line - 1;
    if (current.line === previous.line + 1 && startsRun) {
      found.push({ line: previous.line, message: 'multi-line comment run (keep at most one line, or rename instead)' });
    }
  }
  return found;
}

function findLayoutProblems(rawLines, codeLines) {
  const found = [];
  let previousIndent = 0;
  let previousEndsWithOpener = false;
  rawLines.forEach((rawLine, index) => {
    const lineNumber = index + 1;
    if (/[ \t]+$/.test(rawLine)) found.push({ line: lineNumber, message: 'trailing whitespace' });
    if (/^\t/.test(rawLine)) found.push({ line: lineNumber, message: 'tab indentation (use 2 spaces)' });
    const codeLine = codeLines[index] ?? '';
    const trimmedCode = codeLine.trim();
    if (!trimmedCode) return;
    const indent = codeLine.length - codeLine.trimStart().length;
    if (previousEndsWithOpener && indent > previousIndent + INDENT_STEP) {
      found.push({ line: lineNumber, message: `indented ${indent - previousIndent} spaces (use ${INDENT_STEP})` });
    }
    previousIndent = indent;
    previousEndsWithOpener = INDENT_OPENERS.has(trimmedCode.at(-1));
  });
  return found;
}

function findSyntaxProblems(code) {
  const rules = [
    [/\bvar\s+[A-Za-z_$]/g, 'var (use const or let)'],
    [/(?<![=!<>])==(?!=)/g, 'loose equality == (use ===)'],
    [/!=(?!=)/g, 'loose inequality != (use !==)'],
    [/\brequire\s*\(/g, 'require (use ES module import)'],
    [/\bexport\s+default\b/g, 'export default (use named exports)'],
    [/\bimport\s*\*\s*as\b/g, 'import * as (import the names you use)'],
  ];
  const found = [];
  for (const [pattern, message] of rules) {
    for (const match of code.matchAll(pattern)) found.push({ line: lineNumberAt(code, match.index), message });
  }
  return found;
}

function isJavaScript(path) {
  return JS_EXTENSIONS.some((extension) => path.endsWith(extension));
}

export function findProblems({ path, text }) {
  const found = [];
  const rawLines = text.split('\n');

  rawLines.forEach((rawLine, index) => {
    if (DASH_PATTERN.test(rawLine)) found.push({ line: index + 1, message: 'em dash or en dash' });
  });
  if (text.length && !text.endsWith('\n')) found.push({ line: rawLines.length, message: 'missing final newline' });

  if (path.endsWith('.html')) {
    rawLines.forEach((rawLine, index) => {
      if (/(?:src|href)=["']\/(?!\/)/.test(rawLine)) found.push({ line: index + 1, message: 'absolute asset path (use ./)' });
    });
  }

  if (isJavaScript(path)) {
    const { code, comments } = splitSource(text);
    if (!HANGUL_ALLOWED_PREFIXES.some((prefix) => path.startsWith(prefix))) {
      rawLines.forEach((rawLine, index) => {
        if (HANGUL_PATTERN.test(rawLine)) found.push({ line: index + 1, message: 'Korean text in code (move it to src/i18n/)' });
      });
    }
    found.push(
      ...findCommentProblems(comments),
      ...findSyntaxProblems(code),
      ...findSingleLetterNames(code),
      ...findUnusedImports(code),
      ...findLayoutProblems(rawLines, code.split('\n')),
    );
  }

  return found.sort((first, second) => first.line - second.line);
}

function listRepositoryFiles() {
  const output = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { cwd: ROOT, encoding: 'utf8' });
  return output.split('\n').filter(Boolean);
}

function readTextOrNull(absolutePath) {
  try {
    const buffer = readFileSync(absolutePath);
    return buffer.includes(0) ? null : buffer.toString('utf8');
  } catch {
    return null;
  }
}

function runCli(argumentPaths) {
  const paths = argumentPaths.length
    ? argumentPaths.map((argumentPath) => relative(ROOT, resolve(argumentPath)))
    : listRepositoryFiles();
  let problemCount = 0;
  for (const path of paths) {
    if (path.startsWith('..') || path.startsWith('node_modules/') || path.startsWith('dist/')) continue;
    const text = readTextOrNull(join(ROOT, path));
    if (text === null) continue;
    for (const problem of findProblems({ path, text })) {
      console.log(`${path}:${problem.line}: ${problem.message}`);
      problemCount += 1;
    }
  }
  if (problemCount) {
    console.log(`\n${problemCount} style problem(s). Rules: docs/code-style.md`);
    process.exitCode = 1;
  }
}

async function runHook() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  let payload;
  try {
    payload = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    return;
  }
  const editedPath = payload?.tool_input?.file_path;
  if (typeof editedPath !== 'string') return;
  const path = relative(ROOT, resolve(editedPath));
  if (path.startsWith('..') || path.startsWith('node_modules/') || path.startsWith('dist/')) return;
  const text = readTextOrNull(join(ROOT, path));
  if (text === null) return;
  const problems = findProblems({ path, text });
  if (!problems.length) return;
  const lines = problems.map((problem) => `${path}:${problem.line}: ${problem.message}`);
  process.stderr.write(`${lines.join('\n')}\nFix these before moving on. Rules: docs/code-style.md\n`);
  process.exitCode = 2;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv[2] === '--hook') await runHook();
  else runCli(process.argv.slice(2));
}
