import { COMMON_SETTING_KEYS } from '../lib/common-settings.js';
import { compactSettings, hasSameSettings } from '../lib/comparison.js';
import { freeName } from '../lib/free-name.js';
import { focusedIn } from '../ui/dom.js';
import { closeInfoTip } from '../ui/info-tip.js';
import { createProfileDialog } from '../ui/profile-dialog.js';
import { renderSettingsPanel } from '../ui/settings-panel.js';

export function createProfileEditor({
  dialogElement,
  translate,
  idFor,
  createSetup,
  catalog,
  credentials,
  presets,
  connectionMode,
  adapterLabel,
  askForKey,
  listening,
  onSave,
}) {
  const openGroups = new Map();
  let editing = null;
  const dialog = createProfileDialog(dialogElement, {
    translate,
    idFor,
    onName: () => {
      editing.isNamedByHand = true;
    },
    onConfirm: confirm,
    onClose: () => {
      editing = null;
    },
  });
  const settingId = (name) => idFor(`profile-${name}`);

  function suggestedName() {
    return freeName(
      editing.setup.settings().model,
      editing.others.map(({ name }) => name),
    );
  }

  function showSettingsTwin() {
    const twin = editing.others.find(({ settings }) => hasSameSettings(settings, editing.setup.snapshot()));
    dialog.showNote(twin ? () => translate('compare.sameSettings', { name: twin.name }) : '');
  }

  function noteEdited({ isPreset = false } = {}) {
    if (!isPreset) editing.presetId = null;
    showSettingsTwin();
    render();
  }

  function chooseModel(choose) {
    choose();
    if (!editing.isNamedByHand) dialog.setName(suggestedName());
    noteEdited();
  }

  function choosePreset(presetId) {
    const preset = presets().find(({ id }) => id === presetId);
    if (!preset) return;
    editing.setup.apply(preset.snapshot);
    editing.presetId = presetId;
    if (!editing.isNamedByHand) dialog.setName(suggestedName());
    noteEdited({ isPreset: true });
  }

  function unmarkPreset() {
    editing.presetId = null;
    const presetSelect = dialog.settings.querySelector(`#${settingId('preset')}`);
    if (presetSelect) presetSelect.value = '';
  }

  function changeSetting(key, value) {
    const { fieldsChanged } = editing.setup.change(key, value);
    if (fieldsChanged) {
      noteEdited();
      return;
    }
    unmarkPreset();
    showSettingsTwin();
  }

  function render() {
    if (!editing) return;
    const { setup } = editing;
    const focusedId = focusedIn(dialog.settings)?.id;
    renderSettingsPanel(dialog.settings, {
      translate,
      idFor: settingId,
      platforms: catalog.platforms,
      platform: setup.platform(),
      adapterLabel,
      adapter: setup.adapter(),
      settings: setup.settings(),
      micFields: [],
      micSettings: {},
      sessionActive: false,
      keyLocked: false,
      keyState: credentials.keyState(setup.platform().id),
      connectionMode: connectionMode(),
      commonKeys: COMMON_SETTING_KEYS,
      unusedCommonKeys: setup.unusedCommonKeys(),
      tools: null,
      isGroupOpen: (group) => openGroups.get(group) ?? false,
      onGroupToggle: (group, open) => openGroups.set(group, open),
      onPlatformChange: (platformId) => chooseModel(() => setup.selectPlatform(platformId)),
      onModelChange: (modelId) => chooseModel(() => setup.selectModel(modelId)),
      onSettingChange: changeSetting,
      onKeyOpen: () => askForKey(setup.platform(), () => dialogElement.querySelector(`#${settingId('key-button')}`)),
      presets: presets(),
      presetId: editing.presetId,
      onPresetChoose: choosePreset,
    });
    if (focusedId) dialog.settings.querySelector(`#${focusedId}`)?.focus?.({ preventScroll: true });
  }

  function confirm() {
    const name = dialogElement.querySelector(`#${idFor('profile-name')}`).value.trim();
    if (!name) {
      dialog.refuseName(() => translate('compare.profileNameEmpty'));
      return;
    }
    const { profile, setup } = editing;
    dialog.close();
    onSave({ profile, name, settings: compactSettings(setup.snapshot()) });
  }

  function open({ profile = null, settings, others }) {
    const setup = createSetup();
    setup.start(settings);
    editing = { profile, setup, others, presetId: null, isNamedByHand: Boolean(profile) };
    dialog.open({ isNew: !profile, name: profile?.name ?? suggestedName() });
    showSettingsTwin();
    render();
  }

  dialog.settings.addEventListener('scroll', () => closeInfoTip(dialog.settings), listening);

  return { open, render, close: dialog.close, isOpen: dialog.isOpen };
}
