import { createHmac } from "node:crypto";
import request from "supertest";
import { Types } from "mongoose";
import app from "../app";
import { startSession } from "../services/mobile-session.service";
import { Invoice, PatientProfile, User, UserRole } from "../models";
import { generateToken } from "../services/auth.service";
import { envConfig } from "../config/env";

const mockOrders = {
  create: jest.fn(),
  fetch: jest.fn(),
  fetchPayments: jest.fn(),
};
const mockPayments = { fetch: jest.fn() };
jest.mock("razorpay", () =>
  jest
    .fn()
    .mockImplementation(() => ({ orders: mockOrders, payments: mockPayments })),
);
const order = {
  id: "order_demo",
  currency: "INR",
  amount: 8000,
  amount_paid: 8000,
  status: "paid",
};
const payment = {
  id: "pay_demo",
  order_id: order.id,
  currency: "INR",
  amount: 8000,
  status: "captured",
  captured: true,
  created_at: 1700000000,
  method: "upi",
};
async function fixture() {
  envConfig.RAZORPAY_KEY_SECRET = "synthetic-test-key";
  envConfig.RAZORPAY_KEY_ID = "demo";
  const user = await User.create({
    name: "Demo",
    role: UserRole.PATIENT,
    email: "demo@example.test",
    isEmailVerified: true,
  });
  const invoice = await Invoice.create({
    patient: user.id,
    issuedBy: user.id,
    totalAmount: 100,
    insuranceCoverage: 20,
    items: [{ description: "test", amount: 100 }],
  });
  const post = (path: string) =>
    request(app)
      .post("/api/v1/payment/" + path)
      .auth(generateToken(user.id, user.role), { type: "bearer" });
  mockOrders.create.mockResolvedValue({
    ...order,
    status: "created",
    amount_paid: 0,
  });
  mockOrders.fetch.mockResolvedValue(order);
  mockPayments.fetch.mockResolvedValue(payment);
  mockOrders.fetchPayments.mockResolvedValue({ items: [payment] });
  const create = () =>
    post("create-order").send({ invoiceId: invoice.id, amount: 1 });
  const verify = () =>
    post("verify").send({
      invoiceId: invoice.id,
      razorpay_order_id: order.id,
      razorpay_payment_id: payment.id,
      razorpay_signature: createHmac("sha256", "synthetic-test-key")
        .update(order.id + "|" + payment.id)
        .digest("hex"),
    });
  await create().expect(200);
  expect(mockOrders.create).toHaveBeenCalledWith({
    currency: "INR",
    amount: 8000,
    receipt: expect.any(String),
  });
  return { create, verify, read: () => Invoice.findById(invoice.id).lean() };
}
beforeEach(() => {
  jest.clearAllMocks();
});
it("uses the server balance and credits a captured payment only once across callbacks", async () => {
  const { read, verify } = await fixture();
  const results = await Promise.all([verify(), verify()]);
  expect(results.map((r) => r.status)).toContain(200);
  expect(results.every((r) => [200, 409].includes(r.status))).toBe(true);
  await verify().expect(200);
  const row = await read();
  expect(row?.paidAmount).toBe(80);
  expect(row?.paymentHistory).toHaveLength(1);
});
it("recovers a missed callback on reopen without charging again", async () => {
  const { read, create } = await fixture();
  const response = await create().expect(200);
  expect(response.body.paymentApplied).toBe(true);
  expect(mockOrders.create).toHaveBeenCalledTimes(1);
  expect((await read())?.paymentHistory).toHaveLength(1);
});
it("rejects an unconfirmed capture and routes refunded payments to review", async () => {
  const { verify, create, read } = await fixture();
  mockPayments.fetch.mockResolvedValueOnce({ ...payment, captured: false });
  await verify().expect(409);
  const partial = { ...payment, amount_refunded: 5, refund_status: "partial" };
  mockPayments.fetch.mockResolvedValueOnce(partial);
  mockOrders.fetchPayments.mockResolvedValueOnce({ items: [partial] });
  await verify().expect(409);
  await create().expect(409);
  expect((await read())?.paidAmount).toBe(0);
});

