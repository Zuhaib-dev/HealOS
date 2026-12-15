module.exports = ({ config }) => {
  if (process.env.HEALOS_ANDROID_RELEASE !== "1") return config;

  return {
    ...config,
    version: "0.3.0",
    android: {
      ...config.android,
      package: "com.healos.patient",
      versionCode: 3,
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
