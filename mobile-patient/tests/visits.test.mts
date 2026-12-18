import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { PatientSession } from "../src/session.ts";
import { clinicDate, clinicTime, doctor, slot } from "../src/visit-display.ts";

const user = {
  id: "patient",
  role: "PATIENT",
  isEmailVerified: true,
  profileComplete: true,
};
const signedIn = {
  success: true,
  user,
  token: "access",
  refreshToken: "refresh",
  expiresIn: 600,
};
const visit = {
  id: "a".repeat(24),
  date: "2027-01-01",
  timeSlot: "12:05",
  slotEndTime: "12:35",
  department: "Sample department",
  doctorName: "Dr. Test",
  status: "CONFIRMED",
  type: "IN_PERSON",
} as const;
const envelope = { success: true, timeZone: "Asia/Kolkata" };
const one = { ...envelope, visit };
const respond = (body: unknown, status = 200) =>
  Response.json(body, { status });

async function setup(
  t: TestContext,
  handle: (path: string, init: RequestInit) => Promise<Response>,
) {
  const origin = "https://dev.example.test";
  let saved: string | null = null;
  const session = new PatientSession(origin, {
    async read() {
      return saved;
    },
    async write(value) {
      saved = value;
    },
    async clear() {
      saved = null;
    },
  });
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    const path = url.replace(origin + "/api/v1", "");
    if (path === "/auth/mobile/login") return respond(signedIn);
    if (path === "/auth/me") return respond({ success: true, user });
    if (path === "/auth/mobile/logout")
      return new Response(null, { status: 204 });
    return handle(path, init);
  });
  await session.signIn("login", {}, true);
  return { session, saved: () => saved };
}
test("clinic dates and 12-hour time labels stay independent of phone time zone", () => {
  assert.match(clinicDate(visit.date), /1 Jan,? 2027/);
  assert.equal(clinicTime("00:00"), "12:00 am");
  assert.equal(clinicTime("23:59"), "11:59 pm");
  assert.equal(slot(visit), "12:05 pm – 12:35 pm");
  assert.equal(doctor(visit), "Dr. Test");
  assert.equal(
    doctor({ ...visit, doctorName: null }),
    "Clinician to be confirmed",
  );
});

test("reads next, history and detail with no patient selector or persistent visit data", async (t) => {
  const paths: string[] = [];
  const { session, saved } = await setup(t, async (path, init) => {
    paths.push(path);
    assert.equal(init.method, "GET");
    assert.equal(
      new Headers(init.headers).get("Authorization"),
      "Bearer access",
    );
    assert.equal(init.credentials, "omit");
    assert.equal(init.body, undefined);
    if (path.includes("?"))
      return respond({ ...envelope, visits: [visit], nextCursor: null });
    return respond({
      ...envelope,
      visit: { ...visit, queueNumber: 7, notes: "sensitive" },
    });
  });
  assert.deepEqual(await session.nextVisit(), visit);
  assert.deepEqual((await session.visits("history", visit.id)).visits, [visit]);
  assert.deepEqual(await session.visitDetail(visit.id), {
    ...visit,
    queueNumber: 7,
  });
  assert.deepEqual(paths, [
    "/patient/next-visit",
    "/patient/appointments?view=history&cursor=" + visit.id,
    "/patient/appointments/" + visit.id,
  ]);
  assert.deepEqual(JSON.parse(saved()!), {
    origin: "https://dev.example.test",
    refreshToken: "refresh",
  });
});

test("distinguishes empty, offline and malformed responses with one bounded transport retry", async (t) => {
  let calls = 0;
  const { session } = await setup(t, async () => {
    if (++calls === 1) return respond({ ...envelope, visit: null });
    if (calls === 2 || calls === 3) throw new Error("offline");
    return respond({ ...one, timeZone: "UTC" });
  });
  assert.equal(await session.nextVisit(), null);
  await assert.rejects(session.nextVisit(), { status: 0 });
  await assert.rejects(session.nextVisit(), { status: 502 });
  assert.equal(calls, 4);
});

test("rejects unexpected visit ids, invalid cursors and oversized pages", async (t) => {
  let calls = 0;
  const { session } = await setup(t, async () =>
    ++calls === 1
      ? respond(one)
      : respond({
          ...envelope,
          visits: Array(11).fill(visit),
          nextCursor: null,
        }),
  );
  await assert.rejects(session.visits("history", "bad&patient=x"), {
    status: 400,
  });
  await assert.rejects(session.visitDetail("../dashboard"), { status: 400 });
  await assert.rejects(session.visitDetail("b".repeat(24)), { status: 502 });
  await assert.rejects(session.visits("upcoming"), { status: 502 });
  assert.equal(calls, 2);
});

