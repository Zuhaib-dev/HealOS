import jwt from "jsonwebtoken";
import { createHmac, randomInt } from "crypto";
import { UserRole, OTP } from "../models";
import { envConfig } from "../config/env";
import { sendOtpEmail } from "../utils/mailer";

export const normalizeUserRole = (role: string): UserRole => {
  if (!role) return UserRole.USER;
  const upperRole = role.toUpperCase();
  if (upperRole === "PATIENT" || role === "patient") return UserRole.PATIENT;
  if (Object.values(UserRole).includes(upperRole as UserRole)) {
    return upperRole as UserRole;
  }
  return UserRole.USER;
};

export const generateToken = (
  userId: string,
  role: UserRole,
  tokenVersion: number = 0,
): string => {
  return jwt.sign(
    { userId, role: normalizeUserRole(role), tokenVersion },
    envConfig.JWT_SECRET,
    {
      expiresIn: envConfig.JWT_EXPIRES_IN as any,
    },
  );
};

export const generate6DigitOtp = (): string => {
  return randomInt(100000, 1000000).toString();
};

type Purpose = "email_verification" | "password_reset";
function otpDigest(email: string, purpose: Purpose, code: string) {
  return createHmac("sha256", envConfig.JWT_REFRESH_SECRET)
    .update(JSON.stringify([email, purpose, code]))
    .digest("hex");
}

export async function issueOtp(email: string, purpose: Purpose) {
  const code = generate6DigitOtp();
  const otp = otpDigest(email, purpose, code);
  // Deterministic slot keeps concurrent resends to one active code per purpose.
  const _id = otpDigest(email, purpose, "slot").slice(0, 24);
  await OTP.updateOne(
    { _id },
    { $set: { email, otp, purpose, createdAt: new Date() } },
    { upsert: true },
  );
  if (await sendOtpEmail(email, code, purpose)) return { success: true };
  await OTP.deleteOne({ _id, otp });
  return {
    success: false,
    message: "We couldn't send the code right now. Please try again later.",
  };
}

export function consumeOtp(email: string, code: string, purpose: Purpose) {
  return OTP.findOneAndDelete({
    email,
    purpose,
    otp: otpDigest(email, purpose, code),
    createdAt: { $gt: new Date(Date.now() - 600_000) },
  });
}
