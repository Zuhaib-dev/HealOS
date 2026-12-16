module.exports = ({ config }) => {
  const preview = process.env.EXPO_PUBLIC_PRIVATE_TEST === "1";
  if (preview && process.env.HEALOS_ANDROID_RELEASE === "1") {
    throw Error(
      "Private testing and public release settings cannot be combined.",
    );
  }
  if (!preview && process.env.HEALOS_ANDROID_RELEASE !== "1") return config;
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
    version: preview ? "0.4.0-preview.1" : "0.4.0",
    android: {
      ...config.android,
      package: preview ? "com.healos.patient.preview" : "com.healos.patient",
      versionCode: 4,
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
