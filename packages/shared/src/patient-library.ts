import { z } from "zod";
import { visitId } from "./patient-visits.js";

export const libraryKind = z.enum([
  "consultations",
  "medications",
  "reports",
  "bills",
]);
export type LibraryKind = z.infer<typeof libraryKind>;
export const libraryQuery = z.object({ cursor: visitId.optional() }).strict();
export const reportSearch = libraryQuery.extend({
  title: z.string().trim().min(1).max(80),
});
export const libraryLimit = 10;
const identity = { id: visitId, date: z.string().date() };
const summary = z.object({ ...identity, title: z.string() }).strict();
export const libraryPage = z
  .object({
    success: z.literal(true),
    kind: libraryKind,
    items: z.array(summary).max(libraryLimit),
    nextCursor: visitId.nullable(),
    billing: z
      .object({
        outstanding: z.number().int(),
        insured: z.number().int(),
        paidThisYear: z.number().int(),
        dueCount: z.number().int(),
      })
      .strict()
      .optional(),
  })
  .strict();
export type LibrarySummary = z.infer<typeof summary>;
const text = z.string().nullish();
const money = z.number().int().safe();
const medicines = z.array(
  z
    .object({
      id: visitId.optional(),
      name: z.string(),
      dosage: z.string(),
      route: text,
      frequency: z.string(),
      duration: z.string(),
      instructions: text,
    })
    .strict(),
);
export const libraryDetail = z.discriminatedUnion("kind", [
  z
    .object({
      success: z.literal(true),
      ...identity,
      kind: z.literal("consultations"),
      diagnosis: text,
      chiefComplaint: text,
      clinician: text,
      medicines: medicines.optional(),
      tests: z
        .array(z.object({ name: z.string(), type: text, notes: text }).strict())
        .optional(),
      advice: text,
      followUp: z.string().date().nullable(),
    })
    .strict(),
  z
    .object({
      success: z.literal(true),
      ...identity,
      kind: z.literal("medications"),
      prescriber: text,
      medicines: medicines,
    })
    .strict(),
  z
    .object({
      success: z.literal(true),
      ...identity,
      kind: z.literal("reports"),
      title: z.string(),
      findings: text,
      uploaded: z.boolean().optional(),
      results: z.array(
        z
          .object({
            analyteName: z.string(),
            value: z.string(),
            unit: text,
            flag: text,
            referenceLow: z.number().nullish(),
            referenceHigh: z.number().nullish(),
          })
          .strict(),
      ),
      preview: z.boolean(),
    })
    .strict(),
  z
    .object({
      success: z.literal(true),
      ...identity,
      kind: z.literal("bills"),
      status: z.enum(["PAID", "PENDING", "PARTIAL", "CANCELLED"]),
      total: money,
      paid: money,
      insurance: money,
      due: money,
      payments: z
        .array(
          z
            .object({
              amount: money,
              method: z.enum(["CASH", "CARD", "UPI", "INSURANCE"]),
              paidAt: z.string().datetime(),
            })
            .strict(),
        )
        .max(20)
        .optional(),
      items: z.array(
        z.object({ description: z.string(), amount: money }).strict(),
      ),
    })
    .strict(),
]);
export type LibraryDetail = z.infer<typeof libraryDetail>;
export const libraryPreview = z
  .object({
    success: z.literal(true),
    id: visitId,
    page: z.number().int().min(1).max(50).optional(),
    pageCount: z.number().int().min(1).max(50).optional(),
    jpeg: z
      .string()
      .max(1400000)
      .regex(/^\/9j\/[A-Za-z0-9+/]+=*$/),
  })
  .strict();
