import { z } from "zod";
import { visitId } from "./patient-visits.js";

export const messageInput = z
  .object({ key: z.string().uuid(), text: z.string().trim().min(1).max(1000) })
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
    token: z
      .string()
      .regex(/^Expo(nent)?PushToken\[[\w-]{1,180}\]$/)
      .nullable(),
  })
  .strict();
