import { AppState, Platform } from "react-native";
import * as SecureStore from "expo-secure-store";

const key = "healos.ui.sounds.v1";
let enabled: boolean | undefined;
let playing = false;

export async function soundEnabled() {
  if (Platform.OS === "web") return false;
  if (enabled === undefined)
    enabled = (await SecureStore.getItemAsync(key)) === "on";
  return enabled;
}
export async function setSoundEnabled(next: boolean) {
  await SecureStore.setItemAsync(key, next ? "on" : "off");
  enabled = next;
}

export async function playConfirmation() {
  if (playing || AppState.currentState !== "active") return;
  playing = true;
  try {
    if (!(await soundEnabled())) return;
    const { createAudioPlayer, setAudioModeAsync } = await import("expo-audio");
    await setAudioModeAsync({
      playsInSilentMode: false,
      shouldPlayInBackground: false,
      interruptionMode: "mixWithOthers",
    });
    if (!enabled || AppState.currentState !== "active") return;
    const player = createAudioPlayer(require("../assets/confirm.wav"));
    player.volume = 0.38;
    try {
      player.play();
    } finally {
      setTimeout(() => {
        try {
          player.release();
        } catch {
          /* The audio module may be unavailable. */
        }
      }, 1200);
    }
    await new Promise<void>((resolve) => setTimeout(resolve, 500));
  } catch {
    // Audio feedback is optional. The screen still reports the result.
  } finally {
    playing = false;
  }
}
