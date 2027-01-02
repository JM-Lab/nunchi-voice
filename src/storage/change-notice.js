const CHANGED = 'changed';

function openChannel(channelName) {
  try {
    return new BroadcastChannel(channelName);
  } catch {
    return null;
  }
}

export function createChangeNotice(channelName) {
  function tell() {
    const channel = openChannel(channelName);
    channel?.postMessage(CHANGED);
    channel?.close();
  }

  function onChange(listener) {
    const channel = openChannel(channelName);
    if (!channel) return () => {};
    channel.onmessage = () => listener();
    return () => channel.close();
  }

  return { tell, onChange };
}
