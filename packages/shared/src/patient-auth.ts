import { z } from "zod";
import { passwordSchema } from "./validators/index.js";

export const patientEmail = z.string().trim().max(254).email().toLowerCase();
export const patientLogin = z.object({
  email: patientEmail,
  password: z.string().min(1).max(1024),
});
export const patientVerification = z.object({
  email: patientEmail,
  otp: z.string().regex(/^\d{6}$/),
});
// bcrypt processes at most 72 bytes. Count UTF-8 bytes on native and server.
export const patientPassword = passwordSchema.refine(
  (s) => new TextEncoder().encode(s).length <= 72,
  "Password must be at most 72 bytes",
);
export const patientRegistration = patientLogin.extend({
  name: z.string().trim().min(2).max(100),
  password: patientPassword,
});
export const patientRecovery = patientVerification.extend({
  password: patientPassword,
});
export const patientOnboarding = z
  .object({
    dob: z
      .string()
      .date()
      .refine((date) => date <= new Date().toISOString().slice(0, 10)),
    gender: z.enum(["MALE", "FEMALE", "OTHER"]).optional(),
    emergencyContactName: z.string().trim().min(1).max(100).optional(),
    emergencyPhone: z
      .string()
      .trim()
      .regex(/^\+?[0-9]{7,15}$/)
      .optional(),
  })
  .strict()
  .refine(
    (data) =>
      Boolean(data.emergencyContactName) === Boolean(data.emergencyPhone),
  );

export const mobileIdentity = z.object({
  id: z.string().min(1),
  role: z.enum(["USER", "PATIENT"]),
  isEmailVerified: z.literal(true),
  profileComplete: z.boolean(),
});
export const mobileMe = z.object({
  success: z.literal(true),
  user: mobileIdentity,
});
export const mobileSession = mobileMe.extend({
  token: z.string().min(1),
  refreshToken: z.string().min(1),
  expiresIn: z.number().int().positive(),
});
export type MobileIdentity = z.infer<typeof mobileIdentity>;
export type MobileSession = z.infer<typeof mobileSession>;
export type PatientOnboarding = z.infer<typeof patientOnboarding>;
