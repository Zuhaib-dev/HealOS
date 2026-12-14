import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
  randomUUID,
} from "node:crypto";
import { model, Schema } from "mongoose";
import type { RequestHandler } from "express";
import {
  messageVisits,
  messageInput,
  pushInput,
  visitId,
  visitThread,
} from "@healos/shared";
import {
  Appointment,
  PatientProfile,
  ProfessionalProfile,
  User,
  UserRole,
} from "../models";
import { MobileSession } from "../models/mobile-session.model.js";
import { envConfig } from "../config/env.js";
import { mobileAllowed } from "../services/mobile-session.service.js";
import { logAudit } from "../utils/audit.js";

const schema = new Schema({
  room: { type: String, required: true },
  author: { type: String, required: true },
  key: { type: String, required: true },
  sent: { type: Date, required: true },
  encrypted: { type: Buffer, required: true },
});
schema.index({ room: 1, author: 1, key: 1 }, { unique: true });
schema.index({ room: 1, sent: -1, _id: -1 });
export const VisitMessage = model("VisitMessage", schema);
const digest = (input: string) =>
  createHmac("sha256", envConfig.JWT_REFRESH_SECRET)
    .update(input)
    .digest("hex");
const secret =
  envConfig.MOBILE_MESSAGE_KEY ||
  (envConfig.NODE_ENV === "production"
    ? null
    : digest("development-visit-key"));
function encrypt(text: string, aad: Buffer) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", Buffer.from(secret!, "hex"), iv);
  cipher.setAAD(aad);
  return Buffer.concat([
    iv,
    cipher.update(text, "utf8"),
    cipher.final(),
    cipher.getAuthTag(),
  ]);
}
function decrypt(data: Buffer, aad: Buffer) {
  const cipher = createDecipheriv(
    "aes-256-gcm",
    Buffer.from(secret!, "hex"),
    data.subarray(0, 12),
  );
  cipher.setAAD(aad);
  cipher.setAuthTag(data.subarray(-16));
  return Buffer.concat([
    cipher.update(data.subarray(12, -16)),
    cipher.final(),
  ]).toString();
}

export const thread: RequestHandler = async (req, res) => {
  const user = req.user!;
  const id = String(req.params.id);
  const doctor = user.role === UserRole.DOCTOR;
  const finish = async (status: number, body: unknown = { success: false }) => {
    await logAudit(
      digest("actor:" + user.id),
      "Visit thread " + req.method + " " + status,
      digest("visit:" + id),
      status === 200 ? "info" : "warn",
    );
    res.status(status).json(body);
  };
  try {
    if (!secret) return await finish(503);
    if (!visitId.safeParse(id).success) return await finish(400);
    const visit = await Appointment.findOne({
      _id: id,
      ...(doctor ? { doctor: user.id } : { patient: user.id }),
      status: { $in: ["CONFIRMED", "IN_PROGRESS"] },
      paymentStatus: { $ne: "PENDING_ONLINE" },
    }).select("doctor patient");
    if (
      !visit ||
      !(await PatientProfile.exists({
        user: visit.patient,
        isComplete: true,
      })) ||
      !(await User.exists({
        _id: visit.patient,
        role: UserRole.PATIENT,
        isEmailVerified: true,
      })) ||
      !(await User.exists({ _id: visit.doctor, role: UserRole.DOCTOR })) ||
      !(await ProfessionalProfile.exists({
        user: visit.doctor,
        requestedRole: UserRole.DOCTOR,
        status: "APPROVED",
      }))
    )
      return await finish(404);
    const room = [id, visit.patient, visit.doctor].join("/");
    const author = doctor ? "DOCTOR" : "PATIENT";
    const aad = (row: { author: string; key: string; sent: Date }) =>
      Buffer.from(
        [room, row.author, row.key, row.sent.toISOString()].join("/"),
      );
    if (req.method === "POST") {
      const input = messageInput.safeParse(req.body);
      if (!input.success) return await finish(400);
      const { key, text } = input.data;
      const filter = { room, author, key };
      const sent = new Date();
      const encrypted = encrypt(text, aad({ ...filter, sent }));
      const inserted = await VisitMessage.updateOne(
        filter,
        { $setOnInsert: { sent, encrypted } },
        { upsert: true },
      );
      if (!inserted.upsertedCount) {
        const old = await VisitMessage.findOne(filter);
        if (!old || decrypt(old.encrypted, aad(old)) !== text)
          return await finish(409);
      } else if (doctor && envConfig.MOBILE_PUSH === "on")
        void notify(String(visit.patient)).catch(() => undefined);
    }
    const rows = await VisitMessage.find({ room })
      .sort({ sent: -1, _id: -1 })
      .limit(30);
    await finish(
      200,
      visitThread.parse({
        success: true,
        id,
        key: randomUUID(),
        messages: rows.reverse().map((row) => ({
          author: row.author,
          sent: row.sent.toISOString(),
          text: decrypt(row.encrypted, aad(row)),
        })),
      }),
    );
  } catch {
    await finish(503);
  }
};

