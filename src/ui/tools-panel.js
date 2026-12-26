import { element } from './dom.js';
import { createInfoTip } from './info-tip.js';

const GROUP = 'tools';
const MANY_TOOLS = 20;

export function toolsSection({ translate, idFor, tools, sessionActive, isGroupOpen, onGroupToggle }) {
  if (!tools) return [];
  const { sources, offeredCount, chooser, onSourceToggle } = tools;
  const tipFor = (name, label, text) => createInfoTip({ id: idFor(`${name}-help`), label: translate('control.explain', { name: label }), text });

  function sourceRow({ id, label, enabled, toolCount }) {
    const inputId = idFor(`tools-${id}`);
    const tip = translate.has(`help.tools.${id}`) ? tipFor(`tools-${id}`, label, translate(`help.tools.${id}`)) : null;
    const labelNode = element('label', { for: inputId }, [
      element('span', {}, label),
      element('span', { className: 'badge' }, translate(toolCount === 1 ? 'tools.oneTool' : 'tools.count', { count: toolCount })),
    ]);
    return element('div', { className: 'field field-inline' }, [
      element('div', { className: 'label-row' }, [labelNode, tip?.button, tip?.bubble]),
      element('input', { id: inputId, type: 'checkbox', checked: enabled, disabled: sessionActive, onChange: (event) => onSourceToggle(id, event.target.checked) }),
    ]);
  }

  const title = translate('group.tools');
  const groupTip = tipFor('tools', title, translate('help.tools'));
  const section = element('details', { className: 'group', open: isGroupOpen(GROUP, true), dataset: { group: GROUP } }, [
    element('summary', {}, [element('h3', {}, title), groupTip.button]),
    ...sources.map(sourceRow),
    offeredCount > 0 && chooser === 'delegate' ? element('p', { className: 'hint' }, translate('tools.delegateNote')) : null,
    offeredCount > MANY_TOOLS ? element('p', { className: 'hint strong' }, translate('tools.manyNote', { count: offeredCount })) : null,
  ]);
  section.addEventListener('toggle', () => onGroupToggle(GROUP, section.open));
  return [section, groupTip.bubble];
}
