import { randomUUID, createHmac } from "node:crypto";
import { z } from "zod";
import type { RequestHandler } from "express";
import { changeInput, changeResponse, visitId } from "@healos/shared";
import {
  Appointment,
  DoctorAvailability,
  ProfessionalProfile,
  Invoice,
  User,
} from "../models";
import { upcomingVisits } from "./patient-visits.controller.js";
import { getClinicDateKey } from "../utils/clinic-date.js";
import { envConfig } from "../config/env.js";
import { logAudit } from "../utils/audit.js";

const eligible = () => ({
  ...upcomingVisits(new Date()),
  type: "IN_PERSON",
  source: "PATIENT_PORTAL",
  paymentMethod: "CASH",
  paymentStatus: "PENDING_CASH",
  paidAmount: 0,
  invoicePending: { $ne: true },
  razorpayOrderId: { $exists: false },
  razorpayPaymentId: { $exists: false },
  queueToken: { $exists: false },
});
const pending = () => ({ ...eligible(), "change.state": "WAITING" });
const hash = (id: string) =>
  createHmac("sha256", envConfig.JWT_REFRESH_SECRET)
    .update("visit-change:" + id)
    .digest("hex");

function handle(operation: RequestHandler): RequestHandler {
  return async (req, res, next) => {
    res.on("finish", () => {
      void logAudit(
        hash(req.user!.id),
        "Visit change " + req.method + " " + res.statusCode,
        req.params.id ? hash(String(req.params.id)) : "desk",
        res.statusCode === 200 ? "info" : "warn",
      );
    });
    try {
      await operation(req, res, next);
    } catch (error) {
      if (
        error &&
        typeof error === "object" &&
        "code" in error &&
        error.code === 20
      ) {
        res.status(503).json({ success: false, code: "TRANSACTIONS_REQUIRED" });
        return;
      }
      res.status(409).json({ success: false });
    }
  };
}
export const change = handle(async (req, res) => {
  const id = String(req.params.id);
  if (!visitId.safeParse(id).success || !req.mobileSessionId) {
    res.sendStatus(403);
    return;
  }
  const filter = { ...eligible(), _id: id, patient: req.user!.id };
  let row: {
    date: string;
    change?: { key: string; state: string; date?: string };
  } | null = await Appointment.findOne(filter).select("+change");
  if (!row) {
    res.sendStatus(404);
    return;
  }
  if (req.method === "PUT") {
    const input = changeInput.safeParse(req.body);
    if (!input.success) {
      res.sendStatus(400);
      return;
    }
    const action = input.data;
    const date = action.action === "MOVE" ? action.date : undefined;
    if (date && (date === row.date || date <= getClinicDateKey())) {
      res.sendStatus(400);
      return;
    }
    const withdraw = action.action === "WITHDRAW";
    row = await Appointment.findOneAndUpdate(
      {
        ...filter,
        date: row.date,
        ...(withdraw
          ? { "change.key": action.key, "change.state": "WAITING" }
          : { "change.state": { $ne: "WAITING" } }),
      },
      withdraw
        ? { $unset: { change: 1 } }
        : { $set: { change: { key: randomUUID(), date, state: "WAITING" } } },
      { new: true },
    ).select("+change");
    if (!row) {
      res.sendStatus(409);
      return;
    }
  }
  res.json(
    changeResponse.parse({
      success: true,
      id,
      request: row.change
        ? {
            key: row.change.key,
            state: row.change.state,
            date: row.change.date,
          }
        : null,
    }),
  );
});
export const requests = handle(async (_req, res) => {
  const rows = await Appointment.find(pending())
    .select("date timeSlot department doctor queueNumber +change")
    .populate<{ doctor: { name: string } | null }>("doctor", "name -_id")
    .sort({ date: 1, timeSlot: 1 })
    .limit(50);
  res.json({
    requests: rows.map((row) => ({
      id: row.id,
      key: row.change!.key,
      date: row.date,
      time: row.timeSlot,
      department: row.department,
      doctor: row.doctor?.name,
      queue: row.queueNumber,
      moveTo: row.change!.date,
    })),
  });
});
function minutes(time: string) {
  const [h = NaN, m = NaN] = time.split(":").map(Number);
  return h * 60 + m;
}
export const decide = handle(async (req, res) => {
  const input = z
    .object({ key: z.string().uuid(), approve: z.boolean() })
    .strict()
    .safeParse(req.body);
  const id = String(req.params.id);
  if (!input.success || !visitId.safeParse(id).success) {
    res.sendStatus(400);
    return;
  }
  const filter = { ...pending(), _id: id, "change.key": input.data.key };
  if (!input.data.approve) {
    const result = await Appointment.updateOne(filter, {
      $set: { "change.state": "DECLINED" },
    });
    res.sendStatus(result.modifiedCount ? 200 : 409);
    return;
  }
  // Commit both documents together. A standalone Mongo server must fail closed.
  await Appointment.db.transaction(async (session) => {
    const row = await Appointment.findOne(filter)
      .select("+change")
      .session(session);
    if (!row) throw Error();
    const invoice = {
      appointment: row._id,
      patient: row.patient,
      payer: "self",
      status: "PENDING",
      totalAmount: row.amount,
      paidAmount: 0,
      "paymentHistory.0": { $exists: false },
      razorpayOrderId: { $exists: false },
      razorpayPaymentId: { $exists: false },
    };
    if (
      (await Invoice.countDocuments({ appointment: row._id }).session(
        session,
      )) !== 1 ||
      !(await Invoice.exists(invoice).session(session))
    )
      throw Error();
    const date = row.change!.date;
    let update;
    if (date) {
      const availability = await DoctorAvailability.findOne({
        doctor: row.doctor,
        active: true,
        consultationFee: row.amount,
      }).session(session);
      if (
        !availability ||
        date <= getClinicDateKey() ||
        !availability.weekdays.includes(
          new Date(date + "T00:00:00Z").getUTCDay(),
        ) ||
        !row.slotEndTime ||
        !(await User.exists({ _id: row.doctor, role: "DOCTOR" }).session(
          session,
        )) ||
        !(await ProfessionalProfile.exists({
          user: row.doctor,
          requestedRole: "DOCTOR",
          status: "APPROVED",
        }).session(session))
      )
        throw Error();
      const start = minutes(availability.startTime),
        end = minutes(availability.endTime),
        duration = availability.slotDurationMinutes;
      if (
        minutes(row.timeSlot) < start ||
        (minutes(row.timeSlot) - start) % duration !== 0 ||
        minutes(row.slotEndTime) > end ||
        minutes(row.slotEndTime) - minutes(row.timeSlot) !== duration
      )
        throw Error();
      const target = { doctor: row.doctor, date };
      const count = await Appointment.countDocuments({
        ...target,
        status: { $ne: "CANCELLED" },
      }).session(session);
      if (
        count >=
        Math.min(
          availability.maxPatientsPerDay,
          Math.floor((end - start) / duration),
        )
      )
        throw Error();
      const last = await Appointment.findOne(target)
        .sort({ queueNumber: -1 })
        .select("queueNumber")
        .session(session);
      update = { date, queueNumber: (last?.queueNumber ?? 0) + 1 };
    } else {
      if (
        !(
          await Invoice.updateOne(
            invoice,
            { $set: { status: "CANCELLED" } },
            { session },
          )
        ).modifiedCount
      )
        throw Error();
      update = { status: "CANCELLED" };
    }
    if (
      !(
        await Appointment.updateOne(
          filter,
          { $set: update, $unset: { change: 1 } },
          { session },
        )
      ).modifiedCount
    )
      throw Error();
  });
  res.sendStatus(200);
});
