import { element } from './dom.js';
import { labelWithIcon } from './icons.js';

export function confirmDelete({ translate, name, labelKey, confirmKey = labelKey, questionKey, isAsking, onAsk, onConfirm, onCancel }) {
  const button = (values, children) => element('button', { type: 'button', className: 'ghost', ...values }, children);
  if (!isAsking) return button({ dataset: { control: name }, onClick: onAsk }, labelWithIcon('trash', translate(labelKey)));
  return element('div', { className: 'confirm-row', role: 'alert' }, [
    element('span', {}, translate(questionKey)),
    button({ className: 'danger', dataset: { control: `confirm-${name}` }, onClick: onConfirm }, labelWithIcon('trash', translate(confirmKey))),
    button({ dataset: { control: name }, onClick: onCancel }, translate('control.cancel')),
  ]);
}