test("bounds an expired visit read to one refresh and one retry", async (t) => {
  let reads = 0,
    refresh = 0;
  const { session } = await setup(t, async (path) => {
    if (path.endsWith("/refresh")) {
      refresh++;
      return respond({ ...signedIn, token: "new", refreshToken: "rotated" });
    }
    reads++;
    return respond({}, 401);
  });
  await assert.rejects(session.nextVisit(), { status: 401 });
  assert.equal(reads, 2);
  assert.equal(refresh, 1);
});

test("ignores late clinical responses after leaving a screen or signing out", async (t) => {
  let resolve: (r: Response) => void = () => {};
  const { session, saved } = await setup(
    t,
    async () =>
      new Promise<Response>((done) => {
        resolve = done;
      }),
  );
  const abort = new AbortController();
  const first = session.nextVisit(abort.signal);
  abort.abort();
  resolve(respond(one));
  await assert.rejects(first, { status: 499 });
  const pending = session.visitDetail(visit.id);
  await session.logout();
  resolve(respond(one));
  await assert.rejects(pending, { status: 499 });
  assert.equal(saved(), null);
});

test("lost booking response waits for explicit retry with the same key and no stored reason", async (t) => {
  const key = "12345678-1234-4123-8123-123456789abc";
  const details = {
    doctorId: visit.id,
    date: visit.date,
    expectedFee: 300,
    expectedSlot: visit.timeSlot,
    reason: "private visit",
  };
  const requests: RequestInit[] = [];
  const { session, saved } = await setup(t, async (path, init) => {
    assert.equal(path, "/appointments/book");
    requests.push(init);
    if (requests.length === 1) throw Error("offline");
    return respond(
      {
        success: true,
        appointment: {
          id: visit.id,
          date: visit.date,
          timeSlot: visit.timeSlot,
          arrivalTime: "11:55",
          amount: 300,
        },
      },
      201,
    );
  });
  await assert.rejects(session.book(details, key), { status: 0 });
  assert.equal(requests.length, 1);
  assert.equal((await session.book(details, key)).timeSlot, visit.timeSlot);
  for (const req of requests) {
    assert.equal(new Headers(req.headers).get("Idempotency-Key"), key);
    assert.deepEqual(JSON.parse(String(req.body)), details);
  }
  assert.doesNotMatch(saved()!, /private visit/);
});

test("stale profile edits are never retried automatically", async (t) => {
  let calls = 0;
  const { session } = await setup(t, async (path, init) => {
    calls++;
    assert.equal(path, "/patient/mobile-profile");
    assert.equal(init.method, "PUT");
    return respond({}, 409);
  });
  await assert.rejects(
    session.saveProfile({
      dob: "2001-04-05",
      version: "2026-01-01T10:00:00.000Z",
    }),
    { status: 409 },
  );
  assert.equal(calls, 1);
});

test("record reads reject unexpected links, mismatched identities and invalid paths without storing data", async (t) => {
  let reads = 0;
  const { session, saved } = await setup(t, async (path, init) => {
    reads++;
    assert.equal(
      (init.headers as Record<string, string>).Authorization,
      "Bearer access",
    );
    assert.equal(init.redirect, "error");
    if (path.endsWith("/preview"))
      return respond({
        success: true,
        externalUrl: "https://example.test/private",
      });
    if (path.endsWith(visit.id))
      return respond({
        success: true,
        id: "b".repeat(24),
        date: visit.date,
        kind: "consultations",
        diagnosis: "private",
        followUp: null,
      });
    return respond({
      success: true,
      kind: "reports",
      items: [{ id: visit.id, date: visit.date, title: "private" }],
      nextCursor: null,
    });
  });
  await assert.rejects(session.reportPreview("https://example.test"));
  await assert.rejects(session.records("reports", "../bad"));
  assert.equal(reads, 0);
  assert.equal((await session.records("reports")).items.length, 1);
  await assert.rejects(session.record("consultations", visit.id));
  await assert.rejects(session.reportPreview(visit.id));
  assert.doesNotMatch(saved() ?? "", /private/);
});

