import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const read = (relativePath) => readFileSync(join(ROOT, relativePath), 'utf8');
const manifest = JSON.parse(read('package.json'));

test('the package publishes only the build and its documents, and is not private', () => {
  assert.equal(manifest.private, undefined);
  assert.deepEqual(manifest.files, ['dist', 'bin', 'README.md', 'CHANGELOG.md', 'LICENSE']);
  assert.deepEqual(manifest.exports['.'], { types: './dist/nunchi-voice.d.ts', default: './dist/nunchi-voice.js' });
  assert.equal(manifest.types, 'dist/nunchi-voice.d.ts');
  assert.equal(Object.keys(manifest.dependencies ?? {}).length, 0, 'no runtime dependencies');
});

const ENTRIES = { '.': 'nunchi-voice', './engine': 'engine', './audio': 'audio', './components': 'components', './mcp-proxy': 'mcp-proxy' };

test('each entry point is exported with its own type declarations', () => {
  for (const [subpath, name] of Object.entries(ENTRIES)) {
    assert.deepEqual(manifest.exports[subpath], { types: `./dist/${name}.d.ts`, default: `./dist/${name}.js` }, subpath);
  }
  assert.match(read('scripts/build.js'), /ENTRY_NAMES = \['nunchi-voice', 'engine', 'audio', 'components', 'mcp-proxy'\]/);
});

test('every name an entry point exports is declared in its types, and nothing more', () => {
  for (const name of Object.values(ENTRIES)) {
    const source = read(`src/${name}.js`);
    const exported = new Set([
      ...[...source.matchAll(/^export (?:async )?(?:function|const) ([A-Za-z_]+)/gm)].map((match) => match[1]),
      ...[...source.matchAll(/^export \{([^}]+)\}/gm)].flatMap((match) =>
        match[1].split(',').map((part) =>
          part
            .trim()
            .split(/\s+as\s+/)
            .pop(),
        ),
      ),
    ]);
    const declared = new Set([...read(`src/${name}.d.ts`).matchAll(/^export (?:function|const) ([A-Za-z_]+)/gm)].map((match) => match[1]));
    assert.deepEqual([...declared].sort(), [...exported].sort(), name);
  }
});

test('the one-tag entry and the local command are published, and a bundler keeps the entry for its side effect', () => {
  assert.deepEqual(manifest.exports['./auto'], { types: './dist/auto.d.ts', default: './dist/auto.js' });
  assert.deepEqual(manifest.sideEffects, ['./dist/auto.js']);
  assert.deepEqual(manifest.bin, { 'nunchi-voice': 'bin/nunchi-voice.js' });
  assert.match(read(manifest.bin['nunchi-voice']), /^#!\/usr\/bin\/env node\n/);
});

test('the changelog has a section for the package version', () => {
  assert.match(read('CHANGELOG.md'), new RegExp(`^## ${manifest.version.replaceAll('.', '\\.')}\\b`, 'm'));
});

test('every option mountPlayground reads is declared in the types', () => {
  const declarations = read('src/nunchi-voice.d.ts');
  const declaredOptions = declarations.match(/interface PlaygroundOptions \{([^}]+(?:\}[^}]+)*?)\n\}/)[1];
  const readOptions = new Set(
    read('src/playground/options.js')
      .match(/options\.([a-zA-Z]+)/g)
      .map((match) => match.slice('options.'.length)),
  );
  assert.ok(readOptions.size > 10, 'the options are read in one place');
  for (const option of readOptions) {
    assert.match(declaredOptions, new RegExp(`\\n  ${option}\\?:`), option);
  }
});

test('the declared methods match what mountPlayground returns', () => {
  const returned = read('src/nunchi-voice.js')
    .split('export function mountPlayground')[1]
    .match(/\n {2}return \{([\s\S]+?)\n {2}\};/)[1];
  const returnedMethods = [...returned.matchAll(/^ {4}([a-zA-Z]+)[:,]/gm)].map((match) => match[1]).sort();
  const declared = read('src/nunchi-voice.d.ts').match(/interface Playground \{([\s\S]+?)\n\}/)[1];
  const declaredMethods = [...declared.matchAll(/^ {2}([a-zA-Z]+)\(/gm)].map((match) => match[1]).sort();
  assert.deepEqual(declaredMethods, returnedMethods);
});
