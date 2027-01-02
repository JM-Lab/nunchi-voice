import { coerceFieldValue, visibleFields } from '../lib/fields.js';
import { element, replaceKeepingScroll } from './dom.js';
import { iconButton, labelWithIcon } from './icons.js';
import { createInfoTip } from './info-tip.js';
import { toolsSection } from './tools-panel.js';

const COMMON_FOLD_PREFIX = 'common.';

function optionLabel(value, translate) {
  return translate.has(`option.${value}`) ? translate(`option.${value}`) : value;
}

function helpTip(name, label, text, { translate, idFor }) {
  return createInfoTip({ id: idFor(`${name}-help`), label: translate('control.explain', { name: label }), text });
}

function fieldHelpTip(field, context) {
  const helpKey = field.helpKey ?? `help.${field.key}`;
  if (!context.translate.has(helpKey)) return null;
  return helpTip(field.key, context.translate(`field.${field.key}`), context.translate(helpKey), context);
}

function labelRow(label, tip) {
  return element('div', { className: 'label-row' }, [label, tip?.button, tip?.bubble]);
}

function fieldInput(field, value, { onSettingChange: onChange, translate, idFor }) {
  const id = idFor(`field-${field.key}`);
  const disabled = Boolean(field.locked);
  const emit = (rawValue) => onChange(field.key, coerceFieldValue(field, rawValue));
  if (field.type === 'boolean') {
    return element('input', { id, type: 'checkbox', disabled, checked: Boolean(value), onChange: (event) => emit(event.target.checked) });
  }
  if (field.type === 'select') {
    return element(
      'select',
      { id, disabled, onChange: (event) => emit(event.target.value) },
      field.options.map((option) => element('option', { value: option, selected: option === value }, optionLabel(option, translate))),
    );
  }
  if (field.type === 'textarea') {
    return element('textarea', { id, disabled, rows: 5, value: value ?? '', onInput: (event) => emit(event.target.value) });
  }
  if (field.type === 'range') {
    const output = element('output', { className: 'range-value' }, String(value));
    const input = element('input', {
      id,
      type: 'range',
      disabled,
      min: field.min,
      max: field.max,
      step: field.step,
      value,
      onInput: (event) => {
        output.textContent = event.target.value;
        emit(event.target.value);
      },
    });
    return element('div', { className: 'range-row' }, [input, output]);
  }
  if (field.type === 'combo') {
    const listId = idFor(`options-${field.key}`);
    return element('div', {}, [
      element('input', { id, type: 'text', disabled, list: listId, value: value ?? '', onChange: (event) => emit(event.target.value) }),
      element(
        'datalist',
        { id: listId },
        field.options.map((option) => element('option', { value: option })),
      ),
    ]);
  }
  const numeric = field.type === 'number';
  return element('input', {
    id,
    type: numeric ? 'number' : 'text',
    disabled,
    min: field.min,
    max: field.max,
    step: field.step,
    value: value ?? '',
    placeholder: field.optional ? translate('hint.optional') : undefined,
    onChange: (event) => emit(event.target.value),
  });
}

function restartBadge(field, { translate, sessionActive, liveSettings }) {
  const needsRestart = sessionActive && liveSettings && !field.liveUpdate;
  return needsRestart ? element('span', { className: 'badge' }, translate('settings.restartBadge')) : null;
}

function lockedBadge(field, { translate }) {
  return field.locked ? element('span', { className: 'badge' }, translate('settings.lockedBadge')) : null;
}

function fieldRow(field, value, context, { labelHidden = false } = {}) {
  const tip = labelHidden ? null : fieldHelpTip(field, context);
  const label = element('label', { for: context.idFor(`field-${field.key}`) }, [
    element('span', { className: labelHidden ? 'visually-hidden' : '' }, context.translate(`field.${field.key}`)),
    labelHidden ? null : lockedBadge(field, context),
    labelHidden ? null : restartBadge(field, context),
  ]);
  const rowClass = field.type === 'boolean' ? 'field field-inline' : 'field';
  return element('div', { className: rowClass }, [labelRow(label, tip), fieldInput(field, value, context)]);
}

function groupTitleRepeatsField(group, groupFields, translate) {
  return groupFields.length === 1 && translate(`group.${group}`) === translate(`field.${groupFields[0].key}`);
}

function groupSections(fields, settings, context, { openByDefault = false, foldPrefix = '' } = {}) {
  const groups = new Map();
  for (const field of visibleFields(fields, settings)) {
    if (!groups.has(field.group)) groups.set(field.group, []);
    groups.get(field.group).push(field);
  }
  return [...groups.entries()].flatMap(([group, groupFields]) => {
    const labelHidden = groupTitleRepeatsField(group, groupFields, context.translate);
    const tip = labelHidden ? fieldHelpTip(groupFields[0], context) : null;
    const foldName = `${foldPrefix}${group}`;
    const section = element('details', { className: 'group', open: context.isGroupOpen(foldName, openByDefault), dataset: { group } }, [
      element('summary', {}, [
        element('h3', {}, context.translate(`group.${group}`)),
        tip?.button,
        labelHidden ? lockedBadge(groupFields[0], context) : null,
        labelHidden ? restartBadge(groupFields[0], context) : null,
      ]),
      ...groupFields.map((field) => fieldRow(field, settings[field.key], context, { labelHidden })),
    ]);
    section.addEventListener('toggle', () => context.onGroupToggle(foldName, section.open));
    return [section, tip?.bubble];
  });
}

