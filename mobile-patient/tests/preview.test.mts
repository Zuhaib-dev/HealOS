import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
const loadConfig = createRequire(import.meta.url);
const configure = loadConfig("../app.config.cjs");
const config = loadConfig("../app.json").expo;

test("private Android builds stay separate and reject a public backend or mixed flags", () => {
  const old = process.env;
  try {
    process.env = { ...old };
    delete process.env.EXPO_PUBLIC_PRIVATE_TEST;
    delete process.env.EXPO_PUBLIC_PORTAL_ORIGIN;
    delete process.env.HEALOS_ANDROID_RELEASE;
    assert.equal(
      configure({ config }).android.package,
      "com.healos.patient.dev",
    );
    process.env.HEALOS_ANDROID_RELEASE = "1";
    assert.equal(configure({ config }).android.package, "com.healos.patient");
    process.env.EXPO_PUBLIC_PRIVATE_TEST = "1";
    process.env.EXPO_PUBLIC_API_ORIGIN = "https://mac.example.ts.net";
    assert.throws(() => configure({ config }));
    delete process.env.HEALOS_ANDROID_RELEASE;
    const build = configure({ config });
    assert.equal(build.android.package, "com.healos.patient.preview");
    assert.equal(build.name, "HealOS Test");
    assert.equal(build.android.allowBackup, false);
    process.env.EXPO_PUBLIC_PORTAL_ORIGIN = "https://portal.example.test";
    assert.throws(() => configure({ config }));
    delete process.env.EXPO_PUBLIC_PORTAL_ORIGIN;
    for (const value of [
      "https://example.com",
      "http://mac.example.ts.net",
      "https://mac.example.ts.net/health",
      "https://mac.example.ts.net.example.test",
    ]) {
      process.env.EXPO_PUBLIC_API_ORIGIN = value;
      assert.throws(() => configure({ config }));
    }
  } finally {
    process.env = old;
  }
});
