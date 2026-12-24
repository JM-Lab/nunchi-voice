function installScriptedMicrophone() {
  if (!navigator.mediaDevices) return;
  const lines = [];
  let context = null;

  function sendSilenceBetweenClips(line) {
    const silence = context.createConstantSource();
    silence.offset.value = 0;
    silence.connect(line);
    silence.start();
  }

  function openLine() {
    context ??= new AudioContext();
    const line = context.createMediaStreamDestination();
    sendSilenceBetweenClips(line);
    lines.push(line);
    return line.stream;
  }

  async function say(clipUrl) {
    const clip = await context.decodeAudioData(await (await fetch(clipUrl)).arrayBuffer());
    const source = context.createBufferSource();
    source.buffer = clip;
    source.connect(lines.at(-1));
    await new Promise((resolve) => {
      source.addEventListener('ended', resolve);
      source.start();
    });
    window.dispatchEvent(new Event('scripted-microphone-spoke'));
    return clip.duration;
  }

  navigator.mediaDevices.getUserMedia = async () => openLine();
  window.scriptedMicrophone = { say };
}

export const SCRIPTED_MICROPHONE_SCRIPT = `(${installScriptedMicrophone.toString()})();`;
