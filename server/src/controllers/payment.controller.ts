import { Request, Response } from "express";
import Razorpay from "razorpay";
import crypto from "crypto";
import { z } from "zod";
import {
  Appointment,
  AppointmentStatus,
  Invoice,
  InvoicePaymentMethod,
  InvoiceStatus,
  PaymentStatus,
} from "../models/index.js";
import { AppError } from "../middleware/error-handler.js";
import { envConfig } from "../config/env.js";
import { notifyPatient } from "../services/mobile-push.service.js";
import { ensureInvoice } from "../services/mobile-booking.service.js";
import { upcomingVisits } from "./patient-visits.controller.js";
import { pendingAdvance, checkoutCallback, visitId } from "@healos/shared";
import type { RequestHandler } from "express";
import { getIO } from "../socket.js";

const objectIdSchema = z.string().regex(/^[a-f\d]{24}$/i);

const paymentTargetObjectSchema = z.object({
  appointmentId: objectIdSchema.optional(),
  invoiceId: objectIdSchema.optional(),
});
const paymentTargetSchema = paymentTargetObjectSchema.refine(
  (value) => Boolean(value.appointmentId) !== Boolean(value.invoiceId),
);

const verifyPaymentSchema = paymentTargetObjectSchema
  .extend({
    razorpay_order_id: z.string().min(1),
    razorpay_payment_id: z.string().min(1),
    razorpay_signature: z.string().regex(/^[a-f\d]{64}$/i),
  })
  .refine((value) => Boolean(value.appointmentId) !== Boolean(value.invoiceId));

let razorpayClient: Razorpay | null = null;

function getRazorpayClient() {
  const keyId = envConfig.RAZORPAY_KEY_ID;
  const keySecret = envConfig.RAZORPAY_KEY_SECRET;
  if (!keyId || !keySecret) {
    throw new AppError("Online payments are not configured", 503);
  }
  if (!razorpayClient) {
    razorpayClient = new Razorpay({ key_id: keyId, key_secret: keySecret });
  }
  return razorpayClient;
}

const rupeesToPaise = (amount: number) => Math.round(amount * 100);

function invoicePaidAmount(invoice: {
  paidAmount?: number;
  status: string;
  totalAmount: number;
  insuranceCoverage?: number;
}) {
  const paid = invoice.paidAmount || 0;
  // Older fully paid invoices predate the paidAmount field.
  if (invoice.status === InvoiceStatus.PAID) {
    return Math.max(
      paid,
      invoice.totalAmount - (invoice.insuranceCoverage || 0),
    );
  }
  return Math.max(0, paid);
}

function invoiceBalanceDue(invoice: {
  paidAmount?: number;
  status: string;
  totalAmount: number;
  insuranceCoverage?: number;
}) {
  if (invoice.status === InvoiceStatus.CANCELLED) return 0;
  return Math.max(
    0,
    invoice.totalAmount -
      (invoice.insuranceCoverage || 0) -
      invoicePaidAmount(invoice),
  );
}

function updateInvoiceStatus(invoice: InstanceType<typeof Invoice>) {
  const settled = invoicePaidAmount(invoice) + (invoice.insuranceCoverage || 0);
  invoice.status =
    settled >= invoice.totalAmount
      ? InvoiceStatus.PAID
      : settled > 0
        ? InvoiceStatus.PARTIAL
        : InvoiceStatus.PENDING;
}

function validSignature(orderId: string, paymentId: string, signature: string) {
  const secret = envConfig.RAZORPAY_KEY_SECRET;
  if (!secret) throw new AppError("Online payments are not configured", 503);
  const expected = crypto
    .createHmac("sha256", secret)
    .update(`${orderId}|${paymentId}`)
    .digest();
  const provided = Buffer.from(signature, "hex");
  return (
    provided.length === expected.length &&
    crypto.timingSafeEqual(expected, provided)
  );
}