function keyStateText({ translate, keyState }, className) {
  const hasKey = keyState.kind !== 'missing';
  return element('span', { className: `${className} ${hasKey ? 'ok' : 'warn'}` }, translate(hasKey ? 'settings.keySet' : 'settings.keyMissing'));
}

function keyAction(props, platformLabel) {
  const { translate, keyState, keyLocked, idFor, onKeyOpen } = props;
  if (keyState.kind === 'injected') return element('span', { className: 'hint' }, translate('key.injected'));
  if (!keyState.canEdit) return element('span', { className: 'hint' }, translate('key.notProvided', { platform: platformLabel }));
  const stored = keyState.kind === 'stored';
  return element(
    'button',
    {
      type: 'button',
      id: idFor('key-button'),
      className: stored ? 'ghost key-button' : 'key-button needs-key',
      disabled: Boolean(keyLocked),
      'aria-label': translate(stored ? 'key.manage' : 'key.add', { platform: platformLabel }),
      onClick: onKeyOpen,
    },
    [
      ...labelWithIcon('key', stored ? translate('key.lastFour', { lastFour: keyState.lastFour }) : translate('control.addKey')),
      keyStateText(props, 'key-state'),
    ],
  );
}

function keyStatus(props) {
  const { translate, platform, keyState, connectionMode } = props;
  const platformLabel = translate(platform.labelKey);
  const title = translate('settings.apiKey', { platform: platformLabel });
  const notices = [
    connectionMode === 'mock' ? translate('settings.keyMockNotice') : null,
    keyState.canEdit ? translate('settings.keyNotice', { platform: platformLabel }) : null,
  ]
    .filter(Boolean)
    .join(' ');
  const hasButton = keyState.kind !== 'injected' && keyState.canEdit;
  const label = element('span', { className: 'label' }, [title, hasButton ? null : keyStateText(props, 'badge')]);
  return element('div', { className: 'field key-field' }, [
    labelRow(label, notices ? helpTip('key', title, notices, props) : null),
    element('div', { className: 'key-row' }, keyAction(props, platformLabel)),
  ]);
}

function presetNameForm(props) {
  const { translate, idFor, typedPresetName, onPresetType, onPresetName, onPresetNameCancel } = props;
  const input = element('input', {
    id: idFor('preset-name'),
    type: 'text',
    maxLength: 60,
    value: typedPresetName,
    onInput: () => onPresetType(input.value),
    placeholder: translate('preset.namePlaceholder'),
    'aria-label': translate('preset.nameLabel'),
  });
  const saveLabel = translate('preset.saveNamed');
  const saveButton = element('button', { type: 'submit', className: 'icon-button', title: saveLabel }, labelWithIcon('check', saveLabel, { textHidden: true }));
  return element(
    'form',
    {
      className: 'key-row preset-name',
      onSubmit: (event) => {
        event.preventDefault();
        onPresetName(input.value);
      },
      onKeydown: (event) => {
        if (event.key !== 'Escape') return;
        event.stopPropagation();
        onPresetNameCancel();
      },
    },
    [input, saveButton, iconButton('close', translate('preset.cancel'), { onClick: onPresetNameCancel })],
  );
}

function presetPicker(props) {
  const { translate, presets, presetId, sessionActive, idFor, onPresetChoose, onPresetSave, onPresetDelete, typedPresetName = null } = props;
  const isNaming = typedPresetName !== null;
  if (!presets.length && !onPresetSave) return null;
  const presetSelect = presets.length
    ? element(
        'select',
        {
          id: idFor('preset'),
          disabled: sessionActive,
          onChange: (event) => event.target.value && onPresetChoose(event.target.value),
        },
        [
          element('option', { value: '', selected: !presetId }, translate('preset.choose')),
          ...presets.map((preset) => element('option', { value: preset.id, selected: preset.id === presetId }, preset.name)),
        ],
      )
    : null;
  const saveButton = onPresetSave ? iconButton('save', translate('preset.save'), { onClick: onPresetSave, 'aria-expanded': String(isNaming) }) : null;
  const deleteButton = onPresetDelete ? iconButton('trash', translate('preset.delete'), { onClick: onPresetDelete, disabled: sessionActive }) : null;
  const title = translate('preset.title');
  const label = presetSelect ? element('label', { for: idFor('preset') }, title) : element('span', { className: 'label' }, title);
  return element('div', { className: 'field preset-field' }, [
    labelRow(label, presets.length ? helpTip('preset', title, translate('preset.hint'), props) : null),
    element('div', { className: 'key-row' }, [presetSelect, deleteButton, saveButton]),
    isNaming && onPresetSave ? presetNameForm(props) : null,
  ]);
}

