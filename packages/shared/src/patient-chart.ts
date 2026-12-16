import { z } from "zod";
import { patientOnboarding } from "./patient-auth.js";
import { visitId } from "./patient-visits.js";

export const bloodGroups = [
  "A+",
  "A-",
  "B+",
  "B-",
  "O+",
  "O-",
  "AB+",
  "AB-",
] as const;
const attributes = z.object({
  gender: z.enum(["MALE", "FEMALE", "OTHER"]).optional(),
  bloodGroup: z.enum(bloodGroups).optional(),
  height: z.number().positive().finite().optional(),
  heightUnit: z.enum(["cm", "ft"]).optional(),
  weight: z.number().positive().finite().optional(),
  address: z.string().optional(),
  bio: z.string().optional(),
  medicalHistory: z.string().optional(),
  allergies: z.array(z.string()).optional(),
});
export const chartResponse = z.object({
  success: z.literal(true),
  profile: attributes.extend({
    name: z.string(),
    email: z.string(),
    phone: z.string().optional(),
    dob: z.string().optional(),
    emergencyPhone: z.string().optional(),
    emergencyContactName: z.string().optional(),
    version: z.string().datetime(),
  }),
});
export type Chart = z.infer<typeof chartResponse>["profile"];
export const chartInput = attributes
  .extend({
    dob: z.string(),
    emergencyPhone: z.string().optional(),
    emergencyContactName: z.string().optional(),
    address: z.string().trim().max(500),
    bio: z.string().trim().max(1000),
    medicalHistory: z.string().trim().max(4000),
    allergies: z.array(z.string().trim().min(1).max(120)).max(50),
    weight: z.number().positive().max(750).nullable(),
    height: z.number().positive().nullable(),
    heightUnit: z.enum(["cm", "ft"]),
    bloodGroup: z.enum(bloodGroups).nullable(),
    gender: z.enum(["MALE", "FEMALE", "OTHER"]).nullable(),
  })
  .strict()
  .superRefine((profile, ctx) => {
    const { dob, emergencyContactName, emergencyPhone } = profile;
    const result = patientOnboarding.safeParse({
      dob,
      emergencyContactName,
      emergencyPhone,
    });
    if (!result.success)
      ctx.addIssue({
        code: "custom",
        message:
          "Check your birth date and enter both emergency contact fields or clear both.",
      });
    if (
      profile.height &&
      profile.height > (profile.heightUnit === "ft" ? 10 : 305)
    )
      ctx.addIssue({ code: "custom", message: "Check your height and unit." });
  });
export const chartChange = z
  .object({ version: z.string().datetime(), details: chartInput })
  .strict();
export const healthOverview = z.object({
  success: z.literal(true),
  name: z.string(),
  vitals: z.array(
    z.object({
      createdAt: z.string().datetime(),
      heartRate: z.number().nullish(),
      bloodPressure: z.string().nullish(),
      spo2: z.number().nullish(),
      temperature: z.number().nullish(),
      weight: z.number().nullish(),
      height: z.number().nullish(),
      respiratoryRate: z.number().nullish(),
    }),
  ),
  tests: z.array(
    z.object({
      id: visitId,
      title: z.string(),
      date: z.string().date(),
      status: z.string(),
    }),
  ),
  followUps: z.array(z.object({ date: z.string().date(), doctor: z.string() })),
});
export type Overview = z.infer<typeof healthOverview>;
export const reportUpload = z
  .object({ title: z.string().trim().min(2).max(100) })
  .strict();
export const reportSaved = z
  .object({ success: z.literal(true), id: visitId })
  .strict();
export const reportFile = z
  .object({
    success: z.literal(true),
    id: visitId,
    mime: z.enum(["image/jpeg", "image/png", "application/pdf"]),
    data: z
      .string()
      .min(8)
      .max(11200000)
      .regex(/^[a-zA-Z0-9+/]+=*$/),
  })
  .strict();
export const aiQuestion = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("report"),
      reportId: visitId,
      previous: z
        .object({ question: z.string().max(500), reply: z.string().max(4000) })
        .strict()
        .optional(),
      question: z.string().trim().min(1).max(500).optional(),
      consent: z.literal(true),
    })
    .strict(),
  z.object({ kind: z.literal("vitals"), consent: z.literal(true) }).strict(),
  z
    .object({
      kind: z.literal("bio"),
      keywords: z.string().trim().min(2).max(600),
      consent: z.literal(true),
    })
    .strict(),
]);
export type AIQuestion = z.infer<typeof aiQuestion>;
export const aiAnswer = z
  .object({
    success: z.literal(true),
    text: z.string().trim().min(1).max(16000),
  })
  .strict();

export const doseChange = z
  .object({
    prescription: visitId,
    medicine: visitId,
    date: z.string().date(),
    taken: z.boolean(),
  })
  .strict();
export const doseList = z
  .object({
    success: z.literal(true),
    date: z.string().date(),
    taken: z.array(visitId),
  })
  .strict();
