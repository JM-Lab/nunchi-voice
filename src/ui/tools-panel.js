import { element } from './dom.js';
import { initialsOf, tintOf } from '../lib/initials.js';
import { icon, iconButton, labelWithIcon } from './icons.js';
import { createInfoTip } from './info-tip.js';

const GROUP = 'tools';
const MANY_TOOLS = 20;
const TROUBLED_PHASES = ['failed', 'needsSignIn'];
const APPROVALS = ['hint', 'ask', 'auto'];
const MODES = ['auto', 'ask', 'off'];
const DEFAULT_MODE = 'default';
const KINDS = {
  readOnly: { iconName: 'eye', textKey: 'tools.kind.readOnly' },
  write: { iconName: 'pencil', textKey: 'tools.kind.write' },
  destructive: { iconName: 'trash', textKey: 'tools.kind.destructive' },
};
const AVATAR_SIZE = 28;

function kindOf({ annotations = {} }) {
  if (annotations.readOnlyHint === true) return 'readOnly';
  return annotations.destructiveHint === true ? 'destructive' : 'write';
}

function hostOf(address) {
  return address ? new URL(address).host : '';
}

function avatarOf(source) {
  if (source.kind !== 'mcp') return element('span', { className: 'source-avatar plain', 'aria-hidden': 'true' }, icon('wrench'));
  const tile = element('span', { className: 'source-avatar', 'aria-hidden': 'true' });
  const showInitials = () => {
    tile.dataset.tint = tintOf(source.label);
    tile.replaceChildren(initialsOf(source.label));
  };
  if (!source.icon) showInitials();
  else
    tile.append(
      element('img', {
        src: source.icon,
        alt: '',
        width: AVATAR_SIZE,
        height: AVATAR_SIZE,
        decoding: 'async',
        referrerPolicy: 'no-referrer',
        onError: showInitials,
      }),
    );
  return tile;
}

function sourceState({ phase, toolCount, offeredCount, enabled }, translate) {
  if (phase === 'ready' && enabled && offeredCount < toolCount) return translate('tools.someOn', { on: offeredCount, count: toolCount });
  if (phase === 'ready') return translate(toolCount === 1 ? 'tools.oneTool' : 'tools.count', { count: toolCount });
  return translate(`tools.phase.${phase}`);
}

