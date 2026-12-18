import { test } from "node:test";
import assert from "node:assert/strict";
import { releaseStatus, checkRelease } from "../src/release.ts";
test("distinguishes minimum and optional builds, ignoring invalid policy", () => {
  const policy = { minimum: 5, latest: 7 };
  assert.equal(releaseStatus(4, policy), "required");
  assert.equal(releaseStatus(5, policy), "available");
  assert.equal(releaseStatus(7, policy), "current");
  for (const bad of [
    null,
    {},
    { minimum: 8, latest: 7 },
    { minimum: "8", latest: 9 },
  ])
    assert.equal(releaseStatus(4, bad), "current");
});
test("an unavailable release service never receives patient headers or blocks startup", async (t) => {
  const mock = t.mock.method(globalThis, "fetch", async () => {
    throw Error();
  });
  assert.equal(await checkRelease("https://example.test", 5), "current");
  assert.equal(mock.mock.calls[0]!.arguments[1]!.credentials, "omit");
  assert.equal(mock.mock.calls[0]!.arguments[1]!.headers, undefined);
});
