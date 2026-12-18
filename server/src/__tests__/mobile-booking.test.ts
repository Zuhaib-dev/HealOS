import { Alert } from "../services/alert-inbox";
import { envConfig } from "../config/env";
import { randomUUID } from "node:crypto";
import request from "supertest";
import app from "../app";
import {
  Appointment,
  User,
  DoctorAvailability,
  ProfessionalProfile,
  PatientProfile,
  Invoice,
} from "../models";
import { startSession } from "../services/mobile-session.service";
import { reconcileBookings } from "../services/mobile-booking.service";

const orders = {
  create: jest.fn(),
  fetch: jest.fn(),
  fetchPayments: jest.fn(),
};
const payments = { fetch: jest.fn() };
jest.mock("razorpay", () =>
  jest.fn().mockImplementation(() => ({ orders, payments })),
);

const base = "/api/v1/appointments";
const profile = "/api/v1/patient/mobile-profile";
async function fixture() {
  const patient = await User.create({
    name: "Test Patient",
    role: "PATIENT",
    isEmailVerified: true,
    email: "test@example.test",
  });
  await PatientProfile.create({
    user: patient.id,
    dob: "2000-01-01",
    isComplete: true,
    medicalHistory: "private",
  });
  const doctor = await User.create({
    name: "Test Doctor",
    role: "DOCTOR",
    email: "private@example.test",
  });
  await ProfessionalProfile.create({
    user: doctor.id,
    requestedRole: "DOCTOR",
    status: "APPROVED",
    specialization: "General",
    degree: "MD",
    experienceYears: 4,
    licenseNumber: "demo",
  });
  await DoctorAvailability.create({
    doctor: doctor.id,
    weekdays: [0, 1, 2, 3, 4, 5, 6],
    active: true,
    maxPatientsPerDay: 1,
    startTime: "10:00",
    endTime: "11:00",
    consultationFee: 325,
  });
  const token = (await startSession(patient))!.token;
  const body = {
    doctorId: doctor.id,
    date: "2099-02-19",
    expectedFee: 325,
    expectedSlot: "10:00",
    reason: "private reason",
  };
  const get = (path: string) =>
    request(app).get(path).auth(token, { type: "bearer" });
  const save = (key: string, payload: object = body) =>
    request(app)
      .post(base + "/book")
      .auth(token, { type: "bearer" })
      .set("Idempotency-Key", key)
      .send(payload);
  return { patient, body, token, get, save };
}
it("shows a minimal directory, quotes the first slot, and replays exactly one booking and bill", async () => {
  const { get, save, body } = await fixture();
  const doctors = await get(base + "/doctors-list").expect(200);
  expect(doctors.body.doctors[0].name).toBe("Test Doctor");
  expect(doctors.text).not.toContain("private");
  const quote = await get(base + "/availability")
    .query({ doctorId: body.doctorId, date: body.date })
    .expect(200);
  const key = quote.body.key;
  expect(quote.body.nextSlot).toBe(body.expectedSlot);
  const results = await Promise.all([save(key), save(key)]);
  expect(results.map((r) => r.status)).toEqual([201, 201]);
  expect(results[0]!.body).toEqual(results[1]!.body);
  expect(results[0]!.text).not.toContain("private");
  await save(key, { ...body, reason: "Different reason" }).expect(409);
  await save(randomUUID()).expect(409);
  expect(await Appointment.countDocuments()).toBe(1);
  expect(await Invoice.countDocuments()).toBe(1);
  expect((await Invoice.findOne())?.totalAmount).toBe(325);
});
it("does not reallocate the last slot under contention", async () => {
  const { save } = await fixture();
  const results = await Promise.all([save(randomUUID()), save(randomUUID())]);
  expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
  expect(await Invoice.countDocuments()).toBe(1);
});
it("recovers a lost invoice write even without a client retry", async () => {
  const { save } = await fixture();
  const key = randomUUID();
  jest
    .spyOn(Invoice, "updateOne")
    .mockRejectedValueOnce(new Error("simulated outage"));
  try {
    await save(key).expect(500);
  } finally {
    jest.restoreAllMocks();
  }
  expect(await Appointment.countDocuments({ invoicePending: true })).toBe(1);
  await reconcileBookings();
  await save(key).expect(201);
  expect(await Appointment.countDocuments({ invoicePending: true })).toBe(0);
  expect(await Invoice.countDocuments()).toBe(1);
});
it("refuses stale prices, bad fields, online payments and incomplete accounts", async () => {
  const { patient, save, body } = await fixture();
  await save(randomUUID(), { ...body, expectedFee: 0 }).expect(409);
  await save(randomUUID(), { ...body, expectedSlot: "11:00" }).expect(409);
  await save(randomUUID(), { ...body, paymentMethod: "ONLINE" }).expect(400);
  await save("wrong").expect(400);
  await PatientProfile.updateOne({ user: patient.id }, { isComplete: false });
  await save(randomUUID()).expect(403);
  expect(await Appointment.countDocuments()).toBe(0);
});
it("restricts profile changes to the current patient and detects stale edits", async () => {
  const { token, get } = await fixture();
  const result = await get(profile).expect(200);
  expect(result.text).not.toContain("private");
  const version = result.body.profile.version;
  const update = (details: object) =>
    request(app)
      .put(profile)
      .auth(token, { type: "bearer" })
      .send({ details, version });
  await update({ dob: "2000-01-01", user: "other" }).expect(400);
  await update({ dob: "2000-01-01", emergencyPhone: "1234567890" }).expect(400);
  await update({ dob: "2099-01-01" }).expect(400);
  await update({ dob: "2001-01-01" }).expect(200);
  await update({ dob: "2002-01-01" }).expect(409);
  expect((await PatientProfile.findOne())?.dob).toBe("2001-01-01");
});