async function getOrCreateOrder(
  client: Razorpay,
  existingOrderId: string | undefined,
  amountPaise: number,
) {
  if (existingOrderId) {
    const existing = await client.orders.fetch(existingOrderId);
    if (existing.status === "paid") {
      throw new AppError(
        "This payment was received and is awaiting confirmation. Refresh your billing page.",
        409,
      );
    }
    if (
      existing.id !== existingOrderId ||
      !["created", "attempted"].includes(existing.status)
    )
      throw new AppError("Cannot confirm the previous order", 409);
    // Even a matching order may still have a payment awaiting capture.
    const { items: payments } = await client.orders.fetchPayments(existing.id);
    const paymentInProgress = payments.some((payment) =>
      ["created", "authorized", "captured"].includes(payment.status),
    );
    if (paymentInProgress) {
      throw new AppError(
        "A payment attempt for this invoice is still active. Wait for it to finish, then refresh billing.",
        409,
      );
    }
    if (existing.currency === "INR" && Number(existing.amount) === amountPaise)
      return existing;
  }

  return client.orders.create({
    amount: amountPaise,
    currency: "INR",
    receipt: crypto.randomUUID(),
  });
}

function hasRefund(payment: {
  amount_refunded?: number;
  refund_status?: string | null;
}) {
  return (
    Number(payment.amount_refunded ?? 0) !== 0 ||
    payment.refund_status === "partial" ||
    payment.refund_status === "full"
  );
}
async function verifyCapturedPayment(
  client: Razorpay,
  orderId: string,
  paymentId: string,
  expectedAmountPaise: number,
) {
  const [order, payment] = await Promise.all([
    client.orders.fetch(orderId),
    client.payments.fetch(paymentId),
  ]);
  if (
    order.id !== orderId ||
    order.status !== "paid" ||
    order.currency !== "INR" ||
    Number(order.amount) !== expectedAmountPaise ||
    Number(order.amount_paid) < expectedAmountPaise ||
    payment.id !== paymentId ||
    payment.order_id !== orderId ||
    hasRefund(payment) ||
    payment.currency !== "INR" ||
    Number(payment.amount) !== expectedAmountPaise ||
    payment.status !== "captured" ||
    payment.captured !== true
  ) {
    throw new AppError(
      "The payment has not been captured for this balance",
      409,
    );
  }
  return payment;
}

async function reconcilePaidInvoiceOrder(
  client: Razorpay,
  invoice: InstanceType<typeof Invoice>,
  appointment: InstanceType<typeof Appointment> | null,
) {
  const orderId = invoice.razorpayOrderId;
  if (!orderId) return 0;

  const order = await client.orders.fetch(orderId);
  if (order.id !== orderId) throw new AppError("Payment order mismatch", 409);
  if (order.status !== "paid") return 0;

  const { items: payments } = await client.orders.fetchPayments(orderId);
  const capturedPayments = payments.filter(
    (payment) =>
      payment.order_id === orderId &&
      payment.status === "captured" &&
      payment.captured === true,
  );
  if (capturedPayments.length !== 1) {
    throw new AppError(
      "Razorpay received this payment, but its details could not be confirmed yet. Refresh shortly or contact support.",
      409,
    );
  }

  const payment = capturedPayments[0];
  if (!payment || hasRefund(payment)) {
    throw new AppError(
      "Razorpay received this payment, but its details could not be confirmed yet. Refresh shortly or contact support.",
      409,
    );
  }
  const alreadyRecorded = invoice.paymentHistory?.some(
    (record) => record.orderId === orderId && record.paymentId === payment.id,
  );
  if (alreadyRecorded) return 0;

  const amountPaise = Number(payment.amount);
  const amount = amountPaise / 100;
  const alreadyReflectedOnAppointment = Boolean(
    appointment &&
    appointment.razorpayOrderId === orderId &&
    appointment.razorpayPaymentId === payment.id,
  );
  const paidSoFar = Math.max(
    invoicePaidAmount(invoice),
    appointment?.paidAmount || 0,
  );
  const balancePaise = rupeesToPaise(
    Math.max(
      0,
      invoice.totalAmount - (invoice.insuranceCoverage || 0) - paidSoFar,
    ),
  );
  if (
    order.currency !== "INR" ||
    Number(order.amount) !== amountPaise ||
    Number(order.amount_paid) < amountPaise ||
    payment.currency !== "INR" ||
    !Number.isFinite(amount) ||
    amountPaise <= 0 ||
    (!alreadyReflectedOnAppointment && amountPaise > balancePaise)
  ) {
    throw new AppError(
      "A captured payment needs manual billing review. Please contact support before paying again.",
      409,
    );
  }

  invoice.paidAmount = alreadyReflectedOnAppointment
    ? paidSoFar
    : paidSoFar + amount;
  invoice.paymentHistory ??= [];
  invoice.paymentHistory.push({
    amount,
    method:
      payment.method === "upi"
        ? InvoicePaymentMethod.UPI
        : InvoicePaymentMethod.CARD,
    source: "RAZORPAY",
    orderId,
    paymentId: payment.id,
    paidAt: new Date(payment.created_at * 1000),
  });
  invoice.paymentMethod =
    payment.method === "upi"
      ? InvoicePaymentMethod.UPI
      : InvoicePaymentMethod.CARD;
  invoice.razorpayPaymentId = payment.id;
  invoice.paidAt = new Date(payment.created_at * 1000);
  updateInvoiceStatus(invoice);
  // Require the version we read so concurrent callbacks cannot append twice.
  invoice.increment();
  await invoice.save();

  if (appointment) {
    appointment.paidAmount = Math.max(
      appointment.paidAmount || 0,
      invoice.paidAmount,
    );
    appointment.paymentStatus =
      appointment.paidAmount + (invoice.insuranceCoverage || 0) >=
      appointment.amount
        ? PaymentStatus.PAID
        : PaymentStatus.PENDING_CASH;
    if (
      appointment.status === AppointmentStatus.PENDING &&
      appointment.paymentMethod === "ONLINE"
    ) {
      appointment.status = AppointmentStatus.CONFIRMED;
    }
    await appointment.save();
  }

  emitPaymentUpdates(invoice._id, appointment || undefined);
  notifyPatient(String(invoice.patient), "billing");
  return amount;
}

