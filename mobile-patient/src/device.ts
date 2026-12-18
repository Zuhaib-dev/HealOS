import * as SecureStore from "expo-secure-store";
import * as LocalAuthentication from "expo-local-authentication";
import { File, Paths } from "expo-file-system";
import type { Vault } from "./session";

const key = "healos.patient.session.v1";
const options = {
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};
// A non-secret flag in the app sandbox prevents a surviving iOS Keychain entry
// from restoring a session after reinstall. It contains no account information.
const marker = new File(Paths.document, "healos-session-enabled");

export const vault: Vault = {
  async read() {
    if (!marker.exists) return null;
    return SecureStore.getItemAsync(key, options);
  },
  async write(value) {
    await SecureStore.setItemAsync(key, value, options);
    if (!marker.exists) marker.create();
  },
  async clear() {
    if (marker.exists) marker.delete();
    await SecureStore.deleteItemAsync(key, options);
  },
};

export async function savedSession() {
  if (marker.exists) return true;
  await vault.clear();
  return false;
}

export async function verifyDevice() {
  const level = await LocalAuthentication.getEnrolledLevelAsync();
  if (level === LocalAuthentication.SecurityLevel.NONE) return false;
  const result = await LocalAuthentication.authenticateAsync({
    promptMessage: "Unlock HealOS Patient",
    biometricsSecurityLevel: "strong",
    cancelLabel: "Cancel",
    disableDeviceFallback: false,
    fallbackLabel: "Use device passcode",
  });
  return result.success;
}
