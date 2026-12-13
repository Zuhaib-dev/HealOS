import request from "supertest";
import jwt from "jsonwebtoken";
import app from "../app";
import { User, UserRole, PatientProfile, OTP } from "../models";
import { MobileSession } from "../models/mobile-session.model";
import { sendOtpEmail } from "../utils/mailer";
import { mobileSession, mobileMe } from "@healos/shared";
import { envConfig } from "../config/env";
import { issueOtp } from "../services/auth.service";

jest.mock("../utils/mailer", () => ({
  sendOtpEmail: jest.fn().mockResolvedValue(true),
}));

const api = request(app);
const auth = "/api/v1/auth";
const native = auth + "/mobile";
const profile = "/api/v1/onboarding/patient-profile";
const email = "person@example.test";
const account = { email, password: "Testing!1234", name: "Test Person" };
const code = () => jest.mocked(sendOtpEmail).mock.calls.at(-1)![1];
const login = () => api.post(native + "/login").send(account);
const me = (token: string) =>
  api.get(auth + "/me").auth(token, { type: "bearer" });
const refresh = (refreshToken: string) =>
  api.post(native + "/refresh").send({ refreshToken });
const save = (token: string, body: object) =>
  api.put(profile).auth(token, { type: "bearer" }).send(body);

async function register() {
  await api
    .post(native + "/register")
    .send(account)
    .expect(201);
  const verified = await api
    .post(native + "/verify-otp")
    .send({ email, otp: code() })
    .expect(200);
  return mobileSession.parse(verified.body);
}

it("issues a minimal mobile session, promotes a verified user and replaces stale credentials", async () => {
  const session = await register();
  const before = await me(session.token)
    .expect(200)
    .expect("Cache-Control", /no-store/);
  expect(mobileMe.parse(before.body).user).toMatchObject({
    role: "USER",
    profileComplete: false,
  });
  expect(before.body.user).not.toHaveProperty("email");
  expect(before.body.user).not.toHaveProperty("name");
  await User.updateOne({ email }, { phone: "+12345678900" });
  await save(session.token, { dob: "2035-02-31", role: "ADMIN" }).expect(400);
  await save(session.token, {
    dob: "2000-02-29",
    user: session.user.id,
  }).expect(400);
  expect(await PatientProfile.countDocuments()).toBe(0);
  const result = await save(session.token, {
    dob: "2000-02-29",
    gender: "OTHER",
    emergencyPhone: "+12345678911",
    emergencyContactName: "Test Contact",
  }).expect(200);
  const next = mobileSession.parse(result.body);
  expect(next.user).toMatchObject({
    id: session.user.id,
    role: "PATIENT",
    profileComplete: true,
  });
  expect(result.body.profile).toBeUndefined();
  expect((await User.findOne({ email }))?.phone).toBe("+12345678900");
  expect(
    (await PatientProfile.findOne({ user: session.user.id }))?.gender,
  ).toBe("OTHER");
  await me(session.token).expect(401);
  await refresh(session.refreshToken).expect(401);
  await me(next.token).expect(200);
  await save(next.token, { dob: "2001-01-01" }).expect(409);
  expect((await PatientProfile.findOne({ user: session.user.id }))?.dob).toBe(
    "2000-02-29",
  );
  expect(await PatientProfile.countDocuments({ user: session.user.id })).toBe(
    1,
  );
  await me(next.token).expect(200);
  await api
    .get("/api/v1/patient/dashboard")
    .auth(next.token, { type: "bearer" })
    .expect(403);
});

it("a concurrent onboarding attempt cannot replace the first saved profile", async () => {
  const session = await register();
  const dates = ["1991-01-01", "2000-05-01"];
  const replies = await Promise.all(
    dates.map((dob) => save(session.token, { dob })),
  );
  const winner = replies.findIndex((r) => r.status === 200);
  expect(winner).toBeGreaterThanOrEqual(0);
  expect([401, 409]).toContain(replies[1 - winner]!.status);
  const rows = await PatientProfile.find({ user: session.user.id }).lean();
  expect(rows).toHaveLength(1);
  expect(rows[0]?.dob).toBe(dates[winner]);
});

it("rotates once, detects reuse, and isolates sign-ins on different devices", async () => {
  const first = await register();
  const second = mobileSession.parse((await login().expect(200)).body);
  const stored = await MobileSession.findOne().select("+refreshHash");
  expect(stored?.refreshHash).toHaveLength(64);
  expect(stored?.refreshHash).not.toBe(first.refreshToken);
  await me(first.refreshToken).expect(401);
  await refresh(first.token).expect(401);
  await refresh(first.refreshToken + "x").expect(401);
  const rotated = mobileSession.parse(
    (await refresh(first.refreshToken).expect(200)).body,
  );
  expect(rotated.refreshToken).not.toBe(first.refreshToken);
  await refresh(first.refreshToken).expect(401);
  await me(rotated.token).expect(401);
  await refresh(rotated.refreshToken).expect(401);
  await me(second.token).expect(200);
  for (let i = 0; i < 2; i++)
    await api
      .post(native + "/logout")
      .send({ refreshToken: second.refreshToken })
      .expect(204);
  await me(second.token).expect(401);
  await refresh(second.refreshToken).expect(401);
});

