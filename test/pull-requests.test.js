import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const WORKFLOW = readFileSync(join(ROOT, '.github/workflows/close-prs.yml'), 'utf8');
const [WORKFLOW_HEAD, INDENTED_SCRIPT] = WORKFLOW.split('        run: |\n');
const SCRIPT = INDENTED_SCRIPT.replace(/^ {10}/gm, '');
const STAND_IN_GH = `#!/bin/bash
case "$*" in
  *pulls/7/files*) printf '%s' "$FILES" ;;
  *'issues/7 '*) printf '%s' "$OWN_LABELS" ;;
  *'issues/12 '*) printf '%s' "$LABELS" ;;
  *issues/*) exit 1 ;;
  'pr close 7 '*) echo "closed: $*" ;;
  *) exit 2 ;;
esac
`;
const LARGE = [
  [200, 'src/nunchi-voice.js'],
  [101, 'src/lib/session.js'],
];
const ACCEPTED = ['bug', 'accepted'];

function withStandInGh(work) {
  const directory = mkdtempSync(join(tmpdir(), 'nunchi-gh-'));
  writeFileSync(join(directory, 'gh'), STAND_IN_GH, { mode: 0o755 });
  try {
    work(({ files, body = '', labels = [], ownLabels = [] }) => {
      const { status, stdout, stderr } = spawnSync('bash', ['-e', '-c', SCRIPT], {
        encoding: 'utf8',
        env: {
          PATH: directory + delimiter + process.env.PATH,
          PR: '7',
          REPO: 'owner/name',
          BODY: body,
          FILES: files.map(([changes, name, before = '']) => `${changes}\t${name}\t${before}\n`).join(''),
          LABELS: labels.join('\n'),
          OWN_LABELS: ownLabels.join('\n'),
        },
      });
      assert.equal(status, 0, stderr);
      return stdout;
    });
  } finally {
    rmSync(directory, { recursive: true });
  }
}

test('a small pull request stays open, and so does one with an accepted issue', () => {
  const manyTestLines = [
    [5, 'src/nunchi-voice.js'],
    [900, 'test/session.test.js'],
    [900, 'docs/embedding.md'],
    [900, 'README.md'],
    [900, 'src/i18n/ko.js'],
  ];
  withStandInGh((answerTo) => {
    for (const sent of [
      { files: [[300, 'src/nunchi-voice.js']] },
      { files: manyTestLines },
      { files: [[9, 'src/package.json.js']] },
      { files: LARGE, ownLabels: ACCEPTED },
      { files: LARGE, body: 'Fixes #5, closes: #12', labels: ACCEPTED },
      { files: LARGE, body: 'It works.\n\nCloses #12', labels: ACCEPTED },
      { files: [[2, 'package.json']], body: 'fixes #12', labels: ACCEPTED },
    ]) {
      assert.equal(answerTo(sent), '', JSON.stringify(sent));
    }
  });
});

test('a pull request that needs an accepted issue is closed with the reason', () => {
  withStandInGh((answerTo) => {
    for (const [sent, reason] of [
      [{ files: LARGE }, /it changes 301 lines/],
      [{ files: LARGE, body: 'Closes #12', labels: ['bug'] }, /301 lines/],
      [{ files: LARGE, body: 'Closes #12' }, /301 lines/],
      [{ files: LARGE, body: 'Closes #13', labels: ACCEPTED }, /301 lines/],
      [{ files: LARGE, body: 'See #12', labels: ACCEPTED }, /301 lines/],
      [{ files: LARGE, body: '$(exit 0) `exit 0` "; exit 0' }, /301 lines/],
      [{ files: [[1, 'package-lock.json']] }, /because it changes \.github, package\.json or package-lock\.json, which/],
      [{ files: [[1, '.github/workflows/ci.yml']] }, /because it changes \.github/],
      [{ files: [[0, 'docs/ci.yml', '.github/workflows/ci.yml']] }, /because it changes \.github/],
      [{ files: [...LARGE, [1, 'package.json']] }, /302 lines \([^)]*\) and it changes \.github/],
    ]) {
      assert.match(answerTo(sent), reason, JSON.stringify(sent));
    }
  });
  assert.match(readFileSync(join(ROOT, 'CONTRIBUTING.md'), 'utf8'), /More than 300 changed lines/);
});

test('the check of pull requests has the rights of this repository, so it runs nothing that a pull request brings', () => {
  assert.doesNotMatch(WORKFLOW, /uses:/);
  assert.match(WORKFLOW, /\npermissions:\n {2}pull-requests: write\n {2}issues: read\n\n/);
  assert.doesNotMatch(SCRIPT, /\$\{\{/, 'what a person wrote reaches the script as a variable, never as a part of it');
  assert.match(WORKFLOW_HEAD, /\n {4}if: github\.event\.pull_request\.user\.login != github\.repository_owner && /, 'the owner sends large ones');
  assert.match(WORKFLOW_HEAD, /BODY: \$\{\{ github\.event\.pull_request\.body \}\}/);
});