test("closing a report discards a late image response", async (t) => {
  const controller = new AbortController();
  const { session } = await setup(t, async () => {
    controller.abort();
    return respond({ success: true, id: visit.id, jpeg: "/9j/AAAA" });
  });
  await assert.rejects(session.reportPreview(visit.id, controller.signal), {
    status: 499,
  });
});

test("hospital notices are opt-in, fetch detail separately and never persist text", async (t) => {
  const paths: string[] = [];
  const { session, saved } = await setup(t, async (path, init) => {
    paths.push(path);
    assert.equal(
      (init.headers as Record<string, string>).Authorization,
      "Bearer access",
    );
    if (path === "/patient/notices")
      return respond({
        success: true,
        notices: [{ id: visit.id, date: visit.date }],
      });
    return respond({
      success: true,
      id: visit.id,
      title: "Demo",
      message: "Private announcement",
    });
  });
  assert.deepEqual(paths, []);
  await assert.rejects(session.notice("../invalid"));
  assert.deepEqual(paths, []);
  const rows = await session.notices();
  assert.equal(rows.length, 1);
  assert.deepEqual(paths, ["/patient/notices"]);
  assert.equal((await session.notice(rows[0]!.id)).title, "Demo");
  assert.equal(paths[1], "/patient/notices/" + visit.id);
  assert.doesNotMatch(saved() ?? "", /Private announcement/);
});
test("notice metadata rejects leaked content and detail rejects a changed identity", async (t) => {
  const { session } = await setup(t, async (path) =>
    path.endsWith("/notices")
      ? respond({
          success: true,
          notices: [{ id: visit.id, date: visit.date, message: "private" }],
        })
      : respond({
          success: true,
          id: "b".repeat(24),
          title: "Different notice",
          message: "private",
        }),
  );
  await assert.rejects(session.notices(), { status: 502 });
  await assert.rejects(session.notice(visit.id), { status: 502 });
});

test("visit actions reject cross-visit responses, invalid changes and malformed push tokens", async (t) => {
  const key = "0970cb39-c068-48ac-adc5-b97208c62eda";
  let calls = 0;
  const { session, saved } = await setup(t, async (path, init) => {
    calls++;
    assert.equal(path, "/appointments/" + visit.id + "/thread");
    assert.equal(init.method, "POST");
    assert.deepEqual(JSON.parse(String(init.body)), { key, text: "synthetic" });
    return respond({ success: true, id: "b".repeat(24), key, messages: [] });
  });
  await assert.rejects(session.thread(visit.id, { text: "synthetic", key }));
  await assert.rejects(session.thread("../patient"));
  await assert.rejects(session.notifications("invalid"));
  await assert.rejects(
    session.change(visit.id, { action: "MOVE", date: "2028-02-30" }),
  );
  assert.equal(calls, 1);
  assert.ok(!saved()?.includes("synthetic"));
});
test("page requests bind the response to the requested page", async (t) => {
  const { session } = await setup(t, async (path) => {
    assert.equal(
      path,
      "/patient/library/reports/" + visit.id + "/preview?page=2",
    );
    return respond({
      success: true,
      id: visit.id,
      page: 1,
      pageCount: 2,
      jpeg: "/9j/AAAA",
    });
  });
  await assert.rejects(session.reportPage(visit.id, 2));
  await assert.rejects(session.reportPage(visit.id, 0));
});

test("invoice checkout checks the amount and callback before submitting verification", async (t) => {
  const callback = {
    razorpay_order_id: "order_Test",
    razorpay_payment_id: "pay_Test",
    razorpay_signature: "a".repeat(64),
  };
  let checked = false;
  let verified = 0;
  const { session, saved } = await setup(t, async (path, init) => {
    if (path === "/payment/mobile-invoice")
      return respond({ success: true, available: true });
    if (path.endsWith("/order")) {
      const body = JSON.parse(String(init.body));
      if (body.checkOnly) {
        assert.deepEqual(body, { invoiceId: visit.id, checkOnly: true });
        checked = true;
        return respond({ success: true, paymentPending: true });
      }
      assert.deepEqual(body, { invoiceId: visit.id });
      return respond({
        success: true,
        keyId: "rzp_test_Test",
        order: {
          id: callback.razorpay_order_id,
          amount: 4200,
          currency: "INR",
          status: "created",
        },
      });
    }
    assert.equal(path, "/payment/mobile-invoice/verify");
    verified++;
    assert.deepEqual(JSON.parse(String(init.body)), {
      invoiceId: visit.id,
      ...callback,
    });
    return respond({ success: true });
  });
  await assert.rejects(
    session.payInvoice(visit.id, 1, () =>
      assert.fail("Stale amount opened checkout"),
    ),
  );
  await assert.rejects(
    session.payInvoice(visit.id, 4200, async () => ({
      ...callback,
      razorpay_order_id: "order_Other",
    })),
  );
  assert.equal(await session.payInvoice(visit.id, 4200), false);
  assert.equal(checked, true);
  assert.equal(verified, 0);
  await session.payInvoice(visit.id, 4200, async (order) => {
    assert.equal(order.amount, 4200);
    return callback;
  });
  assert.equal(verified, 1);
  assert.ok(!saved()?.includes(callback.razorpay_payment_id));
});

