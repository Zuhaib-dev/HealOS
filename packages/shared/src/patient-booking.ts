import { z } from "zod";
import { visitId } from "./patient-visits.js";
import { patientOnboarding } from "./patient-auth.js";

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const fee = z.number().finite().nonnegative();
export const bookingKey = z.string().uuid();
export const mobileBooking = z
  .object({
    doctorId: visitId,
    date: z.string().date(),
    reason: z.string().trim().min(3).max(300),
    expectedSlot: time,
    expectedFee: fee,
    coupon: visitId.optional(),
    online: z
      .object({
        type: z.enum(["IN_PERSON", "TELECONSULT"]),
        advance: fee.positive(),
      })
      .strict()
      .optional(),
  })
  .strict();
export type BookingInput = z.infer<typeof mobileBooking>;
export const directory = z.object({
  success: z.literal(true),
  today: z.string().date(),
  doctors: z.array(
    z.object({
      _id: visitId,
      name: z.string(),
      specialization: z.string(),
      consultationFee: fee,
    }),
  ),
});
export type Directory = z.infer<typeof directory>;
export const availabilityResponse = z.discriminatedUnion("available", [
  z.object({ success: z.literal(true), available: z.literal(false) }),
  z.object({
    success: z.literal(true),
    available: z.literal(true),
    nextSlot: time,
    consultationFee: fee,
    advance: fee.optional(),
    slotsRemaining: z.number().int().positive(),
    key: bookingKey,
  }),
]);
export type Offer = z.infer<typeof availabilityResponse>;
export const bookingReceipt = z.object({
  success: z.literal(true),
  appointment: z.object({
    id: visitId,
    date: z.string().date(),
    timeSlot: time,
    arrivalTime: time,
    amount: fee,
    paymentPending: z.boolean().optional(),
  }),
});
export const profileResponse = z.object({
  success: z.literal(true),
  profile: z.object({
    dob: z.string().optional(),
    emergencyPhone: z.string().optional(),
    emergencyContactName: z.string().optional(),
    version: z.string().datetime(),
  }),
});
export type EditableProfile = z.infer<typeof profileResponse>["profile"];
export const profileEdit = z
  .object({ version: z.string().datetime(), details: patientOnboarding })
  .strict();

export const pendingAdvance = z
  .object({
    success: z.literal(true),
    hold: z
      .object({
        id: visitId,
        date: z.string().date(),
        timeSlot: time,
        advance: fee.positive(),
        type: z.enum(["IN_PERSON", "TELECONSULT"]),
      })
      .strict()
      .nullable(),
  })
  .strict();
