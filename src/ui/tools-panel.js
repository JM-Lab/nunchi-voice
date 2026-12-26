import { element } from './dom.js';
import { iconButton, labelWithIcon } from './icons.js';
import { createInfoTip } from './info-tip.js';

const GROUP = 'tools';
const MANY_TOOLS = 20;
const TROUBLED_PHASES = ['failed', 'needsSignIn'];

function sourceState({ phase, toolCount }, translate) {
  if (phase === 'ready') return translate(toolCount === 1 ? 'tools.oneTool' : 'tools.count', { count: toolCount });
  return translate(`tools.phase.${phase}`);
}

export function toolsSection({ translate, idFor, tools, sessionActive, isGroupOpen, onGroupToggle }) {
  if (!tools) return [];
  const { sources, offeredCount, chooser, isDemo, onSourceToggle, onServersOpen } = tools;
  const servers = sources.filter((source) => source.kind === 'mcp');
  const local = sources.filter((source) => source.kind !== 'mcp');
  const tipFor = (name, label, text) => createInfoTip({ id: idFor(`${name}-help`), label: translate('control.explain', { name: label }), text });

  function sourceRow(source, inputName, extras = []) {
    const inputId = idFor(inputName);
    const badgeClass = TROUBLED_PHASES.includes(source.phase) ? 'badge warn' : 'badge';
    const labelNode = element('label', { for: inputId, title: source.url ?? '' }, [
      element('span', { className: 'source-name' }, source.label),
      element('span', { className: badgeClass }, sourceState(source, translate)),
    ]);
    return element('div', { className: 'field field-inline' }, [
      element('div', { className: 'label-row' }, [labelNode, ...extras]),
      element('input', { id: inputId, type: 'checkbox', checked: source.enabled, disabled: sessionActive, onChange: (event) => onSourceToggle(source.id, event.target.checked) }),
    ]);
  }

  function serverRow(server, index) {
    const label = translate('tools.openServer', { name: server.label });
    return sourceRow(server, `tools-server-${index}`, [iconButton('panels', label, { className: 'ghost icon-button source-open', onClick: () => onServersOpen(server.id) })]);
  }

  function localRow(source) {
    const tip = translate.has(`help.tools.${source.id}`) ? tipFor(`tools-${source.id}`, source.label, translate(`help.tools.${source.id}`)) : null;
    return sourceRow(source, `tools-${source.id}`, [tip?.button, tip?.bubble]);
  }

  const title = translate('group.tools');
  const groupTip = tipFor('tools', title, translate('help.tools'));
  const section = element('details', { className: 'group', open: isGroupOpen(GROUP, true), dataset: { group: GROUP } }, [
    element('summary', {}, [element('h3', {}, title), groupTip.button]),
    element('button', { id: idFor('mcp-open'), type: 'button', className: 'mcp-open', onClick: () => onServersOpen() }, labelWithIcon('plug', translate('mcp.title'))),
    ...servers.map(serverRow),
    ...local.map(localRow),
    isDemo && servers.length ? element('p', { className: 'hint' }, translate('tools.demoNote')) : null,
    offeredCount > 0 && chooser === 'delegate' ? element('p', { className: 'hint' }, translate('tools.delegateNote')) : null,
    offeredCount > MANY_TOOLS ? element('p', { className: 'hint strong' }, translate('tools.manyNote', { count: offeredCount })) : null,
  ]);
  section.addEventListener('toggle', () => onGroupToggle(GROUP, section.open));
  return [section, groupTip.bubble];
}
