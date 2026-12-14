import { createHmac } from "node:crypto";
import request from "supertest";
import app from "../app";
import { Invoice, User, UserRole } from "../models";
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
