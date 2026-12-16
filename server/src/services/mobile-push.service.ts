import { z } from "zod";
import { patientChanged } from "../socket";
import { User, UserRole } from "../models/index.js";
import { MobileSession, PushReceipt } from "../models/mobile-session.model.js";
import { mobileAllowed } from "./mobile-session.service.js";
import { envConfig } from "../config/env.js";

const status = z.object({
  status: z.enum(["ok", "error"]),
  id: z.string().min(1).max(128).optional(),
  details: z.object({ error: z.string().optional() }).optional(),
});

async function expo(path: "send" | "getReceipts", body: unknown) {
  const token = envConfig.EXPO_ACCESS_TOKEN;
  const response = await fetch("https://exp.host/--/api/v2/push/" + path, {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(5000),
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: "Bearer " + token } : {}),
    },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw Error("Notification service unavailable");
  return z.object({ data: z.unknown() }).parse(await response.json()).data;
}

export function notifyPatient(patient: string) {
  patientChanged(patient);
  if (envConfig.MOBILE_PUSH === "on")
    void sendPatientAlert(patient).catch(() =>
      console.warn("Mobile notification delivery unavailable"),
    );
}

async function disable(session: unknown, registration: string) {
  await MobileSession.updateOne(
    { _id: session, pushRegistration: registration },
    { $unset: { pushToken: 1, pushRegistration: 1 } },
  );
}

export async function sendPatientAlert(patient: string) {
  if (envConfig.MOBILE_PUSH !== "on" || !mobileAllowed(patient)) return;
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
    .select("+pushToken +pushRegistration")
    .limit(10);
  if (!sessions.length) return;
  const tickets = z
    .array(status)
    .length(sessions.length)
    .parse(
      await expo(
        "send",
        sessions.map((s) => ({
          to: s.pushToken,
          body: "Open HealOS to check for updates.",
          ttl: 900,
          channelId: "updates",
        })),
      ),
    );
  await Promise.all(
    tickets.map(async (ticket, i) => {
      const session = sessions[i]!;
      const registration = session.pushRegistration;
      if (!registration) return;
      if (ticket.status === "ok" && ticket.id) {
        await PushReceipt.create({
          _id: ticket.id,
          session: session._id,
          registration,
          due: new Date(Date.now() + 15 * 60000),
          expiresAt: new Date(Date.now() + 86400000),
        });
      } else if (ticket.details?.error === "DeviceNotRegistered")
        await disable(session._id, registration);
      else console.warn("Mobile notification ticket rejected");
    }),
  );
}

export async function checkPushReceipts() {
  if (envConfig.MOBILE_PUSH !== "on") return;
  const rows = await PushReceipt.find({
    due: { $lte: new Date() },
    expiresAt: { $gt: new Date() },
  })
    .sort({ due: 1 })
    .limit(300)
    .lean();
  if (!rows.length) return;
  const ids = rows.map((r) => r._id);
  // Leave unconfirmed tickets for a later poll, even if the provider is down.
  await PushReceipt.updateMany(
    { _id: { $in: ids } },
    { $set: { due: new Date(Date.now() + 5 * 60000) } },
  );
  const data = z.record(status).parse(await expo("getReceipts", { ids }));
  const finished: string[] = [];
  for (const row of rows) {
    const result = data[row._id];
    if (!result) continue;
    if (result.status === "error") {
      if (result.details?.error === "DeviceNotRegistered")
        await disable(row.session, row.registration);
      else console.warn("Mobile notification delivery rejected");
    }
    finished.push(row._id);
  }
  await PushReceipt.deleteMany({ _id: { $in: finished } });
}
export function startPushReceiptChecks() {
  if (envConfig.MOBILE_PUSH !== "on") return;
  let checking = false;
  setInterval(async () => {
    if (checking) return;
    checking = true;
    try {
      await checkPushReceipts();
    } catch {
      console.warn("Mobile notification receipt check unavailable");
    } finally {
      checking = false;
    }
  }, 60000).unref();
}
