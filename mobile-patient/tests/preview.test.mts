import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
const loadConfig = createRequire(import.meta.url);
const configure = loadConfig("../app.config.cjs");
const config = loadConfig("../app.json").expo;

test("private Android builds stay separate and reject a public backend or mixed flags", () => {
  const old = process.env;
  try {
    process.env = { NODE_ENV: "test" };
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

test("validates Android notification settings against the signed variant and rejects private keys", async (t) => {
  const { mkdtempSync, writeFileSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const directory = mkdtempSync(tmpdir() + "/healos-provider-");
  const file = directory + "/google-services.json";
  const old = process.env;
  t.after(() => {
    process.env = old;
    rmSync(directory, { recursive: true });
  });
  process.env = {
    NODE_ENV: "test",
    HEALOS_ANDROID_RELEASE: "1",
    EXPO_PUBLIC_EXPO_PROJECT_ID: "12345678-1234-1234-1234-123456789012",
  };
  assert.throws(() => configure({ config }));
  process.env.HEALOS_GOOGLE_SERVICES_FILE = file;
  writeFileSync(file, JSON.stringify({ private_key: "synthetic" }));
  assert.throws(() => configure({ config }));
  const client = [
    {
      client_info: {
        android_client_info: { package_name: "com.healos.patient.preview" },
      },
    },
  ];
  writeFileSync(file, JSON.stringify({ client }));
  assert.throws(() => configure({ config }));
  delete process.env.HEALOS_ANDROID_RELEASE;
  process.env.EXPO_PUBLIC_PRIVATE_TEST = "1";
  process.env.EXPO_PUBLIC_API_ORIGIN = "https://mac.example.ts.net";
  const build = configure({ config });
  assert.equal(build.android.googleServicesFile, file);
  assert.equal(
    build.extra.eas.projectId,
    process.env.EXPO_PUBLIC_EXPO_PROJECT_ID,
  );
  process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID = "invalid";
  assert.throws(() => configure({ config }));
});
