import { build, context } from 'esbuild';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { MODEL_PRICES, PRICE_TABLE_DATE } from '../src/data/engines.js';
import { bundledLicenses } from './bundled-licenses.js';

const ROOT_DIRECTORY = join(dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE_DIRECTORY = join(ROOT_DIRECTORY, 'src');
const OUTDIR_FLAG = '--outdir';
const ENTRY_NAMES = ['nunchi-voice', 'engine', 'audio', 'components', 'mcp-proxy'];
const PAGE_SCRIPT = 'page-storage';
const STATIC_FILES = [
  'index.html',
  'auto.js',
  'page.css',
  'style.css',
  'favicon.svg',
  'pcm-capture-worklet.js',
  'mock-voice',
  'badges',
  ...[...ENTRY_NAMES, 'auto'].map((name) => `${name}.d.ts`),
];

const SOURCE_MAP_COMMENT = /\n\/\/# sourceMappingURL=\S+\s*$/;
const INSPECTOR_STYLESHEET = join(ROOT_DIRECTORY, 'node_modules/mcp-inspector-web/dist/mcp-inspector.css');

const outdirIndex = process.argv.indexOf(OUTDIR_FLAG);
const customOutputDirectory = outdirIndex === -1 ? null : resolve(process.argv[outdirIndex + 1]);
const outputDirectory = customOutputDirectory ?? join(ROOT_DIRECTORY, 'dist');

const options = {
  entryPoints: Object.fromEntries([...ENTRY_NAMES, PAGE_SCRIPT].map((name) => [name, join(SOURCE_DIRECTORY, `${name}.js`)])),
  outdir: outputDirectory,
  chunkNames: 'chunks/[name]-[hash]',
  splitting: true,
  bundle: true,
  format: 'esm',
  target: 'es2022',
  minify: true,
  sourcemap: true,
  metafile: true,
  absWorkingDir: ROOT_DIRECTORY,
  logLevel: 'info',
};

async function dropSourceMapsOfPackages({ outputs }) {
  const bundlesPackage = ([, { inputs }]) => Object.keys(inputs).some((input) => input.includes('node_modules/'));
  for (const [outputPath] of Object.entries(outputs).filter(bundlesPackage)) {
    const scriptPath = join(ROOT_DIRECTORY, outputPath);
    await writeFile(scriptPath, (await readFile(scriptPath, 'utf8')).replace(SOURCE_MAP_COMMENT, '\n'));
    await rm(`${scriptPath}.map`);
  }
}

if (!customOutputDirectory) await rm(outputDirectory, { recursive: true, force: true });
await mkdir(outputDirectory, { recursive: true });
for (const staticFile of STATIC_FILES) await cp(join(SOURCE_DIRECTORY, staticFile), join(outputDirectory, staticFile), { recursive: true });
await cp(INSPECTOR_STYLESHEET, join(outputDirectory, 'mcp-inspector.css'));
await writeFile(join(outputDirectory, 'prices.json'), `${JSON.stringify({ pricesDate: PRICE_TABLE_DATE, prices: MODEL_PRICES }, null, 2)}\n`);

if (process.argv.includes('--watch')) {
  const watcher = await context(options);
  await watcher.watch();
} else {
  const { metafile } = await build(options);
  await dropSourceMapsOfPackages(metafile);
  await writeFile(join(outputDirectory, 'THIRD-PARTY-LICENSES.txt'), bundledLicenses({ metafile, rootDirectory: ROOT_DIRECTORY }));
}
