import { Alert, copy } from "./alert-inbox.js";
import { alertKind, type AlertKind } from "@healos/shared";
import { Appointment } from "../models/appointment.model.js";
import { Notification } from "../models/notification.model.js";
import {
  getClinicDateKey,
  getClinicMinutesOfDay,
} from "../utils/clinic-date.js";
import { z } from "zod";
import { patientChanged } from "../socket";
import { User, UserRole } from "../models/index.js";
import {
  MobileSession,
  PushReceipt,
  DeliveryRetry,
} from "../models/mobile-session.model.js";
import { mobileAllowed } from "./mobile-session.service.js";
import { envConfig } from "../config/env.js";

const status = z.object({
  status: z.enum(["ok", "error"]),
  id: z.string().min(1).max(128).optional(),
  details: z.object({ error: z.string().optional() }).optional(),
});

class TemporaryOutage extends Error {}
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
  if (response.status === 429 || response.status >= 500)
    throw new TemporaryOutage();
  if (!response.ok) throw Error("Notification service unavailable");
  return z.object({ data: z.unknown() }).parse(await response.json()).data;
}

export function notifyPatient(patient: string, kind: AlertKind = "update") {
  patientChanged(patient);
  if (envConfig.MOBILE_PUSH === "on")
    void deliver(patient, kind).catch(() =>
      console.warn("Mobile notification delivery unavailable"),
    );
}

async function disable(session: unknown, registration: string) {
  await MobileSession.updateOne(
    { _id: session, pushRegistration: registration },
    { $unset: { pushToken: 1, pushRegistration: 1 } },
  );
}

export async function sendPatientAlert(
  patient: string,
  kind: AlertKind = "update",
  retry?: { registration: string; attempt: number; expiresAt: Date },
) {
  if (envConfig.MOBILE_PUSH !== "on" || !mobileAllowed(patient)) return;
  const user = await User.findOne({
    _id: patient,
    role: UserRole.PATIENT,
    isEmailVerified: true,
  }).select("tokenVersion");
  if (!user) return;
  const minutes = getClinicMinutesOfDay();
  const sessions = await MobileSession.find({
    ...(retry ? { pushRegistration: retry.registration } : {}),
    user: patient,
    role: UserRole.PATIENT,
    tokenVersion: user.tokenVersion ?? 0,
    expiresAt: { $gt: new Date() },
    pushToken: { $exists: true },
    ...(minutes >= 1320 || minutes < 420 ? { quiet: { $ne: true } } : {}),
    ...(kind === "offer" ? { offers: true } : {}),
  })
    .select("+pushToken +pushRegistration")
    .limit(10);
  if (!sessions.length) return;
  const expiresAt = retry?.expiresAt ?? new Date(Date.now() + 900000);
  const attempt = retry?.attempt ?? 0;
  async function defer(session: (typeof sessions)[number]) {
    if (
      !session.pushRegistration ||
      attempt >= 3 ||
      expiresAt.getTime() <= Date.now()
    ) {
      console.warn("Push retry limit reached");
      return;
    }
    await DeliveryRetry.create({
      session: session._id,
      registration: session.pushRegistration,
      kind,
      expiresAt,
      attempt: attempt + 1,
      due: new Date(Date.now() + 60000 * 2 ** attempt),
    });
  }
  let tickets: z.infer<typeof status>[];
  try {
    tickets = z
      .array(status)
      .length(sessions.length)
      .parse(
        await expo(
          "send",
          sessions.map((s) => ({
            to: s.pushToken,
            title: copy[kind][0],
            body: copy[kind][1],
            sound: "default",
            data: { kind },
            ttl: retry
              ? Math.max(
                  1,
                  Math.ceil((expiresAt.getTime() - Date.now()) / 1000),
                )
              : 900,
            channelId: s.audible ? "care-v2" : "updates",
          })),
        ),
      );
  } catch (error) {
    // Do not replay uncertain timeouts where Expo may already have accepted the request.
    if (!(error instanceof TemporaryOutage)) throw error;
    await Promise.all(sessions.map(defer));
    return;
  }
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
      else if (ticket.details?.error === "MessageRateExceeded")
        await defer(session);
      else if (ticket.status === "error")
        console.warn("Mobile notification ticket rejected");
    }),
  );
}

