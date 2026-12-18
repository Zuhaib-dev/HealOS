const expo = require("eslint-config-expo/flat");

module.exports = [
  ...expo,
  {
    ignores: [
      "heal-os-patient-app-design/**",
      "dist/**",
      ".expo/**",
      "android/**",
      "ios/**",
    ],
  },
];
