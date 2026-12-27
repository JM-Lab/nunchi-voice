import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { REPOSITORY_URL } from '../src/lib/meta.js';

const RELATIVE_LINK = /\]\((?![a-z][a-z0-9+.-]*:|#|\/)([^)\s]+)\)/gi;

export function notesFor(changelog, version) {
  const lines = changelog.split(/\r?\n/);
  const start = lines.findIndex((line) => line.match(/^## (\S+)/)?.[1] === version);
  if (start < 0) throw new Error(`CHANGELOG.md has no section for ${version}`);
  if (/unreleased/i.test(lines[start])) throw new Error(`CHANGELOG.md still marks ${version} as unreleased, put the release date in its heading`);
  const end = lines.findIndex((line, index) => index > start && line.startsWith('## '));
  const body = lines
    .slice(start + 1, end < 0 ? lines.length : end)
    .join('\n')
    .trim();
  if (!body) throw new Error(`CHANGELOG.md has an empty section for ${version}`);
  return `${body.replace(RELATIVE_LINK, (link, path) => `](${REPOSITORY_URL}/blob/v${version}/${path})`)}\n`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const version = (process.argv[2] ?? '').replace(/^v/, '');
  try {
    if (!version) throw new Error('usage: node scripts/release-notes.js <version>');
    process.stdout.write(notesFor(readFileSync(new URL('../CHANGELOG.md', import.meta.url), 'utf8'), version));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
