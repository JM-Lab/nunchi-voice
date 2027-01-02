import { element } from './dom.js';
import { labelWithIcon } from './icons.js';

export function createFold({ iconName, label, className, part, onToggle }, children) {
  const summary = element(
    'summary',
    {
      onClick: (event) => {
        event.preventDefault();
        onToggle(!root.open);
      },
    },
    labelWithIcon(iconName, label),
  );
  const root = element('details', { className: `compare-fold ${className}`, part }, [summary, ...children]);
  return root;
}
