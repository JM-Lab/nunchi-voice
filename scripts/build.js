import { build, context } from 'esbuild';
import { cp, mkdir, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';

const ROOT_DIRECTORY = join(dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE_DIRECTORY = join(ROOT_DIRECTORY, 'src');
const OUTDIR_FLAG = '--outdir';
const ENTRY_NAMES = ['nunchi-voice', 'engine', 'audio', 'components', 'mcp-proxy'];
const STATIC_FILES = ['index.html', 'auto.js', 'saved-presets.js', 'saved-tool-setup.js', 'page.css', 'style.css', 'favicon.svg', 'pcm-capture-worklet.js', 'mock-voice', ...[...ENTRY_NAMES, 'auto'].map((name) => `${name}.d.ts`)];

const outdirIndex = process.argv.indexOf(OUTDIR_FLAG);
const customOutputDirectory = outdirIndex === -1 ? null : resolve(process.argv[outdirIndex + 1]);
const outputDirectory = customOutputDirectory ?? join(ROOT_DIRECTORY, 'dist');

const options = {
  entryPoints: Object.fromEntries(ENTRY_NAMES.map((name) => [name, join(SOURCE_DIRECTORY, `${name}.js`)])),
  outdir: outputDirectory,
  chunkNames: 'chunks/[name]-[hash]',
  splitting: true,
  bundle: true,
  format: 'esm',
  target: 'es2022',
  minify: true,
  sourcemap: true,
  logLevel: 'info',
};

if (!customOutputDirectory) await rm(outputDirectory, { recursive: true, force: true });
await mkdir(outputDirectory, { recursive: true });
for (const staticFile of STATIC_FILES) await cp(join(SOURCE_DIRECTORY, staticFile), join(outputDirectory, staticFile), { recursive: true });

if (process.argv.includes('--watch')) {
  const watcher = await context(options);
  await watcher.watch();
} else {
  await build(options);
}
