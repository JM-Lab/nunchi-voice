import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPOSITORY_ROOT = fileURLToPath(new URL('..', import.meta.url));
const CODEQL = process.env.CODEQL_PATH ?? 'codeql';
const IGNORED_PATHS = ['dist', 'node_modules', '.claude'];
const LANGUAGES = [
  { language: 'javascript-typescript', suite: 'codeql/javascript-queries:codeql-suites/javascript-code-scanning.qls' },
  { language: 'actions', suite: 'codeql/actions-queries:codeql-suites/actions-code-scanning.qls' },
];

function codeql(...args) {
  execFileSync(CODEQL, args, { stdio: ['ignore', 'ignore', 'inherit'] });
}

function findingsFor({ language, suite }, workDir, configPath) {
  const database = join(workDir, language);
  const report = join(workDir, `${language}.sarif`);
  codeql('database', 'create', database, `--language=${language}`, `--source-root=${REPOSITORY_ROOT}`, `--codescanning-config=${configPath}`, '--quiet');
  codeql('database', 'analyze', database, suite, '--format=sarif-latest', `--output=${report}`, '--quiet');
  return JSON.parse(readFileSync(report, 'utf8')).runs.flatMap((run) => run.results);
}

function lineOf(finding) {
  const place = finding.locations[0].physicalLocation;
  return `${place.artifactLocation.uri}:${place.region.startLine} ${finding.ruleId}: ${finding.message.text}`;
}

function main() {
  const workDir = mkdtempSync(join(tmpdir(), 'nunchi-codeql-'));
  const configPath = join(workDir, 'config.yml');
  writeFileSync(configPath, `paths-ignore:\n${IGNORED_PATHS.map((path) => `  - ${path}\n`).join('')}`);
  try {
    const findings = LANGUAGES.flatMap((entry) => findingsFor(entry, workDir, configPath));
    for (const finding of findings) console.error(lineOf(finding));
    console.log(findings.length === 0 ? 'codeql: no findings' : `codeql: ${findings.length} findings`);
    process.exitCode = findings.length === 0 ? 0 : 1;
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    console.error('codeql: the CodeQL CLI is not installed (set CODEQL_PATH or put codeql on the PATH)');
    process.exitCode = 1;
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
}

main();
