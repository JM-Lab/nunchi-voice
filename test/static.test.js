import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dictionaryKeys } from '../src/i18n/index.js';
import { NARROW_WIDTH, ONE_LANE_WIDTH } from '../src/lib/layout.js';
import { REPOSITORY_URL } from '../src/lib/meta.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const PUBLISHED_FILES = `${REPOSITORY_URL.replace('//github.com', '//raw.githubusercontent.com')}/HEAD/`;
const DYNAMIC_KEY_PREFIXES = [
  'compare.averageShort.',
  'field.',
  'help.',
  'group.',
  'option.',
  'state.',
  'tab.',
  'connection.',
  'cost.',
  'leftOut.',
  'tool.state.',
  'tool.say.',
  'tool.pressed.',
  'tool.decide.',
  'tool.byButton.',
  'tools.phase.',
  'tools.approval.',
  'tools.mode.',
  'screen.',
  'compare.phase.',
  'compare.status.',
  'compare.delay.',
  'compare.kind.',
  'share.size.',
];
const DYNAMIC_KEY_PATTERNS = [/^preset\.[a-z]+\.(?:name|instructions)$/];
const read = (relativePath) => readFileSync(join(ROOT, relativePath), 'utf8');

function scriptFiles(directory) {
  return readdirSync(join(ROOT, directory), { withFileTypes: true }).flatMap((entry) => {
    const relativePath = join(directory, entry.name);
    if (entry.isDirectory()) return scriptFiles(relativePath);
    return relativePath.endsWith('.js') ? [relativePath] : [];
  });
}