function emitPaymentUpdates(
  invoiceId?: unknown,
  appointment?: InstanceType<typeof Appointment>,
) {
  const io = getIO();
  if (invoiceId) {
    io?.emit("invoice_paid", { invoiceId });
    io?.emit("invoice_updated", { invoiceId });
    io?.emit("admin:data_changed", { types: ["invoices", "billing"] });
    io?.emit("reception:overview_updated");
  }
  if (appointment) {
    io?.emit("appointment_updated", {
      appointmentId: appointment._id,
      doctorId: appointment.doctor,
      patientId: appointment.patient,
      status: appointment.status,
      paymentStatus: appointment.paymentStatus,
    });
  }
}

export const createRazorpayOrder = async (req: Request, res: Response) => {
  try {
    const parsed = paymentTargetSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        message: "Choose exactly one appointment or invoice to pay.",
      });
    }
    const patientId = req.user?._id;
    if (!patientId) throw new AppError("Authentication required", 401);
    const client = getRazorpayClient();
    let order: {
      id: string;
      amount: number | string;
      currency: string;
      status: string;
    };
    let paymentApplied = false;

    if (parsed.data.appointmentId) {
      const appointment = await Appointment.findOne({
        _id: parsed.data.appointmentId,
        nativeOnline: { $ne: true },
        patient: patientId,
        paymentMethod: "ONLINE",
        paymentStatus: PaymentStatus.PENDING_ONLINE,
        status: AppointmentStatus.PENDING,
      });
      if (!appointment) {
        throw new AppError("Unpaid online appointment not found", 404);
      }
      const invoice = await Invoice.findOne({
        appointment: appointment._id,
        patient: patientId,
      });
      const linkedAppointment = invoice ? appointment : null;
      const appointmentBalance = Math.max(
        0,
        appointment.amount - (appointment.paidAmount || 0),
      );
      const amount = Math.min(
        appointment.advanceAmount || appointment.amount,
        appointmentBalance,
        invoice
          ? Math.max(
              0,
              invoice.totalAmount -
                (invoice.insuranceCoverage || 0) -
                Math.max(
                  invoicePaidAmount(invoice),
                  linkedAppointment?.paidAmount || 0,
                ),
            )
          : appointmentBalance,
      );
      const amountPaise = rupeesToPaise(amount);
      if (!amountPaise)
        throw new AppError("No appointment balance is due", 400);
      order = await getOrCreateOrder(
        client,
        appointment.razorpayOrderId,
        amountPaise,
      );
      appointment.razorpayOrderId = order.id;
      await appointment.save();
    } else {
      const invoice = await Invoice.findOne({
        _id: parsed.data.invoiceId,
        patient: patientId,
      });
      if (!invoice) throw new AppError("Invoice not found", 404);
      if (invoice.status === InvoiceStatus.CANCELLED) {
        throw new AppError("This invoice has been cancelled", 409);
      }
      const linkedAppointment = invoice.appointment
        ? await Appointment.findOne({
            _id: invoice.appointment,
            patient: patientId,
          })
        : null;
      let amountPaise = rupeesToPaise(
        Math.max(
          0,
          invoice.totalAmount -
            (invoice.insuranceCoverage || 0) -
            Math.max(
              invoicePaidAmount(invoice),
              linkedAppointment?.paidAmount || 0,
            ),
        ),
      );
      // A booking advance used to be stored as the invoice's current Razorpay
      // order too. Once its payment is recorded, that paid order must not block
      // a new order for the remaining invoice balance.
      let previousOrderWasApplied = Boolean(
        invoice.razorpayOrderId &&
        invoice.paymentHistory?.some(
          (payment) => payment.orderId === invoice.razorpayOrderId,
        ),
      );
      // Older booking payments did not populate paymentHistory. In those
      // records, the same order is linked from the appointment and its paid
      // advance is already reflected on both records. Recognize that completed
      // advance so it cannot block payment of the remaining invoice balance.
      if (
        !previousOrderWasApplied &&
        invoice.razorpayOrderId &&
        linkedAppointment &&
        linkedAppointment.razorpayOrderId === invoice.razorpayOrderId &&
        (linkedAppointment.paidAmount || 0) > 0
      ) {
        const previousOrder = await client.orders.fetch(
          invoice.razorpayOrderId,
        );
        const previousPaymentAmount = Number(previousOrder.amount) / 100;
        const invoicePaid = invoice.paidAmount || 0;
        const appointmentPaid = linkedAppointment.paidAmount || 0;
        previousOrderWasApplied =
          previousOrder.status === "paid" &&
          previousOrder.currency === "INR" &&
          previousPaymentAmount > 0 &&
          previousPaymentAmount <= invoicePaid &&
          previousPaymentAmount <= appointmentPaid;
      }
      if (!previousOrderWasApplied && invoice.razorpayOrderId) {
        const recoveredAmount = await reconcilePaidInvoiceOrder(
          client,
          invoice,
          linkedAppointment,
        );
        if (recoveredAmount > 0) {
          paymentApplied = true;
          previousOrderWasApplied = true;
          amountPaise = rupeesToPaise(
            Math.max(
              0,
              invoice.totalAmount -
                (invoice.insuranceCoverage || 0) -
                Math.max(
                  invoicePaidAmount(invoice),
                  linkedAppointment?.paidAmount || 0,
                ),
            ),
          );
        }
      }
      // Status checks can reconcile an existing capture but must never issue
      // a new payment order, including when the remaining balance changed.
      if (req.mobileSessionId && req.body.checkOnly === true) {
        if (paymentApplied || !amountPaise)
          return res.json({ success: true, paymentApplied: true });
        if (invoice.razorpayOrderId && !previousOrderWasApplied) {
          const { items } = await client.orders.fetchPayments(
            invoice.razorpayOrderId,
          );
          if (
            items.some((payment) =>
              ["created", "authorized", "captured"].includes(payment.status),
            )
          )
            throw new AppError("Payment still processing", 409);
        }
        return res.json({ success: true, paymentPending: true });
      }
      if (!amountPaise) {
        if (paymentApplied) {
          return res.status(200).json({
            success: true,
            paymentApplied: true,
            message:
              "Your previous payment has been confirmed and applied to this bill.",
          });
        }
        throw new AppError("This invoice has no balance due", 400);
      }
      order = await getOrCreateOrder(
        client,
        previousOrderWasApplied ? undefined : invoice.razorpayOrderId,
        amountPaise,
      );
      invoice.razorpayOrderId = order.id;
      invoice.increment();
      await invoice.save();
    }

    res.status(200).json({
      success: true,
      paymentApplied,
      message: paymentApplied
        ? "Your previous payment was confirmed. The remaining balance is ready."
        : undefined,
      keyId: envConfig.RAZORPAY_KEY_ID,
      order,
    });
  } catch (error: any) {
    if (error.name === "VersionError")
      return res
        .status(409)
        .json({ success: false, message: "Balance changed. Refresh billing." });
    res.status(error.statusCode || 502).json({
      success: false,
      message:
        error instanceof AppError
          ? error.message
          : "Could not create a payment order. Please try again.",
    });
  }
};

