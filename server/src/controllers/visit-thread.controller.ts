import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
  randomUUID,
} from "node:crypto";
import sharp from "sharp";
import { z } from "zod";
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
  DiagnosticReport,
  PatientProfile,
  ProfessionalProfile,
  User,
  UserRole,
} from "../models";
import { MobileSession } from "../models/mobile-session.model.js";
import { envConfig } from "../config/env.js";
import { notifyPatient } from "../services/mobile-push.service.js";
import { logAudit } from "../utils/audit.js";

const schema = new Schema({
  room: { type: String, required: true },
  author: { type: String, required: true },
  key: { type: String, required: true },
  sent: { type: Date, required: true },
  encrypted: { type: Buffer, required: true },
  reportId: { type: String },
  encryptedPhoto: { type: Buffer, select: false },
  photoDigest: { type: String },
});
schema.index({ room: 1, author: 1, key: 1 }, { unique: true });
schema.index({ room: 1, sent: -1, _id: -1 });
schema.index({ room: 1, author: 1, sent: -1 });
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

let processingPhotos = 0;
async function sanitizePhoto(data: Buffer) {
  if (processingPhotos >= 2) return null;
  if (!(
    data.subarray(0, 3).toString("hex") === "ffd8ff" ||
    data.subarray(0, 8).toString("hex") === "89504e470d0a1a0a"
  ))
    return null;
  processingPhotos++;
  try {
    const image = await sharp(data, {
      limitInputPixels: 16_000_000,
      failOn: "warning",
    })
      .autoOrient()
      .resize(1280, 1280, { fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 78 })
      .toBuffer();
    return image.length <= 512 * 1024 ? image.toString("base64") : null;
  } catch {
    return null;
  } finally {
    processingPhotos--;
  }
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
    const aad = (row: {
      author: string;
      key: string;
      sent: Date;
      reportId?: string | null;
    }) =>
      Buffer.from(
        [
          room,
          row.author,
          row.key,
          row.sent.toISOString(),
          ...(row.reportId ? [row.reportId] : []),
        ].join("/"),
      );
    if (req.params.photoKey) {
      const input = messageInput.shape.key.safeParse(req.params.photoKey);
      if (!input.success) return await finish(404);
      const photo = await VisitMessage.findOne({
        room,
        author: "PATIENT",
        key: input.data,
        photoDigest: { $exists: true },
      }).select("+encryptedPhoto");
      if (!photo?.encryptedPhoto) return await finish(404);
      const jpeg = decrypt(
        photo.encryptedPhoto,
        Buffer.concat([aad(photo), Buffer.from("/photo")]),
      );
      return await finish(200, { success: true, jpeg });
    }
    if (req.params.reportId) {
      const reportId = visitId.safeParse(req.params.reportId);
      if (
        !reportId.success ||
        !(await VisitMessage.exists({
          room,
          author: "PATIENT",
          reportId: reportId.data,
        }))
      )
        return await finish(404);
      const report = await DiagnosticReport.findOne({
        _id: reportId.data,
        patient: visit.patient,
        state: "verified",
      })
        .select(
          "title findings structuredResults.analyteName structuredResults.value structuredResults.unit",
        )
        .lean();
      if (!report) return await finish(404);
      return await finish(200, {
        success: true,
        title: report.title?.slice(0, 180) || "Verified report",
        findings: report.findings?.slice(0, 4000),
        results:
          report.structuredResults?.slice(0, 50).map((result) => ({
            name: result.analyteName,
            value: result.value,
            unit: result.unit,
          })) ?? [],
      });
    }
    if (req.method === "PUT") {
      const input = z
        .object({ sent: z.string().datetime() })
        .strict()
        .safeParse(req.body);
      if (doctor || !input.success) return await finish(400);
      const seen = new Date(input.data.sent);
      if (!(await VisitMessage.exists({ room, author: "DOCTOR", sent: seen })))
        return await finish(404);
      await Appointment.updateOne(
        { _id: id, patient: user.id, doctor: visit.doctor },
        { $max: { patientReadThrough: seen } },
        { timestamps: false },
      );
      return await finish(200, { success: true });
    }
    if (req.method === "POST") {
      const input = messageInput.safeParse(req.body);
      if (!input.success) return await finish(400);
      const { key, text, reportId } = input.data;
      if (req.file && (doctor || reportId)) return await finish(400);
      const jpeg = req.file ? await sanitizePhoto(req.file.buffer) : undefined;
      if (req.file && !jpeg) return await finish(422);
      const photoDigest = jpeg
        ? digest("visit-photo:" + room + ":" + jpeg)
        : undefined;
      if (
        reportId &&
        (doctor ||
          !(await DiagnosticReport.exists({
            _id: reportId,
            patient: visit.patient,
            state: "verified",
          })))
      )
        return await finish(404);
      const filter = { room, author, key };
      const sent = new Date();
      const rowAAD = aad({ ...filter, sent, reportId });
      const encrypted = encrypt(text, rowAAD);
      const encryptedPhoto = jpeg
        ? encrypt(jpeg, Buffer.concat([rowAAD, Buffer.from("/photo")]))
        : undefined;
      const inserted = await VisitMessage.updateOne(
        filter,
        {
          $setOnInsert: {
            sent,
            encrypted,
            reportId,
            photoDigest,
            encryptedPhoto,
          },
        },
        { upsert: true },
      );
      if (!inserted.upsertedCount) {
        const old = await VisitMessage.findOne(filter);
        if (
          !old ||
          old.reportId !== reportId ||
          old.photoDigest !== photoDigest ||
          decrypt(old.encrypted, aad(old)) !== text
        )
          return await finish(409);
      } else if (doctor) notifyPatient(String(visit.patient), "message");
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
          reportId: row.reportId ?? undefined,
          photoKey: row.photoDigest ? row.key : undefined,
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
          { $unset: { pushToken: 1, pushRegistration: 1 } },
        );
      await MobileSession.updateOne(
        filter,
        token
          ? {
              $set: {
                pushToken: token,
                pushRegistration: randomUUID(),
                audible: input.data.audible === true,
              },
            }
          : { $unset: { pushToken: 1, pushRegistration: 1 } },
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
      .select("_id doctor date department +patientReadThrough")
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
    const visits = (
      await Promise.all(
        rows.map(async (row) => {
          const name = names.get(String(row.doctor))?.trim().slice(0, 180);
          return name
            ? [
                {
                  id: String(row._id),
                  doctor: name,
                  date: row.date,
                  department: row.department.slice(0, 180),
                  unread: Boolean(
                    await VisitMessage.exists({
                      room: [row._id, user.id, row.doctor].join("/"),
                      author: "DOCTOR",
                      sent: { $gt: row.patientReadThrough ?? new Date(0) },
                    }),
                  ),
                },
              ]
            : [];
        }),
      )
    ).flat();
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
