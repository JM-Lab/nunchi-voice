import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const PACKAGE_FOLDER = /^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//;
const LICENSE_FILE = /^(?:licen[sc]e|copying)(?:\.|$)/i;
const RULE = '-'.repeat(80);

function licenseOf(packageDirectory) {
  const { name, version, license } = JSON.parse(readFileSync(join(packageDirectory, 'package.json'), 'utf8'));
  const fileName = readdirSync(packageDirectory).find((candidate) => LICENSE_FILE.test(candidate));
  if (!fileName) throw new Error(`No license file for ${name}`);
  return { name, text: `${RULE}\n${name} ${version} (${license})\n\n${readFileSync(join(packageDirectory, fileName), 'utf8').trim()}\n` };
}

export function bundledLicenses({ metafile, rootDirectory }) {
  const folders = new Set(
    Object.keys(metafile.inputs)
      .map((file) => file.match(PACKAGE_FOLDER)?.[1])
      .filter(Boolean),
  );
  const licenses = [...folders].map((folder) => licenseOf(join(rootDirectory, folder))).sort((left, right) => left.name.localeCompare(right.name));
  return `The files in chunks/ bundle the packages below. Each is shown with its license.\n\n${licenses.map(({ text }) => text).join('\n')}`;
}