function modelPicker(props) {
  const { translate, platforms, platform, settings, sessionActive, adapterLabel, idFor } = props;
  const platformSelect = element(
    'select',
    { id: idFor('platform'), disabled: sessionActive, onChange: (event) => props.onPlatformChange(event.target.value) },
    platforms.map((candidate) => element('option', { value: candidate.id, selected: candidate.id === platform.id }, translate(candidate.labelKey))),
  );
  const modelsByAdapter = new Map();
  for (const model of platform.models) {
    if (!modelsByAdapter.has(model.adapterId)) modelsByAdapter.set(model.adapterId, []);
    modelsByAdapter.get(model.adapterId).push(model);
  }
  const modelSelect = element(
    'select',
    { id: idFor('model'), disabled: sessionActive, onChange: (event) => props.onModelChange(event.target.value) },
    [...modelsByAdapter.entries()].map(([adapterId, models]) =>
      element(
        'optgroup',
        { label: adapterLabel(adapterId) },
        models.map((model) => element('option', { value: model.id, selected: model.id === settings.model }, model.id)),
      ),
    ),
  );
  return element('section', { className: 'group picker' }, [
    element('div', { className: 'field' }, [element('label', { for: idFor('platform') }, translate('settings.platform')), platformSelect]),
    element('div', { className: 'field' }, [element('label', { for: idFor('model') }, translate('settings.model')), modelSelect]),
    keyStatus(props),
  ]);
}

function unusedCommonNote(props) {
  const { translate, adapter, unusedCommonKeys = [] } = props;
  if (!unusedCommonKeys.length) return null;
  const keys = unusedCommonKeys.map((key) => translate(`field.${key}`)).join(', ');
  return element('p', { className: 'hint' }, translate('settings.commonUnused', { engine: translate(adapter.labelKey), keys }));
}

function fieldBlocks(props, context) {
  const { translate, adapter, settings, commonKeys } = props;
  const commonFields = adapter.fields.filter((field) => commonKeys.includes(field.key));
  const ownFields = adapter.fields.filter((field) => !commonKeys.includes(field.key));
  return [
    commonFields.length ? element('p', { className: 'subhead' }, translate('settings.commonTitle')) : null,
    ...groupSections(commonFields, settings, context, { openByDefault: true, foldPrefix: COMMON_FOLD_PREFIX }),
    unusedCommonNote(props),
    ...toolsSection(props),
    ownFields.length ? element('p', { className: 'subhead' }, translate('settings.engineTitle', { engine: translate(adapter.labelKey) })) : null,
    ...groupSections(ownFields, settings, context),
  ];
}

function applyRow(props) {
  const { translate, adapter, sessionActive, applyMessage } = props;
  if (!sessionActive) return null;
  if (!adapter.capabilities.liveSettings) {
    return element('div', { className: 'apply-row' }, element('p', { className: 'hint' }, translate('settings.appliesOnStart')));
  }
  return element('div', { className: 'apply-row' }, [
    element('button', { type: 'button', className: 'primary', onClick: props.onApply }, labelWithIcon('check', translate('settings.apply'))),
    applyMessage ? element('p', { className: 'hint strong' }, applyMessage) : null,
  ]);
}

const SAME_ID = (name) => name;

export function renderSettingsPanel(container, panelProps) {
  const props = { idFor: SAME_ID, ...panelProps };
  const { translate, adapter, micFields, micSettings, sessionActive } = props;
  const context = {
    translate,
    idFor: props.idFor,
    sessionActive,
    liveSettings: adapter.capabilities.liveSettings,
    onSettingChange: props.onSettingChange,
    isGroupOpen: props.isGroupOpen,
    onGroupToggle: props.onGroupToggle,
  };
  const micContext = { ...context, sessionActive: false, onSettingChange: props.onMicChange };
  const micTitle = translate('settings.personalTitle');
  replaceKeepingScroll(
    container,
    [
      element('div', { className: 'block' }, [
        element('div', { className: 'settings-head' }, [
          element('h2', {}, translate('settings.modelTitle')),
          props.onShare ? iconButton('share', translate('share.title'), { id: props.idFor('share-open'), part: 'share-open', onClick: props.onShare }) : null,
        ]),
        presetPicker(props),
        modelPicker(props),
        ...fieldBlocks(props, context),
      ]),
      element('div', { className: 'block' }, [
        labelRow(element('h2', {}, micTitle), helpTip('mic', micTitle, translate('settings.personalNotice'), props)),
        ...visibleFields(micFields, micSettings).map((field) => fieldRow(field, micSettings[field.key], micContext)),
      ]),
      applyRow(props),
    ].filter(Boolean),
  );
}
