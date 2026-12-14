import { createHash, createHmac } from "node:crypto";
import type { Response } from "express";
import { bookingReceipt, type BookingInput } from "@healos/shared";
import {
  Appointment,
  Invoice,
  InvoiceStatus,
  InvoicePaymentMethod,
  type IAppointment,
} from "../models";
import { envConfig } from "../config/env.js";

export function bookingIdentity(key: string, input: BookingInput) {
  return {
    bookingKey: createHash("sha256")
      .update("mobile-book:" + key)
      .digest("hex"),
    bookingFingerprint: createHmac("sha256", envConfig.JWT_REFRESH_SECRET)
      .update(JSON.stringify(input))
      .digest("hex"),
  };
}

// A standalone MongoDB server cannot use multi-document transactions. The
// appointment itself holds the durable work item. Replays and the worker use
// the same invoice id and never overwrite a previously issued or paid bill.
export async function ensureInvoice(row: IAppointment) {
  const captured =
    row.nativeOnline &&
    row.razorpayOrderId &&
    row.razorpayPaymentId &&
    row.advanceCapturedAt &&
    row.paidAmount &&
    row.advancePaymentMethod;
  await Invoice.updateOne(
    { _id: row._id, appointment: row._id, patient: row.patient },
    {
      $setOnInsert: {
        issuedBy: row.patient,
        items: [{ description: "OPD Consultation Fee", amount: row.amount }],
        totalAmount: row.amount,
        status:
          row.status === "CANCELLED"
            ? InvoiceStatus.CANCELLED
            : captured
              ? row.paidAmount! >= row.amount
                ? InvoiceStatus.PAID
                : InvoiceStatus.PARTIAL
              : InvoiceStatus.PENDING,
        ...(captured
          ? {
              paidAmount: row.paidAmount,
              paymentMethod: row.advancePaymentMethod,
              paidAt: row.advanceCapturedAt,
              paymentHistory: [
                {
                  amount: row.paidAmount,
                  method:
                    row.advancePaymentMethod === InvoicePaymentMethod.UPI
                      ? InvoicePaymentMethod.UPI
                      : InvoicePaymentMethod.CARD,
                  source: "RAZORPAY",
                  orderId: row.razorpayOrderId,
                  paymentId: row.razorpayPaymentId,
                  paidAt: row.advanceCapturedAt,
                },
              ],
            }
          : {}),
        payer: "self",
        createdAt: row.createdAt,
        updatedAt: row.createdAt,
      },
    },
    { upsert: true, timestamps: false, runValidators: true },
  );
  await Appointment.updateOne(
    { _id: row._id, invoicePending: true },
    { $unset: { invoicePending: 1 } },
    { timestamps: false },
  );
}

export async function reconcileBookings() {
  await Appointment.updateMany(
    {
      nativeOnline: true,
      paymentStatus: "PENDING_ONLINE",
      status: "PENDING",
      razorpayOrderId: { $exists: false },
      createdAt: { $lt: new Date(Date.now() - 15 * 60000) },
    },
    { $set: { status: "CANCELLED" } },
  );
  const rows = await Appointment.find({ invoicePending: true })
    .select("+advanceCapturedAt +advancePaymentMethod")
    .sort({ updatedAt: 1 })
    .limit(50);
  for (const row of rows) {
    try {
      await ensureInvoice(row);
    } catch {
      console.error("Appointment invoice repair deferred");
    }
  }
}
export function startBookingRepair() {
  let busy = false;
  async function run() {
    if (busy) return;
    busy = true;
    try {
      await reconcileBookings();
    } catch {
      console.error("Booking reconciliation unavailable");
    } finally {
      busy = false;
    }
  }
  void run();
  setInterval(run, 60000).unref();
}

export function sendReceipt(res: Response, row: IAppointment) {
  res.status(201).json(
    bookingReceipt.parse({
      success: true,
      appointment: {
        id: row.id,
        date: row.date,
        timeSlot: row.timeSlot,
        arrivalTime: row.arrivalTime,
        amount: row.amount,
        paymentPending: row.nativeOnline
          ? row.paymentStatus === "PENDING_ONLINE"
          : undefined,
      },
    }),
  );
}
export async function replayBooking(
  res: Response,
  patient: unknown,
  identity: ReturnType<typeof bookingIdentity>,
) {
  const row = await Appointment.findOne({
    patient,
    bookingKey: identity.bookingKey,
  }).select(
    "+bookingFingerprint +invoicePending +advanceCapturedAt +advancePaymentMethod",
  );
  if (!row) return false;
  if (row.bookingFingerprint !== identity.bookingFingerprint) {
    res
      .status(409)
      .json({ success: false, message: "Booking request changed." });
    return true;
  }
  if (row.nativeOnline && row.status === "CANCELLED") {
    res.sendStatus(409);
    return true;
  }
  if (row.invoicePending) await ensureInvoice(row);
  sendReceipt(res, row);
  return true;
}
