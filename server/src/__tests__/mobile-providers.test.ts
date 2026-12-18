import { DeliveryRetry } from "../models/mobile-session.model";
import { retryDeliveries } from "../services/mobile-push.service";
import { Notification } from "../models/notification.model";
import { dispatchDue } from "../services/mobile-push.service";
import request from "supertest";
import app from "../app";
import { envConfig } from "../config/env";
import { User, UserRole, PatientProfile } from "../models";
import { MobileSession, PushReceipt } from "../models/mobile-session.model";
import { startSession } from "../services/mobile-session.service";
import {
  sendPatientAlert,
  checkPushReceipts,
} from "../services/mobile-push.service";

const mockVerify = jest.fn();
jest.mock("google-auth-library", () => ({
  OAuth2Client: jest.fn().mockImplementation(() => ({
    verifyIdToken: (input: unknown) => mockVerify(input),
  })),
}));
const api = request(app);
const base = "/api/v1/auth/mobile/google";
const google = () => api.post(base).send({ idToken: "synthetic" });
const email = "test-account@gmail.com";
const payload = { email, sub: "synthetic-subject", email_verified: true };
const audience = "synthetic.apps.googleusercontent.com";
const original = {
  MOBILE_ACCESS: envConfig.MOBILE_ACCESS,
  MOBILE_GOOGLE_WEB_CLIENT_ID: envConfig.MOBILE_GOOGLE_WEB_CLIENT_ID,
  MOBILE_PUSH: envConfig.MOBILE_PUSH,
  EXPO_ACCESS_TOKEN: envConfig.EXPO_ACCESS_TOKEN,
};
beforeEach(() => {
  envConfig.MOBILE_GOOGLE_WEB_CLIENT_ID = audience;
  mockVerify.mockReset().mockResolvedValue({ getPayload: () => payload });
});
afterEach(() => {
  Object.assign(envConfig, original);
  jest.restoreAllMocks();
});

it("checks the Google token audience, requires verification and rejects client profile data", async () => {
  await api
    .post(base)
    .send({ idToken: "synthetic", role: "PATIENT" })
    .expect(400);
  expect(mockVerify).not.toHaveBeenCalled();
  mockVerify.mockRejectedValueOnce(new Error("invalid"));
  await google().expect(401);
  expect(mockVerify).toHaveBeenCalledWith({ idToken: "synthetic", audience });
  mockVerify.mockResolvedValueOnce({
    getPayload: () => ({ ...payload, email_verified: false }),
  });
  await google().expect(401);
  mockVerify.mockResolvedValueOnce({
    getPayload: () => ({ ...payload, email: "external@example.test" }),
  });
  await google().expect(409);
  envConfig.MOBILE_ACCESS = "pilot";
  await google().expect(409);
  envConfig.MOBILE_GOOGLE_WEB_CLIENT_ID = undefined;
  await google().expect(503);
  expect(await User.countDocuments()).toBe(0);
});
it("uses normal onboarding and refuses staff or paused Google sign-ins", async () => {
  const result = await google()
    .expect(200)
    .expect("Cache-Control", /no-store/);
  expect(result.body.user).toMatchObject({
    role: "USER",
    profileComplete: false,
  });
  expect(JSON.stringify(result.body)).not.toContain(email);
  const again = await google().expect(200);
  expect(again.body.user.id).toBe(result.body.user.id);
  envConfig.MOBILE_ACCESS = "pilot";
  await google().expect(403);
  envConfig.MOBILE_ACCESS = "all";
  await User.updateOne({ email }, { $set: { role: UserRole.DOCTOR } });
  await google().expect(403);
  expect(await MobileSession.countDocuments()).toBe(2);
});
it("requires authenticated linking and never replaces a linked Google identity", async () => {
  const user = await User.create({
    name: "Test",
    email,
    isEmailVerified: true,
    role: UserRole.PATIENT,
  });
  const session = (await startSession(user))!;
  const link = () =>
    api
      .post(base + "/link")
      .auth(session.token, { type: "bearer" })
      .send({ idToken: "synthetic" });
  await google().expect(409);
  await api
    .post(base + "/link")
    .send({ idToken: "synthetic" })
    .expect(401);
  mockVerify.mockResolvedValueOnce({
    getPayload: () => ({ ...payload, email: "other@gmail.com" }),
  });
  await link().expect(409);
  await link().expect(200);
  expect((await google().expect(200)).body.user.id).toBe(user.id);
  mockVerify.mockResolvedValueOnce({
    getPayload: () => ({ ...payload, sub: "other" }),
  });
  await link().expect(409);
  expect((await User.findById(user.id))?.googleId).toBe(payload.sub);
});