export function toolsSection({ translate, idFor, tools, sessionActive, isGroupOpen, onGroupToggle }) {
  if (!tools) return [];
  const { sources, entries, offeredCount, chooser, isDemo, acceptsServers, isSourceOpen, onSourceFold, onSourceChange, onToolMode, onServersOpen } = tools;
  const servers = sources.filter((source) => source.kind === 'mcp');
  const local = sources.filter((source) => source.kind !== 'mcp');
  const hasServerScreen = acceptsServers || servers.length > 0;
  if (!hasServerScreen && !local.length) return [];
  const tipFor = (name, label, text) => createInfoTip({ id: idFor(`${name}-help`), label: translate('control.explain', { name: label }), text });

  function choice(inputId, chosen, options, onChoose) {
    return element(
      'select',
      { id: inputId, disabled: sessionActive, onChange: (event) => onChoose(event.target.value) },
      options.map(([value, text]) => element('option', { value, selected: value === chosen }, text)),
    );
  }

  function toolRow({ sourceId, sentName, chosenMode, defaultMode, tool }, inputName) {
    const inputId = idFor(inputName);
    const modeText = (mode) => translate(`tools.mode.${mode}`);
    const options = [[DEFAULT_MODE, translate('tools.defaultMode', { mode: modeText(defaultMode) })], ...MODES.map((mode) => [mode, modeText(mode)])];
    const kind = kindOf(tool);
    const { iconName, textKey } = KINDS[kind];
    const kindText = translate(textKey);
    return element('div', { className: 'field field-inline tool-mode', dataset: { kind, mode: chosenMode ?? defaultMode } }, [
      element('label', { for: inputId, title: [sentName, tool.description].filter(Boolean).join('\n') }, [
        element('span', { className: 'tool-kind', title: kindText }, labelWithIcon(iconName, kindText, { textHidden: true })),
        element('span', { className: 'tool-mode-name' }, tool.name),
      ]),
      choice(inputId, chosenMode ?? DEFAULT_MODE, options, (mode) => onToolMode(sourceId, tool.name, mode === DEFAULT_MODE ? null : mode)),
    ]);
  }

  function labelledField(inputName, labelText, helpText, input) {
    const tip = tipFor(inputName, labelText, helpText);
    return element('div', { className: 'field' }, [
      element('div', { className: 'label-row' }, [element('label', { for: idFor(inputName) }, labelText), tip.button, tip.bubble]),
      input,
    ]);
  }

  function serverFields(server, inputName) {
    const aliasName = `${inputName}-alias`;
    const approvalName = `${inputName}-approval`;
    const approvals = APPROVALS.map((approval) => [approval, translate(`tools.approval.${approval}`)]);
    return [
      labelledField(
        aliasName,
        translate('tools.alias'),
        translate('help.toolAlias'),
        element('input', {
          id: idFor(aliasName),
          type: 'text',
          value: server.alias,
          disabled: sessionActive,
          onChange: (event) => onSourceChange(server.id, { alias: event.target.value }),
        }),
      ),
      labelledField(
        approvalName,
        translate('tools.approval'),
        translate('help.toolApproval'),
        choice(idFor(approvalName), server.approval, approvals, (approval) => onSourceChange(server.id, { approval })),
      ),
    ];
  }

  function sourceDetails(source, inputName) {
    const ownEntries = entries.filter((entry) => entry.sourceId === source.id);
    const details = element('details', { className: 'source-details', open: isSourceOpen(source.id) }, [
      element('summary', { 'aria-label': translate('tools.settingsOf', { name: source.label }) }, translate('tools.settings')),
      ...(source.kind === 'mcp' ? serverFields(source, inputName) : []),
      ...ownEntries.map((entry, index) => toolRow(entry, `${inputName}-mode-${index}`)),
    ]);
    details.addEventListener('toggle', () => onSourceFold(source.id, details.open));
    return details;
  }

  function sourceRow(source, inputName, extras = []) {
    const inputId = idFor(inputName);
    const badgeClass = TROUBLED_PHASES.includes(source.phase) ? 'badge warn' : 'badge';
    const host = hostOf(source.url);
    const labelNode = element('label', { for: inputId, title: source.url ?? '' }, [
      element('span', { className: 'source-name' }, source.label),
      element('span', { className: badgeClass }, sourceState(source, translate)),
      host && host !== source.label ? element('span', { className: 'source-host' }, host) : null,
    ]);
    const row = element('div', { className: 'field field-inline source-head' }, [
      element('div', { className: 'label-row' }, [avatarOf(source), labelNode, ...extras]),
      element('input', {
        id: inputId,
        type: 'checkbox',
        checked: source.enabled,
        disabled: sessionActive,
        onChange: (event) => onSourceChange(source.id, { enabled: event.target.checked }),
      }),
    ]);
    return element('div', { className: 'source-card', dataset: { phase: source.phase ?? '', on: String(source.enabled) } }, [
      row,
      sourceDetails(source, inputName),
    ]);
  }

  function serverRow(server, index) {
    const label = translate('tools.openServer', { name: server.label });
    return sourceRow(server, `tools-server-${index}`, [
      iconButton('panels', label, { className: 'ghost icon-button source-open', onClick: () => onServersOpen(server.id) }),
    ]);
  }

  function localRow(source) {
    const tip = translate.has(`help.tools.${source.id}`) ? tipFor(`tools-${source.id}`, source.label, translate(`help.tools.${source.id}`)) : null;
    return sourceRow(source, `tools-${source.id}`, [tip?.button, tip?.bubble]);
  }

  const title = translate('group.tools');
  const groupTip = tipFor('tools', title, translate('help.tools'));
  const section = element('details', { className: 'group', open: isGroupOpen(GROUP, true), dataset: { group: GROUP } }, [
    element('summary', {}, [element('h3', {}, title), groupTip.button]),
    hasServerScreen
      ? element(
          'button',
          { id: idFor('mcp-open'), type: 'button', className: 'mcp-open', onClick: () => onServersOpen() },
          labelWithIcon('plug', translate('mcp.title')),
        )
      : null,
    ...servers.map(serverRow),
    ...local.map(localRow),
    isDemo && servers.length ? element('p', { className: 'hint' }, translate('tools.demoNote')) : null,
    offeredCount > 0 && chooser === 'delegate' ? element('p', { className: 'hint' }, translate('tools.delegateNote')) : null,
    offeredCount > MANY_TOOLS ? element('p', { className: 'hint strong' }, translate('tools.manyNote', { count: offeredCount })) : null,
  ]);
  section.addEventListener('toggle', () => onGroupToggle(GROUP, section.open));
  return [section, groupTip.bubble];
}
