import assert from "node:assert/strict";
import { test } from "node:test";
import {
  AuthError,
  apiOrigin,
  PatientSession,
  type Vault,
} from "../src/session.ts";

const origin = "https://dev.example.test";
const user = {
  id: "one",
  role: "USER",
  isEmailVerified: true,
  profileComplete: false,
};
const patient = { ...user, role: "PATIENT", profileComplete: true };
const pair = {
  success: true,
  user,
  token: "access",
  refreshToken: "refresh",
  expiresIn: 600,
};
const rotated = { ...pair, token: "next-access", refreshToken: "next-refresh" };
const input = { email: "one@example.test", password: "Example!Password1" };

function memoryVault(): Vault {
  let record: string | null = null;
  return {
    async read() {
      return record;
    },
    async write(value) {
      record = value;
    },
    async clear() {
      record = null;
    },
  };
}
function response(body: unknown, status = 200) {
  return Response.json(body, { status });
}

test("only debug builds allow fixed local development hosts", () => {
  assert.equal(apiOrigin(undefined, false), null);
  assert.equal(apiOrigin(undefined, true), "http://127.0.0.1:5001");
  assert.equal(apiOrigin(origin + "/", false), origin);
  assert.equal(apiOrigin("http://10.0.2.2:5001", true), "http://10.0.2.2:5001");
  for (const value of [
    "http://10.0.2.2:5001",
    "http://192.168.0.3",
    "https://x:y@example.com",
    origin + "/api/v1",
    origin + "?token=fake",
  ]) {
    assert.equal(apiOrigin(value, false), null);
  }
});

test("remembered sign-in stores only an origin and a refresh credential, revalidating after unlock", async (t) => {
  const vault = memoryVault();
  const calls: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    calls.push(url.replace(origin + "/api/v1", ""));
    assert.equal(init.credentials, "omit");
    if (url.endsWith("/login")) return response(pair);
    if (url.endsWith("/refresh")) {
      assert.deepEqual(JSON.parse(String(init.body)), {
        refreshToken: "refresh",
      });
      return response(rotated);
    }
    return response({ success: true, user });
  });
  const first = new PatientSession(origin, vault);
  assert.deepEqual(await first.signIn("login", input, true), user);
  assert.equal(first.lock(), true);
  await assert.rejects(first.me(), { status: 401 });
  assert.deepEqual(JSON.parse((await vault.read())!), {
    origin,
    refreshToken: "refresh",
  });
  const restored = new PatientSession(origin, vault);
  await restored.unlock();
  assert.deepEqual(JSON.parse((await vault.read())!), {
    origin,
    refreshToken: "next-refresh",
  });
  assert.deepEqual(calls, [
    "/auth/mobile/login",
    "/auth/me",
    "/auth/mobile/refresh",
    "/auth/me",
  ]);
  const other = new PatientSession("https://other.example.test", vault);
  await assert.rejects(other.unlock(), { status: 401 });
  assert.equal(calls.length, 4);
});

test("concurrent unauthorized reads share one refresh and each retry once", async (t) => {
  let rotations = 0,
    reads = 0;
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    if (url.endsWith("/login")) return response(pair);
    if (url.endsWith("/refresh")) {
      rotations++;
      return response(rotated);
    }
    const auth = new Headers(init.headers).get("Authorization");
    if (++reads > 1 && auth !== "Bearer next-access") return response({}, 401);
    return response({ success: true, user });
  });
  const vault = memoryVault();
  const session = new PatientSession(origin, vault);
  await session.signIn("login", input, false);
  await Promise.all([session.me(), session.me()]);
  assert.equal(rotations, 1);
  assert.equal(reads, 5);
  assert.equal(await vault.read(), null);
});

test("onboarding consumes replacement credentials, then verifies the new role", async (t) => {
  const vault = memoryVault();
  const session = new PatientSession(origin, vault);
  const profile = { dob: "1995-10-20" };
  const requests: RequestInit[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    requests.push(init);
    if (url.endsWith("/verify-otp")) return response(pair);
    if (url.endsWith("/patient-profile"))
      return response({ ...rotated, user: patient });
    return response({
      success: true,
      user: requests.length > 2 ? patient : user,
    });
  });
  await session.signIn(
    "verify-otp",
    { email: input.email, otp: "111111" },
    true,
  );
  assert.deepEqual(await session.onboard(profile), patient);
  assert.equal(requests[2]?.method, "PUT");
  assert.deepEqual(JSON.parse(String(requests[2]?.body)), profile);
  assert.equal(
    new Headers(requests[3]?.headers).get("Authorization"),
    "Bearer next-access",
  );
  assert.doesNotMatch((await vault.read())!, /1995|access|@/);
});