it("revokes a replayed family even when refresh requests race", async () => {
  const { refreshToken } = await register();
  const results = await Promise.all([
    refresh(refreshToken),
    refresh(refreshToken),
  ]);
  expect(results.map((r) => r.status).sort()).toEqual([200, 401]);
  await me(results.find((r) => r.status === 200)!.body.token).expect(401);
});

it("enforces access expiry, database expiry and patient-only eligibility", async () => {
  const session = await register();
  const claims = jwt.verify(
    session.token,
    envConfig.JWT_SECRET,
  ) as jwt.JwtPayload;
  expect(claims.exp! - claims.iat!).toBe(600);
  const expired = jwt.sign({ ...claims, exp: 1 }, envConfig.JWT_SECRET);
  await me(expired).expect(401);
  await MobileSession.updateMany({}, { expiresAt: new Date(0) });
  await me(session.token).expect(401);
  await refresh(session.refreshToken).expect(401);
  const again = (await login().expect(200)).body;
  await User.updateOne({ email }, { role: UserRole.DOCTOR });
  await login().expect(403);
  await me(again.token).expect(401);
  await refresh(again.refreshToken).expect(401);
  await api
    .post(auth + "/login")
    .send(account)
    .expect(200);
});

it("keeps legacy web login and profile responses, revoking both clients after password reset", async () => {
  await register();
  const web = (
    await api
      .post(auth + "/login")
      .send(account)
      .expect(200)
  ).body;
  expect(web.user.email).toBe(email);
  expect(web.refreshToken).toBeUndefined();
  const saved = (await save(web.token, { dob: "2000-01-01" }).expect(200)).body;
  expect(saved.profile.isComplete).toBe(true);
  await me(saved.token).expect(200);
  const phone = (await login().expect(200)).body;
  await api
    .post(auth + "/forgot-password")
    .send({ email })
    .expect(200);
  const reset = { email, otp: code(), password: "Another!5678" };
  await api
    .post(native + "/reset-password")
    .send(reset)
    .expect(200);
  await api
    .post(native + "/reset-password")
    .send(reset)
    .expect(400);
  await me(phone.token).expect(401);
  await me(saved.token).expect(401);
  await refresh(phone.refreshToken).expect(401);
});

it("rejects expired codes before TTL cleanup and allows one successful verification", async () => {
  await api
    .post(native + "/register")
    .send(account)
    .expect(201);
  const old = code();
  await OTP.updateMany(
    { email },
    { createdAt: new Date(Date.now() - 601_000) },
  );
  await api
    .post(native + "/verify-otp")
    .send({ email, otp: old })
    .expect(400);
  const pending = await login().expect(403);
  expect(pending.body.requiresVerification).toBe(true);
  const otp = code();
  const verify = () => api.post(native + "/verify-otp").send({ email, otp });
  const results = await Promise.all([verify(), verify()]);
  expect(results.map((r) => r.status).sort()).toEqual([200, 400]);
  expect(await MobileSession.countDocuments()).toBe(1);
});

it("protects credentials during verification and refuses stale verification codes", async () => {
  await api
    .post(native + "/register")
    .send(account)
    .expect(201);
  const otp = code();
  await api
    .post(auth + "/register")
    .send({ ...account, password: "Another!1234" })
    .expect(409);
  await api
    .post(native + "/verify-otp")
    .send({ email, otp })
    .expect(200);
  await login().expect(200);
  await issueOtp(email, "email_verification");
  await api
    .post(native + "/verify-otp")
    .send({ email, otp: code() })
    .expect(400);
  const known = await api
    .post(auth + "/resend-otp")
    .send({ email })
    .expect(200);
  const missing = await api
    .post(auth + "/resend-otp")
    .send({ email: "other@example.test" })
    .expect(200);
  expect(known.body).toEqual(missing.body);
});

it("shares code attempt limits across web and native clients", async () => {
  const payload = { email, otp: "000000" };
  for (let i = 0; i < 5; i++)
    await api
      .post(auth + "/verify-otp")
      .send(payload)
      .expect(400);
  await api
    .post(native + "/verify-otp")
    .send(payload)
    .expect(429);
});

it("does not return malformed auth payloads in errors", async () => {
  const res = await api
    .post(native + "/login")
    .set("Content-Type", "application/json")
    .send('{"password":"private-marker",')
    .expect(400);
  expect(res.text).not.toContain("private-marker");
  expect(res.headers["cache-control"]).toContain("no-store");
});