export const verifyPayment = async (req: Request, res: Response) => {
  try {
    const parsed = verifyPaymentSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid payment verification details.",
      });
    }
    const {
      appointmentId,
      invoiceId,
      razorpay_order_id: orderId,
      razorpay_payment_id: paymentId,
      razorpay_signature: signature,
    } = parsed.data;
    const patientId = req.user?._id;
    if (!patientId) throw new AppError("Authentication required", 401);
    if (!validSignature(orderId, paymentId, signature)) {
      return res.status(400).json({
        success: false,
        message: "Invalid payment signature",
      });
    }
    const client = getRazorpayClient();

    if (appointmentId) {
      const appointment = await Appointment.findOne({
        _id: appointmentId,
        nativeOnline: { $ne: true },
        patient: patientId,
        paymentMethod: "ONLINE",
      });
      if (!appointment) throw new AppError("Appointment not found", 404);
      const invoice = await Invoice.findOne({
        appointment: appointment._id,
        patient: patientId,
      });
      const alreadyApplied =
        (appointment.razorpayPaymentId === paymentId &&
          appointment.razorpayOrderId === orderId) ||
        Boolean(
          invoice?.paymentHistory?.some(
            (record) =>
              record.paymentId === paymentId && record.orderId === orderId,
          ),
        );
      if (alreadyApplied) {
        if (invoice)
          appointment.paidAmount = Math.max(
            appointment.paidAmount || 0,
            invoice.paidAmount || 0,
          );
        appointment.paymentStatus =
          (appointment.paidAmount || 0) + (invoice?.insuranceCoverage || 0) >=
          appointment.amount
            ? PaymentStatus.PAID
            : PaymentStatus.PENDING_CASH;
        appointment.status = AppointmentStatus.CONFIRMED;
        await appointment.save();
        return res.status(200).json({
          success: true,
          message: "Payment was already applied to this appointment",
        });
      }
      if (appointment.razorpayOrderId !== orderId) {
        throw new AppError(
          "Payment order does not belong to this appointment",
          409,
        );
      }
      if (
        appointment.paymentStatus !== PaymentStatus.PENDING_ONLINE ||
        appointment.status !== AppointmentStatus.PENDING
      ) {
        throw new AppError(
          "This appointment is no longer awaiting payment",
          409,
        );
      }

      const appointmentBalance = Math.max(
        0,
        appointment.amount - (appointment.paidAmount || 0),
      );
      const amount = Math.min(
        appointment.advanceAmount || appointment.amount,
        appointmentBalance,
        invoice
          ? Math.max(
              0,
              invoice.totalAmount -
                (invoice.insuranceCoverage || 0) -
                Math.max(
                  invoicePaidAmount(invoice),
                  appointment.paidAmount || 0,
                ),
            )
          : appointmentBalance,
      );
      const expectedPaise = rupeesToPaise(amount);
      const payment = await verifyCapturedPayment(
        client,
        orderId,
        paymentId,
        expectedPaise,
      );
      const paidAmount = Number(payment.amount) / 100;

      if (invoice) {
        if (paidAmount > invoiceBalanceDue(invoice)) {
          throw new AppError(
            "The invoice balance changed. Refresh and try again",
            409,
          );
        }
        invoice.paidAmount =
          Math.max(invoicePaidAmount(invoice), appointment.paidAmount || 0) +
          paidAmount;
        invoice.paymentHistory ??= [];
        invoice.paymentHistory.push({
          amount: paidAmount,
          method: InvoicePaymentMethod.CARD,
          source: "RAZORPAY",
          orderId,
          paymentId,
          paidAt: new Date(),
        });
        invoice.paymentMethod = InvoicePaymentMethod.CARD;
        invoice.paidAt = new Date();
        updateInvoiceStatus(invoice);
        invoice.increment();
        await invoice.save();
      }

      appointment.paidAmount = (appointment.paidAmount || 0) + paidAmount;
      appointment.paymentStatus =
        appointment.paidAmount + (invoice?.insuranceCoverage || 0) >=
        appointment.amount
          ? PaymentStatus.PAID
          : PaymentStatus.PENDING_CASH;
      appointment.status = AppointmentStatus.CONFIRMED;
      appointment.razorpayPaymentId = paymentId;
      appointment.razorpaySignature = signature;
      await appointment.save();
      emitPaymentUpdates(invoice?._id, appointment);
    } else {
      const invoice = await Invoice.findOne({
        _id: invoiceId,
        patient: patientId,
      });
      if (!invoice) throw new AppError("Invoice not found", 404);
      if (invoice.status === InvoiceStatus.CANCELLED) {
        throw new AppError("This invoice has been cancelled", 409);
      }
      if (
        (invoice.razorpayPaymentId === paymentId &&
          invoice.razorpayOrderId === orderId) ||
        invoice.paymentHistory?.some(
          (record) =>
            record.paymentId === paymentId && record.orderId === orderId,
        )
      ) {
        if (invoice.appointment) {
          const appointment = await Appointment.findOne({
            _id: invoice.appointment,
            patient: patientId,
          });
          if (appointment) {
            appointment.paidAmount = Math.max(
              appointment.paidAmount || 0,
              invoice.paidAmount || 0,
            );
            appointment.paymentStatus =
              appointment.paidAmount + (invoice.insuranceCoverage || 0) >=
              appointment.amount
                ? PaymentStatus.PAID
                : PaymentStatus.PENDING_CASH;
            await appointment.save();
          }
        }
        return res.status(200).json({
          success: true,
          message: "Payment was already applied to this invoice",
        });
      }
      if (invoice.razorpayOrderId !== orderId) {
        throw new AppError(
          "Payment order does not belong to this invoice",
          409,
        );
      }
      const linkedAppointment = invoice.appointment
        ? await Appointment.findOne({
            _id: invoice.appointment,
            patient: patientId,
          })
        : null;
      const due = Math.max(
        0,
        invoice.totalAmount -
          (invoice.insuranceCoverage || 0) -
          Math.max(
            invoicePaidAmount(invoice),
            linkedAppointment?.paidAmount || 0,
          ),
      );
      const expectedPaise = rupeesToPaise(due);
      if (!expectedPaise)
        throw new AppError("This invoice has no balance due", 409);
      const payment = await verifyCapturedPayment(
        client,
        orderId,
        paymentId,
        expectedPaise,
      );
      const paidAmount = Number(payment.amount) / 100;
      invoice.paidAmount =
        Math.max(
          invoicePaidAmount(invoice),
          linkedAppointment?.paidAmount || 0,
        ) + paidAmount;
      invoice.paymentHistory ??= [];
      invoice.paymentHistory.push({
        amount: paidAmount,
        method: InvoicePaymentMethod.CARD,
        source: "RAZORPAY",
        orderId,
        paymentId,
        paidAt: new Date(),
      });
      invoice.paymentMethod = InvoicePaymentMethod.CARD;
      invoice.paidAt = new Date();
      invoice.razorpayPaymentId = paymentId;
      invoice.razorpaySignature = signature;
      updateInvoiceStatus(invoice);
      invoice.increment();
      await invoice.save();

      let appointment: InstanceType<typeof Appointment> | null = null;
      if (invoice.appointment) {
        appointment = await Appointment.findOne({
          _id: invoice.appointment,
          patient: patientId,
        });
        if (appointment) {
          appointment.paidAmount = Math.max(
            appointment.paidAmount || 0,
            invoice.paidAmount,
          );
          appointment.paymentStatus =
            appointment.paidAmount + (invoice.insuranceCoverage || 0) >=
            appointment.amount
              ? PaymentStatus.PAID
              : PaymentStatus.PENDING_CASH;
          await appointment.save();
        }
      }
      emitPaymentUpdates(invoice._id, appointment || undefined);
    }

    notifyPatient(String(patientId), "billing");
    res.status(200).json({
      success: true,
      message: "Payment verified successfully",
    });
  } catch (error: any) {
    if (error.name === "VersionError")
      return res
        .status(409)
        .json({ success: false, message: "Balance changed. Refresh billing." });
    res.status(error.statusCode || 502).json({
      success: false,
      message:
        error instanceof AppError
          ? error.message
          : "Could not verify the payment. Please refresh your billing page.",
    });
  }
};

