export function stopTracks(stream) {
  for (const track of stream?.getTracks() ?? []) track.stop();
}
