import { Platform } from "react-native";
import { playConfirmation } from "./sound";
import * as Haptics from "expo-haptics";

// Native feedback is optional and never determines whether a request succeeded.
export async function feedback(kind: "select" | "success", sound = false) {
  if (kind === "success" && sound) void playConfirmation();
  try {
    if (Platform.OS === "android") {
      await Haptics.performAndroidHapticsAsync(
        kind === "select"
          ? Haptics.AndroidHaptics.Clock_Tick
          : Haptics.AndroidHaptics.Confirm,
      );
    } else if (Platform.OS === "ios") {
      if (kind === "select") await Haptics.selectionAsync();
      else
        await Haptics.notificationAsync(
          Haptics.NotificationFeedbackType.Success,
        );
    }
  } catch {
    // Some devices and Expo Go builds have no haptic engine.
  }
}