test("requires a matching checkout mode and preserves an interrupted advance for reconciliation", async (t) => {
  let live = false;
  const { session } = await setup(t, async (path, init) => {
    assert.equal(new Headers(init.headers).get("X-HealOS-Checkout"), "2");
    if (path === "/payment/mobile-invoice")
      return respond({ success: true, available: true, mode: "live" });
    assert.equal(path, "/payment/mobile-advance/order");
    const body = JSON.parse(String(init.body));
    assert.equal(body.appointmentId, visit.id);
    if (body.checkOnly) return respond({ success: true, paymentApplied: true });
    return respond({
      success: true,
      keyId: live ? "rzp_live_Test" : "rzp_test_Test",
      order: {
        id: "order_Test",
        amount: 1200,
        currency: "INR",
        status: "created",
      },
    });
  });
  let opened = 0;
  const pay = () =>
    session.payAdvance(visit.id, 1200, async () => {
      opened++;
      assert.equal(session.isNativeCheckoutOpen(), true);
      throw Error("Interrupted");
    });
  await assert.rejects(pay());
  assert.equal(opened, 0);
  live = true;
  await assert.rejects(pay(), /Interrupted/);
  assert.equal(opened, 1);
  assert.equal(session.isNativeCheckoutOpen(), false);
  assert.equal(await session.payAdvance(visit.id, 1200), true);
});
test("keeps report searches out of URLs and storage and checks the original file identity", async (t) => {
  const { session, saved } = await setup(t, async (path, init) => {
    if (path.endsWith("/file"))
      return respond({
        success: true,
        id: "b".repeat(24),
        mime: "image/png",
        data: "iVBORw0KGgo=",
      });
    assert.equal(path, "/patient/library/reports/search");
    assert.equal(init.method, "POST");
    assert.deepEqual(JSON.parse(String(init.body)), { title: "Sample" });
    return respond({
      success: true,
      kind: "reports",
      items: [],
      nextCursor: null,
    });
  });
  await session.records("reports", undefined, undefined, "Sample");
  await assert.rejects(session.original(visit.id));
  assert.ok(!saved()?.includes("Sample"));
});

test("the private APK refuses live checkout even if the server offers it", async (t) => {
  const prior = process.env.EXPO_PUBLIC_PRIVATE_TEST;
  process.env.EXPO_PUBLIC_PRIVATE_TEST = "1";
  try {
    let attempts = 0;
    const { session } = await setup(t, async (path, init) => {
      attempts++;
      assert.equal(path, "/payment/mobile-invoice");
      assert.equal(
        new Headers(init.headers).get("X-HealOS-Checkout"),
        "sandbox",
      );
      return respond({ success: true, available: true, mode: "live" });
    });
    assert.equal(await session.checkoutMode(), null);
    await assert.rejects(
      session.payAdvance(visit.id, 1200, () => assert.fail("Opened checkout")),
    );
    await assert.rejects(
      session.payInvoice(visit.id, 1200, () => assert.fail("Opened checkout")),
    );
    assert.equal(attempts, 3);
  } finally {
    if (prior === undefined) delete process.env.EXPO_PUBLIC_PRIVATE_TEST;
    else process.env.EXPO_PUBLIC_PRIVATE_TEST = prior;
  }
});

test("recovers one interrupted read and cancels backoff on logout", async (t) => {
  let calls = 0;
  const { session } = await setup(t, async () => {
    calls++;
    if (calls === 2) return respond(one);
    return respond({}, 504);
  });
  assert.equal((await session.nextVisit())?.id, visit.id);
  const pending = session.nextVisit();
  await new Promise((resolve) => setTimeout(resolve, 30));
  await session.logout();
  await assert.rejects(pending, { status: 499 });
  assert.equal(calls, 3);
});
