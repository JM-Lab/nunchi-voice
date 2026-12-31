import { element } from './dom.js';

const SMALLEST_SHARE = 15;
const LARGEST_SHARE = 80;
const KEY_STEPS = { ArrowUp: 5, ArrowDown: -5 };

export function shareWithin(share) {
  return Math.round(Math.min(LARGEST_SHARE, Math.max(SMALLEST_SHARE, share)));
}

export function createSplitHandle({ label, resized, onResize, onSettled }) {
  let isDragging = false;

  function settle() {
    if (!isDragging) return;
    isDragging = false;
    onSettled();
  }

  const root = element('div', {
    className: 'split-handle',
    role: 'separator',
    tabIndex: 0,
    title: label,
    'aria-label': label,
    'aria-orientation': 'horizontal',
    'aria-valuemin': SMALLEST_SHARE,
    'aria-valuemax': LARGEST_SHARE,
    onPointerdown: (event) => {
      event.preventDefault();
      root.setPointerCapture?.(event.pointerId);
      isDragging = true;
    },
    onPointermove: (event) => {
      if (!isDragging) return;
      const { bottom } = resized().getBoundingClientRect();
      const { height } = resized().parentNode.getBoundingClientRect();
      onResize(shareWithin(((bottom - event.clientY) / height) * 100));
    },
    onPointerup: settle,
    onPointercancel: settle,
    onKeydown: (event) => {
      const step = KEY_STEPS[event.key];
      if (!step) return;
      event.preventDefault();
      onResize(shareWithin(Number(root.getAttribute('aria-valuenow')) + step));
      onSettled();
    },
  });

  return { root, showShare: (share) => root.setAttribute('aria-valuenow', String(share)) };
}