it("limits native checkout to owned invoices, verified profiles and sandbox credentials", async () => {
  const { read } = await fixture();
  const invoice = (await read())!;
  const user = (await User.findById(invoice.patient))!;
  await PatientProfile.create({ user: user.id, isComplete: true });
  const session = (await startSession(user))!;
  const post = (path: string, data: object) =>
    request(app)
      .post("/api/v1/payment/mobile-invoice/" + path)
      .auth(session.token, { type: "bearer" })
      .send(data);
  const info = () =>
    request(app)
      .get("/api/v1/payment/mobile-invoice")
      .auth(session.token, { type: "bearer" });
  const key = envConfig.RAZORPAY_KEY_ID;
  const gate = envConfig.MOBILE_CHECKOUT;
  try {
    await post("order", { invoiceId: String(invoice._id) }).expect(403);
    envConfig.MOBILE_CHECKOUT = "sandbox";
    expect((await info().expect(200)).body.available).toBe(false);
    envConfig.RAZORPAY_KEY_ID = "rzp_test_synthetic";
    expect((await info().expect(200)).body.available).toBe(true);
    await post("order", { invoiceId: String(invoice._id), amount: 1 }).expect(
      400,
    );
    await post("order", { appointmentId: String(invoice._id) }).expect(400);
    const other = await Invoice.create({
      patient: new Types.ObjectId(),
      issuedBy: user.id,
      totalAmount: 20,
      items: [{ description: "Synthetic", amount: 20 }],
    });
    await post("order", { invoiceId: other.id }).expect(404);
    const data = {
      invoiceId: String(invoice._id),
      razorpay_order_id: order.id,
      razorpay_payment_id: payment.id,
      razorpay_signature: createHmac("sha256", "synthetic-test-key")
        .update(order.id + "|" + payment.id)
        .digest("hex"),
    };
    await post("verify", {
      ...data,
      razorpay_signature: "0".repeat(64),
    }).expect(400);
    await post("verify", data).expect(200);
    await post("verify", data).expect(200);
    expect((await read())?.paymentHistory).toHaveLength(1);
    await PatientProfile.updateOne({ user: user.id }, { isComplete: false });
    await post("order", { invoiceId: String(invoice._id) }).expect(403);
  } finally {
    envConfig.MOBILE_CHECKOUT = gate;
    envConfig.RAZORPAY_KEY_ID = key;
  }
});

it("requires a live deployment, a live key and an app supporting live checkout", async () => {
  const original = {
    NODE_ENV: envConfig.NODE_ENV,
    MOBILE_ACCESS: envConfig.MOBILE_ACCESS,
    MOBILE_CHECKOUT: envConfig.MOBILE_CHECKOUT,
    RAZORPAY_KEY_ID: envConfig.RAZORPAY_KEY_ID,
  };
  const { read } = await fixture();
  const invoice = (await read())!;
  const user = (await User.findById(invoice.patient))!;
  await PatientProfile.create({ user: user.id, isComplete: true });
  const session = (await startSession(user))!;
  const info = () =>
    request(app)
      .get("/api/v1/payment/mobile-invoice")
      .auth(session.token, { type: "bearer" });
  try {
    envConfig.MOBILE_CHECKOUT = "live";
    envConfig.RAZORPAY_KEY_ID = "rzp_live_synthetic";
    expect((await info().set("X-HealOS-Checkout", "2")).body.available).toBe(
      false,
    );
    envConfig.NODE_ENV = "production";
    envConfig.MOBILE_ACCESS = "all";
    expect((await info()).body.available).toBe(false);
    expect((await info().set("X-HealOS-Checkout", "2")).body).toMatchObject({
      available: true,
      mode: "live",
    });
    envConfig.RAZORPAY_KEY_ID = "rzp_test_demo";
    expect((await info().set("X-HealOS-Checkout", "2")).body.available).toBe(
      false,
    );
  } finally {
    Object.assign(envConfig, original);
  }
});

it("checks invoices without creating new orders and blocks retry during authorization", async () => {
  const { read } = await fixture();
  const invoice = (await read())!;
  const user = (await User.findById(invoice.patient))!;
  await PatientProfile.create({ user: user.id, isComplete: true });
  const session = (await startSession(user))!;
  const post = (checkOnly = false) =>
    request(app)
      .post("/api/v1/payment/mobile-invoice/order")
      .auth(session.token, { type: "bearer" })
      .send({
        invoiceId: String(invoice._id),
        ...(checkOnly ? { checkOnly: true } : {}),
      });
  const gate = envConfig.MOBILE_CHECKOUT;
  const key = envConfig.RAZORPAY_KEY_ID;
  try {
    envConfig.MOBILE_CHECKOUT = "sandbox";
    envConfig.RAZORPAY_KEY_ID = "rzp_test_synthetic";
    mockOrders.fetch.mockResolvedValue({
      ...order,
      status: "attempted",
      amount_paid: 0,
    });
    mockOrders.fetchPayments.mockResolvedValue({
      items: [{ ...payment, status: "authorized", captured: false }],
    });
    await post(true).expect(409);
    await post().expect(409);
    mockOrders.fetchPayments.mockResolvedValue({ items: [] });
    expect((await post(true).expect(200)).body).toEqual({
      success: true,
      paymentPending: true,
    });
    mockOrders.fetch.mockResolvedValue(order);
    mockOrders.fetchPayments.mockResolvedValue({ items: [payment] });
    expect((await post(true).expect(200)).body.paymentApplied).toBe(true);
    expect((await post(true).expect(200)).body.paymentApplied).toBe(true);
    expect(mockOrders.create).toHaveBeenCalledTimes(1);
    expect((await read())?.paymentHistory).toHaveLength(1);
  } finally {
    envConfig.MOBILE_CHECKOUT = gate;
    envConfig.RAZORPAY_KEY_ID = key;
  }
});
