/* global __dirname */
const configure = require("../app.config.cjs");
const { expo } = require("../app.json");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const env = process.env;
const required = [
  "EXPO_PUBLIC_EXPO_PROJECT_ID",
  "HEALOS_GOOGLE_SERVICES_FILE",
  "EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID",
];
const missing = required.filter((name) => !env[name]);
if (missing.length)
  throw Error("Missing public Android configuration: " + missing.join(", "));
if (env.HEALOS_ANDROID_RELEASE !== "1" || env.EXPO_PUBLIC_PRIVATE_TEST === "1")
  throw Error("Expected the public Android build environment.");
if (
  env.EXPO_PUBLIC_API_ORIGIN !== "https://healos.onrender.com" ||
  env.EXPO_PUBLIC_PORTAL_ORIGIN !== "https://healos-theta.vercel.app"
)
  throw Error("Review public origins against the deployed HealOS services.");
const app = configure({ config: expo });
if (
  app.android.package !== "com.healos.patient" ||
  app.android.allowBackup !== false
)
  throw Error(
    "Review public Android application identity and backup settings.",
  );
const config = JSON.parse(
  readFileSync(
    path.resolve(__dirname, "..", env.HEALOS_GOOGLE_SERVICES_FILE),
    "utf8",
  ),
);
// FCM and Google Sign-In intentionally use separate Google projects.
if (
  config.project_info?.project_id !== "gen-lang-client-0560530133" ||
  config.project_info?.project_number !== "800111736477" ||
  env.EXPO_PUBLIC_EXPO_PROJECT_ID !== "b54fc69b-01dc-4aa5-acb5-87c2e34037bc" ||
  !env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID.startsWith("897908058283-")
)
  throw Error("Check the production Firebase, Expo and Google Sign-In projects.");
const client = config.client.find(
  (c) =>
    c.client_info?.android_client_info?.package_name === app.android.package,
);
const oauth = client?.oauth_client ?? [];
// Public certificate SHA-1 from the previous signed public APK.
if (
  oauth.some((c) => c.client_type === 1) &&
  !oauth.some(
    (c) =>
      c.client_type === 1 &&
      c.android_info?.package_name === app.android.package &&
      c.android_info?.certificate_hash?.toLowerCase() ===
        "dfe0b3ab0747b4a8bbf52cb22b061f5c0a89e834",
  )
)
  throw Error(
    "Register the public Android signing SHA-1 and download the updated Firebase client file.",
  );
if (
  oauth.some((c) => c.client_type === 3) &&
  !oauth.some(
    (c) =>
      c.client_type === 3 &&
      c.client_id === env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID,
  )
)
  throw Error(
    "Check that the Google web client matches the public Firebase Android configuration.",
  );