export const notifications: RequestHandler = async (req, res) => {
  if (!req.mobileSessionId) {
    res.sendStatus(403);
    return;
  }
  const filter = {
    _id: req.mobileSessionId,
    user: req.user!._id,
    expiresAt: { $gt: new Date() },
  };
  const available = envConfig.MOBILE_PUSH === "on";
  try {
    if (req.method === "PUT") {
      const input = pushInput.safeParse(req.body);
      if (!input.success || (!available && input.data.token)) {
        res.sendStatus(400);
        return;
      }
      const token = input.data.token;
      if (token)
        await MobileSession.updateMany(
          { pushToken: token, _id: { $ne: req.mobileSessionId } },
          { $unset: { pushToken: 1 } },
        );
      await MobileSession.updateOne(
        filter,
        token ? { $set: { pushToken: token } } : { $unset: { pushToken: 1 } },
      );
    }
    const session = await MobileSession.findOne(filter).select("+pushToken");
    if (!session) {
      res.sendStatus(401);
      return;
    }
    res.json({ success: true, available, enabled: Boolean(session.pushToken) });
  } catch {
    res.sendStatus(503);
  }
};
async function notify(patient: string) {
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

export const listMessageVisits: RequestHandler = async (req, res) => {
  if (!secret) {
    res.sendStatus(503);
    return;
  }
  const user = req.user!;
  try {
    if (
      !user.isEmailVerified ||
      !(await PatientProfile.exists({ user: user.id, isComplete: true }))
    ) {
      res.sendStatus(403);
      return;
    }
    const rows = await Appointment.find({
      patient: user.id,
      status: { $in: ["CONFIRMED", "IN_PROGRESS"] },
      paymentStatus: { $ne: "PENDING_ONLINE" },
    })
      .sort({ date: -1, timeSlot: -1 })
      .select("_id doctor date department")
      .limit(20)
      .lean();
    const ids = rows.map((row) => row.doctor);
    const approved = await ProfessionalProfile.find({
      user: { $in: ids },
      requestedRole: UserRole.DOCTOR,
      status: "APPROVED",
    })
      .select("user")
      .lean();
    const doctors = await User.find({
      _id: { $in: approved.map((profile) => profile.user) },
      role: UserRole.DOCTOR,
    })
      .select("name")
      .lean();
    const names = new Map(
      doctors.map((doctor) => [String(doctor._id), doctor.name]),
    );
    const visits = rows.flatMap((row) => {
      const name = names.get(String(row.doctor))?.trim().slice(0, 180);
      return name
        ? [
            {
              id: String(row._id),
              doctor: name,
              date: row.date,
              department: row.department.slice(0, 180),
            },
          ]
        : [];
    });
    await logAudit(
      digest("actor:" + user.id),
      "Visit messaging list 200",
      "self",
    );
    res.json(messageVisits.parse({ success: true, visits }));
  } catch {
    res.sendStatus(503);
  }
};
