import Constants, { ExecutionEnvironment } from "expo-constants";
import { Platform } from "react-native";

const webClientId = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;
const iosClientId = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID;
export const canUseGoogle = Boolean(
  webClientId &&
  process.env.EXPO_PUBLIC_API_ORIGIN?.startsWith("https://") &&
  Constants.executionEnvironment !== ExecutionEnvironment.StoreClient &&
  (Platform.OS === "android" || (Platform.OS === "ios" && iosClientId)),
);

export async function chooseGoogleAccount() {
  if (!canUseGoogle) throw Error();
  const { GoogleSignin } =
    await import("@react-native-google-signin/google-signin");
  GoogleSignin.configure({ webClientId, iosClientId });
  await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
  // Always prompt on shared devices. Only the HealOS session may persist.
  try {
    const signIn = await GoogleSignin.signIn();
    if (signIn.type === "cancelled") return null;
    if (!signIn.data.idToken) throw Error();
    return signIn.data.idToken;
  } finally {
    await GoogleSignin.signOut().catch(() => undefined);
  }
}
