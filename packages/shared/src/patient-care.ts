import { z } from "zod";
import { visitId } from "./patient-visits.js";

export const messageInput = z
  .object({
    key: z.string().uuid(),
    text: z.string().trim().min(1).max(1000),
    reportId: visitId.optional(),
  })
  .strict();
export const visitThread = z
  .object({
    success: z.literal(true),
    id: visitId,
    key: z.string().uuid(),
    messages: z
      .array(
        z
          .object({
            author: z.enum(["DOCTOR", "PATIENT"]),
            sent: z.string().datetime(),
            text: messageInput.shape.text,
            reportId: visitId.optional(),
            photoKey: z.string().uuid().optional(),
          })
          .strict(),
      )
      .max(30),
  })
  .strict();
export type VisitThread = z.infer<typeof visitThread>;
export const changeInput = z.discriminatedUnion("action", [
  z.object({ action: z.literal("MOVE"), date: z.string().date() }).strict(),
  z.object({ action: z.literal("CANCEL") }).strict(),
  z.object({ action: z.literal("WITHDRAW"), key: z.string().uuid() }).strict(),
]);
export type ChangeInput = z.infer<typeof changeInput>;
export const changeResponse = z
  .object({
    success: z.literal(true),
    id: visitId,
    request: z
      .object({
        key: z.string().uuid(),
        date: z.string().date().optional(),
        state: z.enum(["WAITING", "DECLINED"]),
      })
      .strict()
      .nullable(),
  })
  .strict();
export type ChangeResponse = z.infer<typeof changeResponse>;
export const notificationSettings = z
  .object({
    success: z.literal(true),
    enabled: z.boolean(),
    available: z.boolean(),
  })
  .strict();
export const pushInput = z
  .object({
    audible: z.literal(true).optional(),
    token: z
      .string()
      .regex(/^Expo(nent)?PushToken\[[\w-]{1,180}\]$/)
      .nullable(),
  })
  .strict();

export const checkoutAvailability = z
  .object({
    success: z.literal(true),
    available: z.boolean(),
    mode: z.literal("live").optional(),
  })
  .strict();
export const checkoutCallback = z.object({
  razorpay_order_id: z.string().regex(/^order_[A-Za-z0-9]+$/),
  razorpay_payment_id: z.string().regex(/^pay_[A-Za-z0-9]+$/),
  razorpay_signature: z.string().regex(/^[a-f0-9]{64}$/),
});
export const nativeOrder = z
  .object({
    success: z.literal(true),
    paymentApplied: z.boolean().optional(),
    paymentPending: z.literal(true).optional(),
    keyId: z
      .string()
      .regex(/^rzp_(?:test|live)_[A-Za-z0-9]+$/)
      .optional(),
    order: z
      .object({
        id: checkoutCallback.shape.razorpay_order_id,
        currency: z.literal("INR"),
        amount: z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER),
        status: z.enum(["created", "attempted"]),
      })
      .optional(),
  })
  .refine(
    (value) =>
      Boolean(value.order && value.keyId) ||
      value.paymentApplied === true ||
      value.paymentPending === true,
  );

export const messageVisits = z
  .object({
    success: z.literal(true),
    visits: z
      .array(
        z
          .object({
            id: visitId,
            doctor: z.string().min(1).max(180),
            unread: z.boolean().optional(),
            date: z.string().date(),
            department: z.string().min(1).max(180),
          })
          .strict(),
      )
      .max(20),
  })
  .strict();

export const callAccess = z
  .object({
    success: z.literal(true),
    ticket: z.string().min(1).max(2048),
    iceServers: z
      .array(
        z
          .object({
            urls: z.string().min(1).max(256),
            username: z.string().max(128).optional(),
            credential: z.string().max(128).optional(),
          })
          .strict(),
      )
      .max(2),
  })
  .strict();

export const refundSummary = z
  .object({
    success: z.literal(true),
    totalRefunded: z.number().int().nonnegative(),
    checked: z.number().int().min(0).max(5),
    truncated: z.boolean(),
  })
  .strict();

export const photoPreview = z
  .object({
    success: z.literal(true),
    jpeg: z
      .string()
      .max(700000)
      .regex(/^\/9j\/[A-Za-z0-9+/]+=*$/),
  })
  .strict();

export const alertKind = z.enum([
  "update",
  "message",
  "report",
  "billing",
  "confirmed",
  "cancelled",
  "visit",
  "reminder",
  "announcement",
  "offer",
  "medicine",
]);
export type AlertKind = z.infer<typeof alertKind>;
export const patientInbox = z.object({
  success: z.literal(true),
  offers: z.boolean(),
  quiet: z.boolean(),
  items: z
    .array(
      z.object({
        id: visitId,
        kind: alertKind,
        title: z.string(),
        body: z.string(),
        discount: z.number().int().positive().optional(),
        validUntil: z.string().datetime().optional(),
        read: z.boolean(),
        at: z.string().datetime(),
      }),
    )
    .max(50),
});
export const inboxChange = z.union([
  z.object({ audible: z.literal(true) }).strict(),
  z.object({ quiet: z.boolean() }).strict(),
  z.object({ read: z.union([visitId, z.literal("all")]) }).strict(),
  z.object({ offers: z.boolean() }).strict(),
]);