it("checks Expo receipts without sending patient data or disabling a newer registration", async () => {
  envConfig.MOBILE_PUSH = "on";
  envConfig.EXPO_ACCESS_TOKEN = "synthetic-access";
  const user = await User.create({
    name: "Test",
    email,
    isEmailVerified: true,
    role: UserRole.PATIENT,
  });
  await PatientProfile.create({ user: user.id, isComplete: true });
  const session = (await startSession(user))!;
  const token = "ExpoPushToken[one]";
  const register = () =>
    api
      .put("/api/v1/appointments/notifications")
      .auth(session.token, { type: "bearer" })
      .send({ token })
      .expect(200);
  const mock = jest.spyOn(global, "fetch");
  const invalid = {
    status: "error",
    details: { error: "DeviceNotRegistered" },
  };
  for (const id of ["old", "current"]) {
    await register();
    mock.mockResolvedValueOnce(Response.json({ data: [{ status: "ok", id }] }));
    await sendPatientAlert(user.id);
    const init = mock.mock.calls.at(-1)![1]!;
    expect(init.headers).toMatchObject({
      Authorization: "Bearer synthetic-access",
    });
    expect(JSON.parse(String(init.body))).toEqual([
      {
        to: token,
        title: "HealOS",
        body: "You have a new account update.",
        sound: "default",
        data: { kind: "update" },
        ttl: 900,
        channelId: "updates",
      },
    ]);
    if (id === "old") await register();
    await PushReceipt.updateOne({ _id: id }, { $set: { due: new Date(0) } });
    mock.mockResolvedValueOnce(Response.json({ data: { [id]: invalid } }));
    await checkPushReceipts();
    expect(await PushReceipt.countDocuments()).toBe(0);
    expect(Boolean(await MobileSession.exists({ pushToken: token }))).toBe(
      id === "old",
    );
  }
  await register();
  mock.mockResolvedValueOnce(Response.json({ data: [invalid] }));
  await sendPatientAlert(user.id);
  expect(await MobileSession.exists({ pushToken: token })).toBeNull();
});

it("holds scheduled announcements, keeps broadcast text private and requires opt-in for offers", async () => {
  envConfig.MOBILE_PUSH = "on";
  const user = await User.create({
    name: "Test",
    email,
    isEmailVerified: true,
    role: UserRole.PATIENT,
  });
  await PatientProfile.create({ user: user.id, isComplete: true });
  const session = (await startSession(user))!;
  const path = "/api/v1/appointments/";
  await api
    .put(path + "notifications")
    .auth(session.token, { type: "bearer" })
    .send({ token: "ExpoPushToken[alert]" })
    .expect(200);
  const mock = jest
    .spyOn(global, "fetch")
    .mockImplementation(async () =>
      Response.json({ data: [{ status: "ok" }] }),
    );
  const notice = {
    title: "Private title",
    message: "Private body",
    targetGroup: "PATIENTS",
    pending: true,
    sender: user.id,
    publishAt: new Date(Date.now() + 60000),
  };
  await Notification.create(notice);
  await dispatchDue();
  expect(mock).not.toHaveBeenCalled();
  const later = new Date(Date.now() + 120000);
  await dispatchDue(later);
  await dispatchDue(later);
  expect(mock).toHaveBeenCalledTimes(1);
  expect(JSON.stringify(mock.mock.calls)).not.toContain("Private");
  await Notification.create({ ...notice, offer: true });
  await dispatchDue(later);
  expect(mock).toHaveBeenCalledTimes(1);
  const inbox = await api
    .put(path + "inbox")
    .auth(session.token, { type: "bearer" })
    .send({ offers: true })
    .expect(200);
  expect(inbox.body.items[0].title).toBe(notice.title);
  await Notification.create({ ...notice, offer: true });
  await dispatchDue(later);
  expect(mock).toHaveBeenCalledTimes(2);
});

it("retries rejected deliveries once per claim and drops rotated registrations", async () => {
  envConfig.MOBILE_PUSH = "on";
  const user = await User.create({
    name: "Test",
    email,
    isEmailVerified: true,
    role: UserRole.PATIENT,
  });
  await PatientProfile.create({ user: user.id, isComplete: true });
  const session = (await startSession(user))!;
  const register = () =>
    api
      .put("/api/v1/appointments/notifications")
      .auth(session.token, { type: "bearer" })
      .send({ token: "ExpoPushToken[retry]" })
      .expect(200);
  await register();
  const mock = jest
    .spyOn(global, "fetch")
    .mockImplementation(async () => new Response(null, { status: 503 }));
  await sendPatientAlert(user.id, "message");
  expect(await DeliveryRetry.countDocuments()).toBe(1);
  const due = () =>
    DeliveryRetry.updateMany({}, { $set: { due: new Date(0) } });
  await due();
  await Promise.all([retryDeliveries(), retryDeliveries()]);
  expect(mock).toHaveBeenCalledTimes(2);
  expect((await DeliveryRetry.findOne())?.attempt).toBe(2);
  await register();
  await due();
  await retryDeliveries();
  expect(mock).toHaveBeenCalledTimes(2);
  expect(await DeliveryRetry.countDocuments()).toBe(0);
});

it("isolates private files and rejects diagnostic payloads containing additional fields", async () => {
  await api.get("/uploads/reports/example.pdf").expect(404);
  await api.get("/uploads/example").expect(404);
  await api.get("/debug-sentry").expect(404);
  const policy = await api.get("/mobile-release/android").expect(200);
  expect(policy.body).toEqual({ minimum: 1, latest: 1 });
  await api
    .post("/mobile-release/failure")
    .send({ kind: "render", build: 5, details: "sensitive" })
    .expect(400);
});