test("offline logout clears credentials and a late response cannot restore an old account", async (t) => {
  const vault = memoryVault();
  const session = new PatientSession(origin, vault);
  let late: (r: Response) => void = () => {};
  let delay = false;
  t.mock.method(globalThis, "fetch", async (url: string) => {
    if (url.endsWith("/login")) return response(pair);
    if (url.endsWith("/logout")) throw new Error("offline");
    if (delay)
      return new Promise<Response>((resolve) => {
        late = resolve;
      });
    return response({ success: true, user });
  });
  await session.signIn("login", input, true);
  delay = true;
  const pending = session.me();
  await session.logout();
  late(response({ success: true, user }));
  await assert.rejects(pending, { status: 499 });
  assert.equal(await vault.read(), null);
  await assert.rejects(session.me(), { status: 401 });
});

test("a late response from a previous patient cannot replace a new sign-in", async (t) => {
  const vault = memoryVault();
  const session = new PatientSession(origin, vault);
  let complete: (result: Response) => void = () => {};
  const other = { ...patient, id: "two" };
  let step = 0;
  t.mock.method(globalThis, "fetch", async (url: string) => {
    if (url.endsWith("/logout")) return new Response(null, { status: 204 });
    switch (++step) {
      case 1:
        return response(pair);
      case 2:
        return response({ success: true, user });
      case 3:
        return new Promise<Response>((resolve) => {
          complete = resolve;
        });
      case 4:
        return response({ ...rotated, user: other });
      default:
        return response({ success: true, user: other });
    }
  });
  await session.signIn("login", input, true);
  const old = session.me();
  await session.logout();
  await session.signIn("login", { ...input, email: "two@example.test" }, true);
  complete(response({ success: true, user }));
  await assert.rejects(old, { status: 499 });
  assert.deepEqual(await session.me(), other);
  assert.equal(
    JSON.parse((await vault.read())!).refreshToken,
    rotated.refreshToken,
  );
});

test("a mismatched identity or invalid role fails closed", async (t) => {
  const vault = memoryVault();
  const session = new PatientSession(origin, vault);
  const replies = [
    pair,
    { success: true, user: { ...user, id: "someone-else" } },
    { success: true },
    { ...pair, user: { ...user, role: "DOCTOR" } },
    { success: true },
  ];
  t.mock.method(globalThis, "fetch", async () => response(replies.shift()));
  await assert.rejects(session.signIn("login", input, true), { status: 401 });
  assert.equal(await vault.read(), null);
  await assert.rejects(session.signIn("login", input, true), { status: 401 });
  assert.equal(await vault.read(), null);
});

test("verification errors expose only a status and flag", async (t) => {
  t.mock.method(globalThis, "fetch", async () =>
    response({ requiresVerification: true, message: input.email }, 403),
  );
  await assert.rejects(
    new PatientSession(origin, memoryVault()).signIn("login", input, false),
    (e: unknown) =>
      e instanceof AuthError &&
      e.verification &&
      !e.message.includes(input.email),
  );
});

test("a rejected refresh clears remembered credentials", async (t) => {
  const vault = memoryVault();
  await vault.write(JSON.stringify({ origin, refreshToken: "stale" }));
  const session = new PatientSession(origin, vault);
  t.mock.method(globalThis, "fetch", async () => response({}, 401));
  await assert.rejects(session.unlock(), { status: 401 });
  assert.equal(await vault.read(), null);
});

test("a failed secure write prevents remembered sign-in", async (t) => {
  const vault = memoryVault();
  vault.write = async () => {
    throw new Error("unavailable");
  };
  const session = new PatientSession(origin, vault);
  t.mock.method(globalThis, "fetch", async () => response(pair));
  await assert.rejects(session.signIn("login", input, true), { status: 507 });
  await assert.rejects(session.me(), { status: 401 });
  assert.equal(await vault.read(), null);
});

test("Google sign-in requires HTTPS and persists only the rotating HealOS credential", async (t) => {
  const vault = memoryVault();
  const body = { idToken: "synthetic-google-token" };
  const local = new PatientSession("http://127.0.0.1:5001", vault);
  await assert.rejects(local.signIn("google", body, true), { status: 403 });
  const patientSession = new PatientSession(origin, vault);
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    if (url.endsWith("/google")) {
      assert.deepEqual(JSON.parse(String(init.body)), body);
      return response({ ...pair, user: patient });
    }
    return response({ success: true, user: patient });
  });
  assert.deepEqual(await patientSession.signIn("google", body, true), patient);
  assert.deepEqual(JSON.parse((await vault.read())!), {
    origin,
    refreshToken: "refresh",
  });
  await assert.rejects(
    patientSession.linkGoogle(async () => {
      patientSession.lock();
      return body.idToken;
    }),
    { status: 499 },
  );
});
