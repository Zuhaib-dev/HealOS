import { z } from "zod";
import { visitId } from "./patient-visits.js";
export const noticeList = z
  .object({
    success: z.literal(true),
    notices: z
      .array(z.object({ id: visitId, date: z.string().date() }).strict())
      .max(10),
  })
  .strict();
export const noticeDetail = z
  .object({
    success: z.literal(true),
    id: visitId,
    title: z.string().min(1).max(180),
    message: z.string().min(1).max(4000),
  })
  .strict();