it("keeps replay keys scoped to the patient and denies unfinished signups", async () => {
  const { body, save } = await fixture();
  const key = randomUUID();
  const first = await save(key).expect(201);
  const other = await User.create({
    name: "Other",
    email: "second@example.test",
    isEmailVerified: true,
    role: "PATIENT",
  });
  await PatientProfile.create({ user: other.id, isComplete: true });
  const session = (await startSession(other))!;
  const send = () =>
    request(app)
      .post(base + "/book")
      .auth(session.token, { type: "bearer" })
      .set("Idempotency-Key", key);
  const denied = await send().send(body).expect(409);
  expect(denied.text).not.toContain(first.body.appointment.id);
  await send()
    .send({ ...body, date: "2099-02-20" })
    .expect(201);
  const signup = await User.create({
    name: "New",
    email: "new@example.test",
    isEmailVerified: true,
    role: "USER",
  });
  const pending = (await startSession(signup))!;
  await request(app)
    .get(base + "/doctors-list")
    .auth(pending.token, { type: "bearer" })
    .expect(403);
  await request(app)
    .get(profile)
    .auth(pending.token, { type: "bearer" })
    .expect(403);
});

it("recovers a captured advance once and creates the remaining balance only after capture", async () => {
  const { get, save, body, token } = await fixture();
  const old = envConfig.MOBILE_CHECKOUT,
    keyId = envConfig.RAZORPAY_KEY_ID,
    secret = envConfig.RAZORPAY_KEY_SECRET;
  const paymentBase = "/api/v1/payment/mobile-advance";
  const reserve = (key: string, advance: number) =>
    save(key, { ...body, online: { type: "TELECONSULT", advance } });
  try {
    await reserve(randomUUID(), 20).expect(403);
    envConfig.MOBILE_CHECKOUT = "sandbox";
    envConfig.RAZORPAY_KEY_ID = "rzp_test_Synthetic";
    envConfig.RAZORPAY_KEY_SECRET = "synthetic";
    await reserve(randomUUID(), 1).expect(409);
    const key = randomUUID();
    const booked = await reserve(key, 20).expect(201);
    const { id } = booked.body.appointment;
    expect(booked.body.appointment.paymentPending).toBe(true);
    await reserve(key, 20).expect(201);
    expect((await get(paymentBase).expect(200)).body.hold.id).toBe(id);
    expect(await Invoice.countDocuments()).toBe(0);
    const checkout = (checkOnly = false) =>
      request(app)
        .post(paymentBase + "/order")
        .auth(token, { type: "bearer" })
        .send(
          checkOnly
            ? { appointmentId: id, checkOnly: true }
            : { appointmentId: id },
        );
    const order = {
      id: "order_Synthetic",
      amount: 2000,
      amount_paid: 0,
      currency: "INR",
      status: "created",
    };
    orders.create.mockResolvedValueOnce(order);
    orders.fetch.mockResolvedValue(order);
    orders.fetchPayments.mockResolvedValue({ items: [] });
    expect((await checkout(true).expect(200)).body.paymentPending).toBe(true);
    expect(orders.create).not.toHaveBeenCalled();
    expect((await checkout().expect(200)).body.order.id).toBe(order.id);
    const payment = {
      id: "pay_Synthetic",
      order_id: order.id,
      currency: "INR",
      amount: 2000,
      captured: true,
      status: "captured",
      method: "upi",
      created_at: 1700000000,
    };
    orders.fetch.mockResolvedValue({
      ...order,
      amount_paid: 2000,
      status: "paid",
    });
    orders.fetchPayments.mockResolvedValue({ items: [payment] });
    payments.fetch
      .mockResolvedValueOnce({ ...payment, amount_refunded: 100 })
      .mockResolvedValue(payment);
    await checkout(true).expect(409);
    expect(await Invoice.countDocuments()).toBe(0);
    const recovered = await Promise.all([checkout(true), checkout(true)]);
    expect(
      recovered.filter((result) => result.status === 200).length,
    ).toBeGreaterThan(0);
    await checkout(true).expect(200);
    expect((await Appointment.findById(id))!.status).toBe("CONFIRMED");
    expect((await Invoice.findById(id))!.paymentHistory).toHaveLength(1);
    expect((await Invoice.findById(id))!.paidAmount).toBe(20);
    expect((await get(paymentBase).expect(200)).body.hold).toBeNull();
    expect(orders.create).toHaveBeenCalledTimes(1);
    payments.fetch.mockResolvedValueOnce({ ...payment, amount_refunded: 500 });
    const refund = await request(app)
      .post("/api/v1/payment/mobile-invoice/refunds")
      .auth(token, { type: "bearer" })
      .send({ invoiceId: id })
      .expect(200);
    expect(refund.body).toEqual({
      success: true,
      totalRefunded: 500,
      checked: 1,
      truncated: false,
    });
    expect(refund.text).not.toContain(payment.id);
  } finally {
    envConfig.MOBILE_CHECKOUT = old;
    envConfig.RAZORPAY_KEY_ID = keyId;
    envConfig.RAZORPAY_KEY_SECRET = secret;
  }
});

it("binds a single discount to its patient and invoices the reviewed price once", async () => {
  const { patient, body, save } = await fixture();
  const issue = (user: string, days: number) =>
    Alert.create({
      user,
      kind: "offer",
      validUntil: new Date(Date.now() + days * 86400000),
      discount: 50,
    });
  const apply = (coupon: string) => ({ ...body, coupon, expectedFee: 275 });
  await save(randomUUID(), apply((await issue(body.doctorId, 1)).id)).expect(
    409,
  );
  await save(randomUUID(), apply((await issue(patient.id, -1)).id)).expect(409);
  const issued = await issue(patient.id, 1);
  await save(randomUUID(), { ...apply(issued.id), expectedFee: 1 }).expect(409);
  const key = randomUUID();
  await save(key, apply(issued.id)).expect(201);
  await save(key, apply(issued.id)).expect(201);
  await save(randomUUID(), { ...apply(issued.id), date: "2099-02-20" }).expect(
    409,
  );
  expect((await Invoice.findOne())?.totalAmount).toBe(275);
  expect(await Appointment.countDocuments()).toBe(1);
});
