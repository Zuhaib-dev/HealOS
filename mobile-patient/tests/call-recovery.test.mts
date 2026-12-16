import assert from "node:assert/strict";
import { test } from "node:test";
import { retryDelay, restoreCallControls } from "../src/call-recovery.ts";

test("video recovery is bounded, foreground-only and stops on rejected tickets", () => {
  assert.deepEqual(
    [0, 1, 2, 3].map((n) => retryDelay(n, true)),
    [1500, 4000, 8000, null],
  );
  assert.equal(retryDelay(0, false), null);
  for (const status of [401, 403, 404, 429, 499])
    assert.equal(retryDelay(0, true, status), null);
  assert.equal(retryDelay(0, true, 503), 1500);
});
test("new media tracks respect previous mute and camera settings", () => {
  const audio = { enabled: true },
    video = { enabled: true };
  const stream = {
    getAudioTracks: () => [audio],
    getVideoTracks: () => [video],
  };
  restoreCallControls(stream, { mic: false, camera: false });
  assert.equal(audio.enabled, false);
  assert.equal(video.enabled, false);
  restoreCallControls(stream, { mic: true, camera: false });
  assert.equal(audio.enabled, true);
  assert.equal(video.enabled, false);
});
