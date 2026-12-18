/* global __dirname */
module.exports = ({ config }) => {
  const preview = process.env.EXPO_PUBLIC_PRIVATE_TEST === "1";
  if (preview && process.env.HEALOS_ANDROID_RELEASE === "1") {
    throw Error(
      "Private testing and public release settings cannot be combined.",
    );
  }
  const release = process.env.HEALOS_ANDROID_RELEASE === "1";
  const packageName = preview
    ? "com.healos.patient.preview"
    : release
      ? "com.healos.patient"
      : config.android.package;
  const projectId = process.env.EXPO_PUBLIC_EXPO_PROJECT_ID;
  const firebase = process.env.HEALOS_GOOGLE_SERVICES_FILE;
  const web = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;
  const ios = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID;
  for (const id of [web, ios]) {
    if (id && !/^[a-zA-Z0-9_-]+\.apps\.googleusercontent\.com$/.test(id))
      throw Error("Expected a public Google OAuth client ID.");
  }
  if (ios && !web) throw Error("Set the Google web client ID for iOS sign-in.");
  if ((preview || release) && projectId && !firebase)
    throw Error("Android push requires the Firebase Android client file.");
  if (firebase) {
    const json = JSON.parse(
      require("node:fs").readFileSync(
        require("node:path").resolve(__dirname, firebase),
        "utf8",
      ),
    );
    if (
      !projectId ||
      json.private_key ||
      !json.client?.some(
        (c) => c.client_info?.android_client_info?.package_name === packageName,
      )
    )
      throw Error(
        "Use a Firebase Android client file for " +
          packageName +
          " and an Expo project ID.",
      );
  }
  if (
    projectId &&
    !/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(projectId)
  )
    throw Error("Invalid Expo project UUID.");
  config = {
    ...config,
    ...(projectId && {
      extra: { ...config.extra, eas: { ...config.extra?.eas, projectId } },
    }),
    android: {
      ...config.android,
      ...(firebase && { googleServicesFile: firebase }),
    },
    plugins: [
      ...config.plugins,
      ...(ios
        ? [
            [
              "@react-native-google-signin/google-signin",
              { iosUrlScheme: ios.split(".").reverse().join(".") },
            ],
          ]
        : []),
    ],
  };
  if (!preview && !release) return config;
  if (preview) {
    const api = new URL(process.env.EXPO_PUBLIC_API_ORIGIN);
    if (
      api.protocol !== "https:" ||
      api.origin !== process.env.EXPO_PUBLIC_API_ORIGIN ||
      !api.hostname.endsWith(".ts.net") ||
      process.env.EXPO_PUBLIC_PORTAL_ORIGIN
    ) {
      throw Error(
        "Use the private Tailscale HTTPS origin only for this build.",
      );
    }
  }

  return {
    ...config,
    name: preview ? "HealOS Test" : config.name,
    version: preview ? "0.4.0-preview.4" : "0.4.0",
    android: {
      ...config.android,
      package: packageName,
      versionCode: preview ? 7 : 5,
    },
    plugins: [
      ...config.plugins.filter(
        (plugin) =>
          plugin !== "expo-dev-client" && plugin !== "./scripts/launcher.cjs",
      ),
      ["expo-dev-client", { addGeneratedScheme: false }],
    ],
  };
};
