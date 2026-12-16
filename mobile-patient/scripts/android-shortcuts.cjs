const {
  withAndroidManifest,
  withStringsXml,
  withDangerousMod,
  AndroidConfig,
} = require("expo/config-plugins");
const fs = require("node:fs/promises");
const path = require("node:path");

module.exports = (config) => {
  withAndroidManifest(config, (mod) => {
    const activity = AndroidConfig.Manifest.getMainActivityOrThrow(
      mod.modResults,
    );
    const metadata = (activity["meta-data"] ??= []);
    activity["meta-data"] = metadata.filter(
      (item) => item.$["android:name"] !== "android.app.shortcuts",
    );
    activity["meta-data"].push({
      $: {
        "android:name": "android.app.shortcuts",
        "android:resource": "@xml/patient_shortcuts",
      },
    });
    return mod;
  });
  withStringsXml(config, (mod) => {
    mod.modResults = AndroidConfig.Strings.setStringItem(
      [
        { $: { name: "patient_developer" }, _: "Developer" },
        { $: { name: "patient_developer_name" }, _: "Zuhaib Rashid" },
        { $: { name: "patient_updates" }, _: "App updates" },
      ],
      mod.modResults,
    );
    return mod;
  });
  return withDangerousMod(config, [
    "android",
    async (mod) => {
      const directory = path.join(
        mod.modRequest.platformProjectRoot,
        "app/src/main/res/xml",
      );
      await fs.mkdir(directory, { recursive: true });
      await fs.writeFile(
        path.join(directory, "patient_shortcuts.xml"),
        `<shortcuts xmlns:android="http://schemas.android.com/apk/res/android">
 <shortcut android:shortcutId="developer" android:shortcutShortLabel="@string/patient_developer" android:shortcutLongLabel="@string/patient_developer_name">
 <intent android:action="android.intent.action.VIEW" android:data="https://zuhaibrashid.com" />
 </shortcut>
 <shortcut android:shortcutId="updates" android:shortcutShortLabel="@string/patient_updates">
 <intent android:action="android.intent.action.VIEW" android:data="https://github.com/Zuhaib-dev/HealOS/releases/latest" />
 </shortcut>
 </shortcuts>`,
      );
      return mod;
    },
  ]);
};
