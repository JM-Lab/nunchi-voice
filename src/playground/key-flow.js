import { createKeyDialog } from '../ui/key-dialog.js';

const REASON_KEYS = { voice: 'key.neededForVoice' };

export function createKeyFlow({ dialogElement, translate, idFor, keyStore, onSettled, onSaved }) {
  let prompt = null;
  const dialog = createKeyDialog(dialogElement, { translate, idFor, onSave: save, onClear: clear, onCancel: settle });

  function ask({ platform, afterSave, returnFocus }) {
    const platformLabel = translate(platform.labelKey);
    const reasonKey = REASON_KEYS[afterSave];
    prompt = { platformId: platform.id, afterSave };
    dialog.open({
      platform,
      platformLabel,
      hasKey: Boolean(keyStore.read(platform.id)),
      remembered: keyStore.isRemembered(platform.id),
      reason: reasonKey ? translate(reasonKey, { platform: platformLabel }) : '',
      returnFocus,
    });
  }

  function settle() {
    const settled = prompt;
    prompt = null;
    onSettled();
    dialog.close();
    return settled;
  }

  function save({ value, remember }) {
    const { platformId } = prompt;
    if (!keyStore.write(platformId, value || keyStore.read(platformId), remember)) {
      dialog.warn(translate('key.storageBlocked'));
      return;
    }
    onSaved(settle());
  }

  function clear() {
    keyStore.clear(prompt.platformId);
    settle();
  }

  return {
    ask,
    isOpen: dialog.isOpen,
    settleIfAsking: () => {
      if (prompt) settle();
    },
    close: () => {
      if (dialog.isOpen()) dialog.close();
    },
  };
}