test('the page may only talk to the hosts the transports use, and all of those are allowed', () => {
  const policy = read('src/index.html').match(/Content-Security-Policy"\s+content="([^"]+)"/)[1];
  const directives = policy.split(';').map((directive) => directive.trim().split(/\s+/));
  const connectSources = directives.find(([name]) => name === 'connect-src').slice(1);
  const usedOrigins = new Set(scriptFiles('src/transports').flatMap((file) => read(file).match(/(?:https|wss):\/\/[a-z0-9.-]+/g) ?? []));
  assert.ok(usedOrigins.size >= 2);
  for (const origin of usedOrigins) assert.ok(connectSources.includes(origin), origin);
  assert.deepEqual(
    directives.find(([name]) => name === 'default-src'),
    ['default-src', "'self'"],
  );
  assert.deepEqual(
    directives.find(([name]) => name === 'img-src'),
    ['img-src', "'self'", 'https:'],
    'servers show their own icons',
  );
  for (const kind of ['script-src', 'style-src', 'font-src'])
    assert.equal(
      directives.some(([name]) => name === kind),
      false,
      `${kind} falls back to self only`,
    );
});

test('every file the page script imports is copied or built, so the published page starts', () => {
  const imported = [...read('src/auto.js').matchAll(/from '\.\/([^']+)\.js'/g)].map((match) => match[1]);
  const buildScript = read('scripts/build.js');
  assert.ok(imported.length >= 2);
  for (const name of imported) {
    const isCopied = buildScript.includes(`'${name}.js'`);
    assert.ok(isCopied || buildScript.includes(`'${name}'`), name);
    if (isCopied) assert.doesNotMatch(read(`src/${name}.js`), /^import /m, `${name} is copied as it is, so what it imports would be missing`);
  }
});

test('the page loads only its own files and has no inline script or handler', () => {
  const html = read('src/index.html');
  const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\b[^>]*>/gi)];
  assert.equal(scripts.length, 1);
  assert.match(scripts[0][1], /type="module" src="\.\/auto\.js"/);
  assert.equal(scripts[0][2].trim(), '');
  assert.doesNotMatch(html, /(?:src|href)="(?:https?:)?\/\//);
  assert.doesNotMatch(html, /\son[a-z]+="/);
});

test('the stylesheet and the script agree on where the narrow layout starts, measured on the component', () => {
  const css = read('src/style.css');
  for (const width of [NARROW_WIDTH, ONE_LANE_WIDTH]) assert.ok(css.includes(`@container vap (max-width: ${width - 1}px)`), `${width}`);
  assert.doesNotMatch(css, /@media \((?:max|min)-width/, 'the layout follows the component width, not the screen');
});

test('every string the code asks for exists and every string in the table is used', () => {
  const code = scriptFiles('src')
    .filter((file) => !file.startsWith(join('src', 'i18n')))
    .map(read)
    .join('\n');
  const keys = new Set(dictionaryKeys('en'));
  const requested = [...code.matchAll(/translate\(([^)]*)/g)].flatMap((call) => [...call[1].matchAll(/'([a-zA-Z]+\.[a-zA-Z_.]+)'/g)].map((match) => match[1]));
  assert.ok(requested.length > 50);
  for (const key of requested) assert.ok(keys.has(key), `missing string: ${key}`);
  const quoted = new Set([...code.matchAll(/'([a-zA-Z]+\.[a-zA-Z_.]+)'/g)].map((match) => match[1]));
  for (const key of keys) {
    const used = quoted.has(key) || DYNAMIC_KEY_PREFIXES.some((prefix) => key.startsWith(prefix)) || DYNAMIC_KEY_PATTERNS.some((pattern) => pattern.test(key));
    assert.ok(used, `unused string: ${key}`);
  }
});

test('every local link and image in the readme points at a file that exists', () => {
  const readme = read('README.md').replaceAll(PUBLISHED_FILES, '');
  const targets = [...readme.matchAll(/\]\(([^)\s]+)\)|(?:src|srcset|href)="([^"]+)"/g)].map((match) => match[1] ?? match[2]);
  const localTargets = targets.filter((target) => !/^(?:https?:|#|mailto:)/.test(target));
  assert.ok(localTargets.length > 0);
  for (const target of localTargets) assert.ok(existsSync(join(ROOT, target.split('#')[0])), target);
});

test('dark pictures in the readme have a full address, because npm completes only the address of an img', () => {
  const darkPictures = [...read('README.md').matchAll(/srcset="([^"]+)"/g)].map((match) => match[1]);
  assert.ok(darkPictures.length > 0);
  for (const address of darkPictures) assert.ok(address.startsWith(PUBLISHED_FILES), address);
});

test('a readme picture that shares its line with other tags ends on that line, because github drops its dark version otherwise', () => {
  const sharedLines = read('README.md')
    .split('\n')
    .filter((line) => line.includes('<picture>') && line.trim() !== '<picture>');
  assert.ok(sharedLines.length > 0);
  for (const line of sharedLines) assert.ok(line.includes('</picture>'), line.slice(0, 80));
});

test('the component stylesheet only styles what is inside the component and exposes its colors', () => {
  const css = read('src/style.css');
  assert.doesNotMatch(css, /(^|\n)(?::root|html|body)\b/, 'no page-level selectors');
  assert.doesNotMatch(css, /(^|\n)\s*#[\w-]+/, 'no id selectors');
  for (const name of ['--nunchi-accent', '--nunchi-bg', '--nunchi-text', '--nunchi-font', '--nunchi-radius', '--nunchi-model-color', '--nunchi-user-color'])
    assert.ok(css.includes(`var(${name},`), name);
});

test('the page policy allows no inline styles, plugins, base changes or form posts', () => {
  const policy = read('src/index.html').match(/Content-Security-Policy"\s+content="([^"]+)"/)[1];
  assert.doesNotMatch(policy, /unsafe-inline|unsafe-eval|blob:|data:/);
  for (const directive of ["object-src 'none'", "base-uri 'none'", "form-action 'none'"]) assert.ok(policy.includes(directive), directive);
});

test('nothing a server, a host or a person sends is ever parsed as markup', () => {
  const markupSinks = /\b(?:innerHTML|outerHTML|insertAdjacentHTML|createContextualFragment|document\.write)\b/;
  for (const file of scriptFiles('src')) assert.doesNotMatch(read(file), markupSinks, file);
});

test('the logic and the data depend on nothing above them', () => {
  for (const file of [...scriptFiles('src/lib'), ...scriptFiles('src/data')]) {
    const imported = [...read(file).matchAll(/from '(\.[^']+)'/g)].map((match) => join(file, '..', match[1]));
    for (const target of imported) assert.match(target, /^src\/(?:lib|data)\//, `${file} imports ${target}`);
  }
});

test('the mcp proxy stands on its own: it imports nothing outside its folder, and only its entry imports it', () => {
  const importsOf = (file) => [...read(file).matchAll(/(?:from |import\()'([^']+)'/g)].map((match) => match[1]);
  const proxyFolder = join('src', 'mcp-proxy');
  for (const file of scriptFiles(proxyFolder)) {
    for (const target of importsOf(file)) assert.match(target, /^\.\/[a-z-]+\.js$/, `${file} imports ${target}`);
  }
  const importers = scriptFiles('src').filter(
    (file) => !file.startsWith(join(proxyFolder, '/')) && importsOf(file).some((target) => target.includes('mcp-proxy/')),
  );
  assert.deepEqual(importers, [join('src', 'mcp-proxy.js')]);
});

test('what the browser keeps goes through the storage folder, which knows nothing of the screen or the engines', () => {
  const storageFolder = join('src', 'storage', '/');
  const browserStorage = /\b(?:localStorage|sessionStorage|indexedDB)\b/;
  const users = scriptFiles('src').filter((file) => !file.startsWith(storageFolder) && browserStorage.test(read(file)));
  assert.deepEqual(users, [join('src', 'page-storage.js'), join('src', 'playground', 'options.js')]);
  for (const file of scriptFiles(storageFolder)) {
    const imported = [...read(file).matchAll(/from '(\.[^']+)'/g)].map((match) => join(file, '..', match[1]));
    for (const target of imported) assert.match(target, /^src\/(?:storage|lib)\//, `${file} imports ${target}`);
  }
});

test('the public documents never point at the internal ones', () => {
  const documents = [
    'README.md',
    'CHANGELOG.md',
    'CONTRIBUTING.md',
    'AGENTS.md',
    '.github/pull_request_template.md',
    '.github/ISSUE_TEMPLATE/bug.yml',
    'SECURITY.md',
    ...readdirSync(join(ROOT, 'docs'))
      .filter((name) => name.endsWith('.md'))
      .map((name) => join('docs', name)),
  ];
  for (const file of documents) assert.doesNotMatch(read(file), /internal\/|CLAUDE\.md|(?:qa-scenarios|tools-design|design)\.md/, file);
});
