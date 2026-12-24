export const MICROPHONE_FIELDS = [
  { key: 'echoCancellation', group: 'mic', type: 'boolean', default: true, liveUpdate: false },
  { key: 'noiseSuppression', group: 'mic', type: 'boolean', default: true, liveUpdate: false },
  { key: 'autoGainControl', group: 'mic', type: 'boolean', default: true, liveUpdate: false },
];

export function microphoneConstraints(micSettings) {
  return { audio: Object.fromEntries(MICROPHONE_FIELDS.map((field) => [field.key, micSettings[field.key]])) };
}

const REFUSAL_KEYS = {
  NotAllowedError: 'error.microphoneDenied',
  SecurityError: 'error.microphoneDenied',
  NotFoundError: 'error.microphoneMissing',
  NotReadableError: 'error.microphoneBusy',
};

export async function openMicrophone(micSettings, mediaDevices = globalThis.navigator?.mediaDevices) {
  if (!mediaDevices?.getUserMedia) throw new Error('error.microphoneUnavailable');
  try {
    return await mediaDevices.getUserMedia(microphoneConstraints(micSettings));
  } catch (error) {
    const refusalKey = REFUSAL_KEYS[error?.name];
    throw refusalKey ? new Error(refusalKey) : error;
  }
}
