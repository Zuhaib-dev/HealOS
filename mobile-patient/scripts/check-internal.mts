import { readFileSync } from "node:fs";
import { apiOrigin } from "../src/session.ts";

const { expo } = JSON.parse(
  readFileSync(new URL("../app.json", import.meta.url), "utf8"),
);
const origin = apiOrigin(process.env.EXPO_PUBLIC_API_ORIGIN, false);
if (!origin || origin !== process.env.EXPO_PUBLIC_API_ORIGIN) {
  throw Error(
    "Set EXPO_PUBLIC_API_ORIGIN to the approved HTTPS pilot origin without a trailing slash.",
  );
}
// Screenshot prevention uses the secure window flag. No photo library access is needed.
const blocked = [
  "READ_EXTERNAL_STORAGE",
  "WRITE_EXTERNAL_STORAGE",
  "READ_MEDIA_IMAGES",
  "SYSTEM_ALERT_WINDOW",
];
if (
  !blocked.every((name) =>
    expo.android?.blockedPermissions?.includes("android.permission." + name),
  ) ||
  expo.android?.allowBackup !== false ||
  expo.android.package !== "com.healos.patient.dev" ||
  expo.ios?.bundleIdentifier !== "com.healos.patient.dev"
) {
  throw Error(
    "Review internal app identifiers, permissions and Android backup settings before staging.",
  );
}
console.log(
  "Internal build configuration checked. Verify origin ownership and device sign-off before distribution.",
);
