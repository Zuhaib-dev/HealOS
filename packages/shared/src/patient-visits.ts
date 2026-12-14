import { z } from "zod";

export const visitId = z.string().regex(/^[a-f0-9]{24}$/);
export const visitPageSize = 10;
export const visitQuery = z
  .object({
    view: z.enum(["upcoming", "history"]).default("upcoming"),
    cursor: visitId.optional(),
  })
  .strict();

const clock = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/);
const visit = z.object({
  id: visitId,
  department: z.string().trim().min(1).max(180),
  doctorName: z.string().trim().min(1).max(180).nullable(),
  date: z.string().date(),
  timeSlot: clock,
  slotEndTime: clock.optional(),
  arrivalTime: clock.optional(),
  type: z.enum(["IN_PERSON", "TELECONSULT", "EMERGENCY"]),
  status: z.enum([
    "PENDING",
    "CONFIRMED",
    "IN_PROGRESS",
    "COMPLETED",
    "CANCELLED",
  ]),
});

const envelope = z.object({
  success: z.literal(true),
  timeZone: z.literal("Asia/Kolkata"),
});
export const nextVisitResponse = envelope.extend({ visit: visit.nullable() });
export const visitPageResponse = envelope.extend({
  visits: z.array(visit).max(visitPageSize),
  nextCursor: visitId.nullable(),
});
export const visitDetailResponse = envelope.extend({
  visit: visit.extend({
    nativeVideo: z.literal(true).optional(),
    canRequestChange: z.boolean().optional(),
    changeState: z.enum(["WAITING", "DECLINED"]).optional(),
    cancellation: z.enum(["RECEPTION", "PORTAL"]).optional(),
    queueNumber: z.number().int().positive().optional(),
  }),
});
export type Visit = z.infer<typeof visit>;
export type VisitDetail = z.infer<typeof visitDetailResponse>["visit"];
export type VisitPage = z.infer<typeof visitPageResponse>;
export type VisitView = z.infer<typeof visitQuery>["view"];
