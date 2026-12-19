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

test("production checks reject mixed identities, other origins and mismatched signing certificates", async (t) => {
  const { spawnSync } = await import("node:child_process");
  const { mkdtempSync, writeFileSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const folder = mkdtempSync(tmpdir() + "/healos-check-");
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const file = folder + "/google-services.json";
  const env = {
    HEALOS_ANDROID_RELEASE: "1",
    EXPO_PUBLIC_API_ORIGIN: "https://healos.onrender.com",
    EXPO_PUBLIC_PORTAL_ORIGIN: "https://healos-theta.vercel.app",
    EXPO_PUBLIC_EXPO_PROJECT_ID: "b54fc69b-01dc-4aa5-acb5-87c2e34037bc",
    HEALOS_GOOGLE_SERVICES_FILE: file,
    EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID:
      "897908058283-fixture.apps.googleusercontent.com",
  };
  const run = (overrides = {}) =>
    spawnSync(process.execPath, ["scripts/check-production.cjs"], {
      env: { NODE_ENV: "test", ...env, ...overrides },
    }).status;
  const firebase = {
    project_id: "gen-lang-client-0560530133",
    project_number: "800111736477",
  };
  const write = (name: string, hash: string, project_info = firebase) =>
    writeFileSync(
      file,
      JSON.stringify({
        project_info,
        client: [
          {
            client_info: { android_client_info: { package_name: name } },
            oauth_client: [
              {
                client_type: 1,
                android_info: { package_name: name, certificate_hash: hash },
              },
              {
                client_type: 3,
                client_id: env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID,
              },
            ],
          },
        ],
      }),
    );
  const hash = "dfe0b3ab0747b4a8bbf52cb22b061f5c0a89e834";
  write("com.healos.patient.preview", hash);
  assert.notEqual(run(), 0);
  write("com.healos.patient", "incorrect");
  assert.notEqual(run(), 0);
  for (const mismatch of [{ project_id: "other" }, { project_number: "123" }]) {
    write("com.healos.patient", hash, { ...firebase, ...mismatch });
    assert.notEqual(run(), 0);
  }
  write("com.healos.patient", hash);
  assert.equal(run(), 0);
  // Production uses a separate Google Sign-In project, so FCM can omit OAuth entries.
  writeFileSync(
    file,
    JSON.stringify({
      project_info: firebase,
      client: [
        {
          client_info: {
            android_client_info: { package_name: "com.healos.patient" },
          },
        },
      ],
    }),
  );
  assert.equal(run(), 0);
  assert.notEqual(
    run({
      EXPO_PUBLIC_EXPO_PROJECT_ID: "00000000-0000-4000-8000-000000000000",
    }),
    0,
  );
  assert.notEqual(
    run({
      EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID:
        "123-fixture.apps.googleusercontent.com",
    }),
    0,
  );
  assert.notEqual(
    run({ EXPO_PUBLIC_API_ORIGIN: "https://other.onrender.com" }),
    0,
  );
  assert.notEqual(run({ EXPO_PUBLIC_PRIVATE_TEST: "1" }), 0);
});
