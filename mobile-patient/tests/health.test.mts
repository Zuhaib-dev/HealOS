import assert from "node:assert/strict";
import { test } from "node:test";
import { apiOrigin } from "../src/session.ts";
import { checkHealth } from "../src/health.ts";

const url = "https://api.example.com/health";
const live = { success: true, message: "HealOS v1.0.0 is running" };

test("bad configuration fails closed even in development", () => {
  for (const origin of [
    "",
    "invalid",
    "http://api.example.com",
    "https://api.example.com/api/v1",
    "https://user:pass@api.example.com/",
    "https://api.example.com/?q=example",
    "https://api.example.com/#example",
  ]) {
    assert.equal(apiOrigin(origin, true), null);
  }
});

test("one manual check sends no credentials or patient data", async (t) => {
  const request = t.mock.method(globalThis, "fetch", async () =>
    Response.json(live),
  );
  const controller = new AbortController();
  assert.equal(await checkHealth(url, controller), true);
  assert.equal(request.mock.callCount(), 1);
  assert.deepEqual(request.mock.calls[0]?.arguments, [
    url,
    {
      headers: { Accept: "application/json" },
      credentials: "omit",
      redirect: "error",
      signal: controller.signal,
    },
  ]);
});

test("failures and unexpected payloads allow an explicit retry", async (t) => {
  const responses = [
    new Error("offline"),
    new Response("not JSON"),
    Response.json(live, { status: 503 }),
    Response.json({ success: true }),
    Response.json({ ...live, success: false }),
    Response.json(live),
  ];
  t.mock.method(globalThis, "fetch", async () => {
    const next = responses.shift();
    if (next instanceof Error) throw next;
    return next;
  });
  for (const expected of [false, false, false, false, false, true]) {
    assert.equal(await checkHealth(url, new AbortController()), expected);
  }
});

test("an unresponsive request is aborted after eight seconds", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const controller = new AbortController();
  t.mock.method(
    globalThis,
    "fetch",
    () =>
      new Promise((_, reject) => {
        controller.signal.addEventListener("abort", () =>
          reject(new Error("timeout")),
        );
      }),
  );
  const result = checkHealth(url, controller);
  t.mock.timers.tick(8000);
  assert.equal(controller.signal.aborted, true);
  assert.equal(await result, false);
});
