// Keep local debug builds separate from the bundled internal APK.
const { withAppBuildGradle } = require("expo/config-plugins");

module.exports = (config) =>
  withAppBuildGradle(config, (mod) => {
    const source = mod.modResults.contents;
    const marker = /buildTypes\s*\{\s*debug\s*\{/;
    if (!marker.test(source)) throw new Error("Review the Android debug build type.");
    if (!source.includes('applicationIdSuffix ".launcher"')) {
      mod.modResults.contents = source.replace(marker,
        '$&\n            applicationIdSuffix ".launcher"\n            resValue "string", "app_name", "HealOS Dev"');
    }
    return mod;
  });
