import { element } from './dom.js';
import { icon } from './icons.js';

const GAP_PX = 6;
const EDGE_PX = 8;

function placeBubble(button, bubble) {
  const anchor = button.getBoundingClientRect();
  const { width, height } = bubble.getBoundingClientRect();
  const furthestLeft = globalThis.innerWidth - width - EDGE_PX;
  const below = anchor.bottom + GAP_PX;
  const fitsBelow = below + height <= globalThis.innerHeight - EDGE_PX;
  bubble.style.left = `${Math.max(EDGE_PX, Math.min(anchor.left - GAP_PX, furthestLeft))}px`;
  bubble.style.top = `${fitsBelow ? below : Math.max(EDGE_PX, anchor.top - GAP_PX - height)}px`;
}

export function createInfoTip({ id, label, text }) {
  const bubble = element('div', { id, className: 'info-bubble', popover: 'auto' }, text);
  const show = () => {
    bubble.showPopover();
    placeBubble(button, bubble);
  };
  const hide = () => bubble.hidePopover();
  const button = element(
    'button',
    {
      id: `${id}-button`,
      type: 'button',
      className: 'info-button',
      'aria-label': label,
      popoverTargetElement: bubble,
      popoverTargetAction: 'show',
      onClick: show,
      onPointerenter: (event) => event.pointerType === 'mouse' && show(),
      onPointerleave: (event) => event.pointerType === 'mouse' && hide(),
      onBlur: hide,
    },
    icon('info'),
  );
  return { button, bubble };
}

export function closeInfoTip(container) {
  container.querySelector('.info-bubble:popover-open')?.hidePopover();
}