export async function retryDeliveries() {
  if (envConfig.MOBILE_PUSH !== "on") return;
  const now = new Date();
  for (let i = 0; i < 50; i++) {
    const job = await DeliveryRetry.findOneAndUpdate(
      { due: { $lte: now }, expiresAt: { $gt: now } },
      { $set: { due: new Date(Date.now() + 120000) } },
      { sort: { due: 1 } },
    ).lean();
    if (!job) break;
    const session = await MobileSession.findOne({
      _id: job.session,
      pushRegistration: job.registration,
      expiresAt: { $gt: new Date() },
    }).select("user");
    if (session)
      await sendPatientAlert(
        String(session.user),
        alertKind.parse(job.kind),
        job,
      ).catch(() => console.warn("Mobile retry delivery unconfirmed"));
    await DeliveryRetry.deleteOne({ _id: job._id });
  }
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
      await Promise.allSettled([
        checkPushReceipts(),
        dispatchDue(),
        retryDeliveries(),
      ]).then((results) => {
        if (results.some((r) => r.status === "rejected")) throw Error();
      });
    } catch {
      console.warn("Mobile notification receipt check unavailable");
    } finally {
      checking = false;
    }
  }, 60000).unref();
}

async function deliver(
  patient: string,
  kind: AlertKind,
  key?: string,
  notice?: {
    title: string;
    message: string;
    discount?: number;
    publishAt?: Date;
  },
) {
  if (!mobileAllowed(patient)) return;
  try {
    await Alert.create({
      user: patient,
      kind,
      key,
      title: notice?.title,
      body: notice?.message,
      ...(kind === "offer" && notice?.discount && notice.publishAt
        ? {
            discount: notice.discount,
            validUntil: new Date(notice.publishAt.getTime() + 7 * 86400000),
          }
        : {}),
    });
  } catch (error) {
    if (key && (error as { code?: number }).code === 11000) return;
    throw error;
  }
  await sendPatientAlert(patient, kind);
}

export async function dispatchDue(now = new Date()) {
  if (envConfig.MOBILE_PUSH !== "on") return;
  const slots = new Map<string, string[]>();
  for (let minute = 56; minute <= 60; minute++) {
    const when = new Date(now.getTime() + minute * 60000);
    const day = getClinicDateKey(when),
      m = getClinicMinutesOfDay(when);
    const slot = [Math.floor(m / 60), m % 60]
      .map((n) => String(n).padStart(2, "0"))
      .join(":");
    slots.set(day, [...(slots.get(day) ?? []), slot]);
  }
  const visits = Appointment.find({
    status: "CONFIRMED",
    $or: [...slots].map(([date, times]) => ({
      date,
      timeSlot: { $in: times },
    })),
  })
    .select("patient date timeSlot")
    .lean()
    .cursor();
  for await (const visit of visits) {
    await deliver(
      String(visit.patient),
      "reminder",
      ["visit", visit._id, visit.date, visit.timeSlot].join(":"),
    ).catch(() => console.warn("Visit reminder failed"));
  }
  const notices = await Notification.find({
    pending: true,
    publishAt: { $lte: now },
  })
    .sort({ publishAt: 1 })
    .limit(10)
    .lean();
  for (const notice of notices) {
    if (notice.targetGroup === "SPECIFIC" && !notice.recipient) continue;
    if (notice.targetGroup === "DOCTORS") continue;
    const recipients = MobileSession.find({
      role: UserRole.PATIENT,
      expiresAt: { $gt: now },
      pushToken: { $exists: true },
      ...(notice.offer ? { offers: true } : {}),
      ...(notice.recipient ? { user: notice.recipient } : {}),
    })
      .select("user")
      .lean()
      .cursor();
    await recipients.eachAsync(
      async (session) => {
        const user = String(session.user);
        await deliver(
          user,
          notice.offer ? "offer" : "announcement",
          "broadcast:" + notice._id + ":" + user,
          notice,
        );
      },
      { parallel: 5 },
    );
    await Notification.updateOne(
      { _id: notice._id },
      { $set: { pending: false } },
    );
  }
}
