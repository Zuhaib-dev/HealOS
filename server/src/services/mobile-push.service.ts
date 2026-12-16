import { patientChanged } from "../socket";
import { User, UserRole } from "../models/index.js";
import { MobileSession } from "../models/mobile-session.model.js";
import { mobileAllowed } from "./mobile-session.service.js";
import { envConfig } from "../config/env.js";

export function notifyPatient(patient: string) {
  patientChanged(patient);
  if (envConfig.MOBILE_PUSH === "on") void send(patient).catch(() => undefined);
}
async function send(patient: string) {
  if (!mobileAllowed(patient)) return;
  const user = await User.findOne({
    _id: patient,
    role: UserRole.PATIENT,
    isEmailVerified: true,
  }).select("tokenVersion");
  if (!user) return;
  const sessions = await MobileSession.find({
    user: patient,
    role: UserRole.PATIENT,
    tokenVersion: user.tokenVersion ?? 0,
    expiresAt: { $gt: new Date() },
    pushToken: { $exists: true },
  })
    .select("+pushToken")
    .limit(10);
  if (!sessions.length) return;
  await fetch("https://exp.host/--/api/v2/push/send", {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(5000),
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(
      sessions.map((s) => ({
        to: s.pushToken,
        body: "Open HealOS to check for updates.",
        ttl: 900,
      })),
    ),
  });
}