const advanceOrder = z
  .object({ appointmentId: visitId, checkOnly: z.literal(true).optional() })
  .strict();
const advanceVerification = checkoutCallback
  .extend({ appointmentId: visitId })
  .strict();
const exactAdvance = (row: { amount: number; advanceAmount?: number }) =>
  rupeesToPaise(Math.min(row.advanceAmount ?? 0, row.amount));

export const pendingMobileAdvance: RequestHandler = async (req, res) => {
  const row = await Appointment.findOne({
    patient: req.user!.id,
    nativeOnline: true,
    status: "PENDING",
    paymentStatus: "PENDING_ONLINE",
  }).select("date timeSlot amount advanceAmount type");
  res.json(
    pendingAdvance.parse({
      success: true,
      hold: row
        ? {
            id: row.id,
            date: row.date,
            timeSlot: row.timeSlot,
            advance: exactAdvance(row) / 100,
            type: row.type,
          }
        : null,
    }),
  );
};

export function mobileAdvance(verify: boolean): RequestHandler {
  return async (req, res) => {
    try {
      const input = (verify ? advanceVerification : advanceOrder).safeParse(
        req.body,
      );
      if (!input.success) {
        res.sendStatus(400);
        return;
      }
      const patient = req.user!.id;
      const filter = {
        _id: input.data.appointmentId,
        patient,
        nativeOnline: true,
      };
      let row = await Appointment.findOne(filter).select(
        "+invoicePending +advanceCapturedAt +advancePaymentMethod",
      );
      if (!row) {
        res.sendStatus(404);
        return;
      }
      const callback =
        "razorpay_payment_id" in input.data ? input.data : undefined;
      if (
        callback &&
        (row.razorpayOrderId !== callback.razorpay_order_id ||
          !validSignature(
            callback.razorpay_order_id,
            callback.razorpay_payment_id,
            callback.razorpay_signature,
          ))
      ) {
        res.sendStatus(400);
        return;
      }
      if (row.razorpayPaymentId && row.paymentStatus !== "PENDING_ONLINE") {
        if (
          callback &&
          row.razorpayPaymentId !== callback.razorpay_payment_id
        ) {
          res.sendStatus(409);
          return;
        }
        if (row.invoicePending) await ensureInvoice(row);
        res.json({ success: true, paymentApplied: true });
        return;
      }
      const pending = {
        ...filter,
        status: "PENDING",
        paymentStatus: "PENDING_ONLINE",
      };
      if (row.status !== "PENDING" || row.paymentStatus !== "PENDING_ONLINE") {
        res.sendStatus(409);
        return;
      }
      const gateway = getRazorpayClient();
      const amount = exactAdvance(row);
      if (amount <= 0) {
        res.sendStatus(409);
        return;
      }
      const bookable = async () =>
        Boolean(
          await Appointment.exists({
            ...pending,
            ...upcomingVisits(new Date()),
            status: "PENDING",
          }),
        );
      const checkOnly = "checkOnly" in input.data && input.data.checkOnly;
      if (!row.razorpayOrderId) {
        if (callback) {
          res.sendStatus(409);
          return;
        }
        if (checkOnly) {
          res.json({ success: true, paymentPending: true });
          return;
        }
        if (
          !(await bookable()) ||
          row.createdAt.getTime() < Date.now() - 15 * 60000
        ) {
          res.sendStatus(409);
          return;
        }
        const order = await gateway.orders.create({
          amount,
          currency: "INR",
          receipt: crypto.randomUUID(),
        });
        // Concurrent requests may create unused orders. Checkout only receives the persisted order.
        await Appointment.updateOne(
          { ...pending, razorpayOrderId: { $exists: false } },
          { $set: { razorpayOrderId: order.id } },
        );
        row = await Appointment.findOne(pending);
        if (!row?.razorpayOrderId) {
          res.sendStatus(409);
          return;
        }
      }
      const orderId = row.razorpayOrderId;
      if (!orderId) {
        res.sendStatus(409);
        return;
      }
      const order = await gateway.orders.fetch(orderId);
      if (
        order.id !== orderId ||
        order.currency !== "INR" ||
        Number(order.amount) !== amount
      ) {
        res.sendStatus(409);
        return;
      }
      if (order.status !== "paid") {
        if (callback) {
          res.sendStatus(409);
          return;
        }
        if (
          (!checkOnly && !(await bookable())) ||
          !["created", "attempted"].includes(order.status)
        ) {
          res.sendStatus(409);
          return;
        }
        const { items } = await gateway.orders.fetchPayments(orderId);
        if (
          items.some((payment) =>
            ["created", "authorized", "captured"].includes(payment.status),
          )
        ) {
          res.sendStatus(409);
          return;
        }
        if (checkOnly) {
          res.json({ success: true, paymentPending: true });
          return;
        }
        res.json({
          success: true,
          keyId: envConfig.RAZORPAY_KEY_ID,
          order: { id: orderId, amount, currency: "INR", status: order.status },
        });
        return;
      }
      let paymentId = callback?.razorpay_payment_id;
      if (!paymentId) {
        const { items } = await gateway.orders.fetchPayments(orderId);
        const captured = items.filter(
          (item) =>
            item.order_id === orderId &&
            item.captured === true &&
            item.status === "captured",
        );
        if (captured.length !== 1 || !captured[0]) {
          res.sendStatus(409);
          return;
        }
        paymentId = captured[0].id;
      }
      const payment = await verifyCapturedPayment(
        gateway,
        orderId,
        paymentId,
        amount,
      );
      const updated = await Appointment.updateOne(
        { ...pending, razorpayOrderId: orderId },
        {
          $set: {
            status: "CONFIRMED",
            paidAmount: amount / 100,
            paymentStatus:
              amount >= rupeesToPaise(row.amount) ? "PAID" : "PENDING_CASH",
            razorpayPaymentId: payment.id,
            advanceCapturedAt: new Date(payment.created_at * 1000),
            advancePaymentMethod: payment.method === "upi" ? "UPI" : "CARD",
            invoicePending: true,
          },
        },
      );
      const paid = await Appointment.findOne({
        ...filter,
        razorpayOrderId: orderId,
        razorpayPaymentId: payment.id,
      }).select("+advanceCapturedAt +advancePaymentMethod");
      if (!paid) {
        res.sendStatus(409);
        return;
      }
      await ensureInvoice(paid);
      if (updated.modifiedCount) {
        emitPaymentUpdates(paid._id, paid);
        notifyPatient(String(paid.patient), "billing");
      }
      res.json({ success: true, paymentApplied: true });
    } catch (error) {
      res.status(error instanceof AppError ? error.statusCode : 502).json({
        success: false,
        message:
          "Could not confirm the booking advance. Check its status before trying again.",
      });
    }
  };
}

