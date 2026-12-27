import { test } from 'node:test';
import assert from 'node:assert/strict';
import { notesFor } from '../scripts/release-notes.js';

const SAMPLE = `# Changelog

## 0.2.0 (unreleased)

- Next.

## 0.1.1 (2027-01-05)

### Added

- One, see [the guide](docs/embedding.md) and [the site](https://example.com/).

## 0.1.0 (2026-12-24)

- First.

## 0.0.9 (2026-12-01)
`;

test('the notes are the section of one version, with links to files written out at its tag', () => {
  assert.equal(notesFor(SAMPLE, '0.1.0'), '- First.\n');
  assert.equal(notesFor(SAMPLE.replaceAll('\n', '\r\n'), '0.1.0'), '- First.\n', 'windows line ends');
  assert.equal(
    notesFor(SAMPLE, '0.1.1'),
    '### Added\n\n- One, see [the guide](https://github.com/JM-Lab/nunchi-voice/blob/v0.1.1/docs/embedding.md) and [the site](https://example.com/).\n',
  );
});

test('a version with no section, no date or no text stops the release', () => {
  assert.throws(() => notesFor(SAMPLE, '0.3.0'), /no section for 0\.3\.0/);
  assert.throws(() => notesFor(SAMPLE, '0.1'), /no section for 0\.1$/);
  assert.throws(() => notesFor(SAMPLE, '0.2.0'), /still marks 0\.2\.0 as unreleased/);
  assert.throws(() => notesFor(SAMPLE, '0.0.9'), /empty section/);
});
