import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createInfoTip } from '../src/ui/info-tip.js';
import { installFakeDom } from './helpers/fake-dom.js';

installFakeDom();
globalThis.innerWidth = 400;
globalThis.innerHeight = 600;

function tipAt(anchor) {
  const { button, bubble } = createInfoTip({ id: 'help-speed', label: 'About Speed', text: 'How fast the voice speaks.' });
  button.box = { width: 22, height: 22, right: anchor.left + 22, bottom: anchor.top + 22, ...anchor };
  bubble.box = { width: 260, height: 80 };
  return { button, bubble };
}

test('the icon is named for screen readers and tied to its explanation', () => {
  const { button, bubble } = tipAt({ left: 100, top: 100 });
  assert.equal(button.getAttribute('aria-label'), 'About Speed');
  assert.equal(button.popoverTargetElement, bubble);
  assert.equal(bubble.textContent, 'How fast the voice speaks.');
});

test('a mouse shows the explanation while it is over the icon, and a press shows it on a touch screen', () => {
  const { button, bubble } = tipAt({ left: 100, top: 100 });
  button.dispatch('pointerenter', { pointerType: 'mouse' });
  assert.equal(bubble.popoverShown, true);
  button.dispatch('pointerleave', { pointerType: 'mouse' });
  assert.equal(bubble.popoverShown, false);
  button.dispatch('pointerenter', { pointerType: 'touch' });
  assert.equal(bubble.popoverShown, false);
  button.dispatch('click');
  button.dispatch('pointerleave', { pointerType: 'touch' });
  assert.equal(bubble.popoverShown, true, 'lifting the finger does not close it');
  button.dispatch('blur');
  assert.equal(bubble.popoverShown, false);
});

test('the explanation stays inside the window and moves above the icon near the bottom', () => {
  const placedAt = (anchor) => {
    const { button, bubble } = tipAt(anchor);
    button.dispatch('click');
    return [bubble.style.left, bubble.style.top];
  };
  assert.deepEqual(placedAt({ left: 100, top: 100 }), ['94px', '128px']);
  assert.deepEqual(placedAt({ left: 370, top: 100 }), ['132px', '128px']);
  assert.deepEqual(placedAt({ left: 2, top: 560 }), ['8px', '474px']);
});