export const mobileRefundStatus: RequestHandler = async (req, res) => {
  try {
    const input = z.object({ invoiceId: visitId }).strict().safeParse(req.body);
    if (!input.success) {
      res.sendStatus(400);
      return;
    }
    const row = await Invoice.findOne({
      _id: input.data.invoiceId,
      patient: req.user!.id,
    }).select("paymentHistory");
    if (!row) {
      res.sendStatus(404);
      return;
    }
    const recent = new Map<string, { amount: number; orderId: string }>();
    for (const payment of row.paymentHistory ?? []) {
      if (
        payment.source === "RAZORPAY" &&
        payment.paymentId &&
        payment.orderId
      ) {
        recent.set(payment.paymentId, {
          amount: payment.amount,
          orderId: payment.orderId,
        });
      }
    }
    const entries = [...recent].slice(-5);
    let totalRefunded = 0;
    if (entries.length) {
      const provider = getRazorpayClient();
      const amounts = await Promise.all(
        entries.map(async ([id, record]) => {
          const payment = await provider.payments.fetch(id);
          const refunded = Number(payment.amount_refunded ?? 0);
          if (
            payment.id !== id ||
            payment.order_id !== record.orderId ||
            payment.currency !== "INR" ||
            Number(payment.amount) !== rupeesToPaise(record.amount) ||
            !Number.isSafeInteger(refunded) ||
            refunded < 0 ||
            refunded > Number(payment.amount)
          ) {
            throw new AppError("Payment could not be matched", 409);
          }
          return refunded;
        }),
      );
      totalRefunded = amounts.reduce((total, amount) => total + amount, 0);
    }
    res.json({
      success: true,
      totalRefunded,
      checked: entries.length,
      truncated: recent.size > entries.length,
    });
  } catch (error) {
    res
      .status(error instanceof AppError ? error.statusCode : 502)
      .json({ success: false, message: "Could not confirm refund status." });
  }
};
