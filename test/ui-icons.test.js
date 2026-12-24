import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ICON_NAMES, icon, labelWithIcon } from '../src/ui/icons.js';
import { installFakeDom } from './helpers/fake-dom.js';

installFakeDom();

test('every icon is a decorative svg with at least one drawable path', () => {
  assert.ok(ICON_NAMES.length >= 20);
  for (const name of ICON_NAMES) {
    const svg = icon(name);
    assert.equal(svg.tagName, 'SVG', name);
    assert.equal(svg.getAttribute('aria-hidden'), 'true', name);
    assert.equal(svg.getAttribute('viewBox'), '0 0 24 24', name);
    assert.equal(svg.dataset.icon, name);
    const paths = svg.querySelectorAll('path');
    assert.ok(paths.length > 0, name);
    for (const path of paths) assert.match(path.getAttribute('d'), /^M[\d.]+ [\d.]+[a-zA-Z\d .-]+$/, name);
  }
});

test('solid icons are marked so the stylesheet fills them', () => {
  assert.ok(icon('play').classList.contains('filled'));
  assert.ok(icon('stop').classList.contains('filled'));
  assert.equal(icon('mic').classList.contains('filled'), false);
});

test('a label keeps its words for screen readers even when only the icon shows', () => {
  const [visibleIcon, visibleText] = labelWithIcon('save', 'Save');
  assert.equal(visibleIcon.dataset.icon, 'save');
  assert.equal(visibleText.textContent, 'Save');
  assert.equal(visibleText.className, 'button-text');
  const [, hiddenText] = labelWithIcon('trash', 'Delete', { textHidden: true });
  assert.equal(hiddenText.textContent, 'Delete');
  assert.equal(hiddenText.className, 'visually-hidden');
});
