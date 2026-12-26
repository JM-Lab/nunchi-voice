const SAVED_TOOL_SETUP_KEY = 'nunchi-voice.saved-tools';

export function createSavedToolSetup(openStorage) {
  function read() {
    try {
      return JSON.parse(openStorage().getItem(SAVED_TOOL_SETUP_KEY) ?? 'null');
    } catch {
      return null;
    }
  }

  function save(toolSetup) {
    try {
      openStorage().setItem(SAVED_TOOL_SETUP_KEY, JSON.stringify(toolSetup));
    } catch {
      return;
    }
  }

  return { read, save };
}
