export function createClipLine(context) {
  const destination = context.createMediaStreamDestination();
  const silence = context.createConstantSource();
  let playing = null;

  silence.offset.value = 0;
  silence.connect(destination);
  silence.start();

  function stop() {
    playing?.source.stop();
    playing?.finish(false);
  }

  function play(buffer) {
    stop();
    return new Promise((resolve) => {
      const source = context.createBufferSource();
      const finish = (playedToEnd) => {
        if (playing?.source !== source) return;
        playing = null;
        source.disconnect();
        resolve(playedToEnd);
      };
      playing = { source, finish };
      source.buffer = buffer;
      source.connect(destination);
      source.addEventListener('ended', () => finish(true));
      source.start();
    });
  }

  function close() {
    stop();
    silence.stop();
    silence.disconnect();
  }

  return { stream: destination.stream, play, stop, close };
}
