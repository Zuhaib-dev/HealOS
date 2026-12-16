// Each retry obtains a fresh, appointment-scoped ticket. Do not retry a
// rejection, an explicit hang-up, or a call that is no longer foregrounded.
export function retryDelay(failures: number, foreground: boolean, status = 0) {
  if (!foreground || (status !== 0 && ![502, 503, 504].includes(status)))
    return null;
  return [1500, 4000, 8000][failures] ?? null;
}

export function restoreCallControls(
  stream: {
    getAudioTracks(): { enabled: boolean }[];
    getVideoTracks(): { enabled: boolean }[];
  },
  controls: { mic: boolean; camera: boolean },
) {
  for (const track of stream.getAudioTracks()) track.enabled = controls.mic;
  for (const track of stream.getVideoTracks()) track.enabled = controls.camera;
}
