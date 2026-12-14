import { mobileVideoEnabled } from "../services/mobile-call.service.js";
import { createHmac } from "node:crypto";
import type { RequestHandler } from "express";
import type { FilterQuery } from "mongoose";
import {
  nextVisitResponse,
  visitPageResponse,
  visitDetailResponse,
  visitPageSize,
  visitQuery,
  visitId,
} from "@healos/shared";
import { Appointment, type IAppointment } from "../models/appointment.model.js";
import { PatientProfile } from "../models/patient-profile.model.js";
import {
  clinicTimeZone,
  getClinicDateKey,
  getClinicMinutesOfDay,
} from "../utils/clinic-date.js";
import { logAudit } from "../utils/audit.js";
import { envConfig } from "../config/env.js";

const envelope = { success: true, timeZone: clinicTimeZone };
const projection =
  "date timeSlot slotEndTime arrivalTime doctor department status type";
type Mode = "next" | "list" | "detail";

export function upcomingVisits(now: Date): FilterQuery<IAppointment> {
  const date = getClinicDateKey(now);
  const minutes = getClinicMinutesOfDay(now);
  const timeSlot = [Math.floor(minutes / 60), minutes % 60]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
  return {
    status: { $in: ["PENDING", "CONFIRMED"] },
    date: { $gte: date },
    $or: [{ date: { $gt: date } }, { date, timeSlot: { $gte: timeSlot } }],
  };
}

export const changeEligible = () => ({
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
// Continue from an owned appointment, including its id to order duplicate slots.
// No patient identifier or clinic timestamp is embedded in the cursor.
function after(
  anchor: Pick<IAppointment, "date" | "timeSlot" | "_id">,
  ascending: boolean,
) {
  const { date, timeSlot, _id } = anchor;
  const op = ascending ? "$gt" : "$lt";
  return {
    $or: [
      { date: { [op]: date } },
      { date, timeSlot: { [op]: timeSlot } },
      { date, timeSlot, _id: { [op]: _id } },
    ],
  };
}

export function readVisits(mode: Mode): RequestHandler {
  return async (req, res) => {
    const user = req.user!;
    const actor = createHmac("sha256", envConfig.JWT_REFRESH_SECRET)
      .update("visit-audit:" + user.id)
      .digest("hex");
    // Finish recording the outcome before sending a response so a process
    // shutting down after its last request does not lose the final reads.
    const send = async (status: number, body: unknown) => {
      await logAudit(
        "patient:" + actor,
        "Appointment " + mode + " " + status,
        "self",
        status === 200 ? "info" : "warn",
      );
      res.status(status).json(body);
    };
    const missing = () =>
      send(404, { success: false, message: "Visit unavailable." });
    const invalid = () =>
      send(400, { success: false, message: "Invalid visit request." });
    try {
      if (
        !user.isEmailVerified ||
        !(await PatientProfile.exists({ user: user._id, isComplete: true }))
      ) {
        await send(403, {
          success: false,
          message: "Complete patient verification and setup first.",
        });
        return;
      }
      const base = {
        patient: user._id,
        paymentStatus: { $ne: "PENDING_ONLINE" },
      };
      if (mode !== "list" && Object.keys(req.query).length) {
        await invalid();
        return;
      }
      if (mode === "detail") {
        const id = visitId.safeParse(req.params.id);
        if (!id.success) {
          await missing();
          return;
        }
        const row = await Appointment.findOne({ ...base, _id: id.data })
          .select(projection + " queueNumber paymentMethod bookedAt +change")
          .populate<{ doctor: { name: string } | null }>("doctor", "name -_id")
          .lean();
        if (!row) {
          await missing();
          return;
        }
        const canRequestChange =
          row.paymentMethod === "CASH" &&
          Boolean(
            await Appointment.exists({
              ...changeEligible(),
              _id: row._id,
              patient: user._id,
            }),
          );
        await send(
          200,
          visitDetailResponse.parse({
            ...envelope,
            visit: {
              ...row,
              canRequestChange,
              nativeVideo:
                req.mobileSessionId &&
                mobileVideoEnabled() &&
                row.type === "TELECONSULT" &&
                ["CONFIRMED", "IN_PROGRESS"].includes(row.status)
                  ? true
                  : undefined,
              changeState: canRequestChange ? row.change?.state : undefined,
              cancellation:
                row.paymentMethod === "ONLINE" &&
                Date.now() - row.bookedAt?.getTime() <= 1800000
                  ? "PORTAL"
                  : "RECEPTION",
              id: String(row._id),
              doctorName: row.doctor?.name ?? null,
            },
          }),
        );
        return;
      }

      const query = visitQuery.safeParse(req.query);
      if (!query.success) {
        await invalid();
        return;
      }
      const { view, cursor } = query.data;
      const ascending = view === "upcoming";
      const upcoming = upcomingVisits(new Date());
      const where: FilterQuery<IAppointment>[] = [
        ascending ? upcoming : { $nor: [upcoming] },
      ];
      if (cursor) {
        const anchor = await Appointment.findOne({ ...base, _id: cursor })
          .select("date timeSlot")
          .lean();
        if (!anchor) {
          await invalid();
          return;
        }
        where.push(after(anchor, ascending));
      }
      const direction = ascending ? 1 : -1;
      const rows = await Appointment.find({ ...base, $and: where })
        .sort({ date: direction, timeSlot: direction, _id: direction })
        .limit(mode === "next" ? 1 : visitPageSize + 1)
        .select(projection)
        .populate<{ doctor: { name: string } | null }>("doctor", "name -_id")
        .lean();
      // Shared schemas explicitly allow only display fields, including on detail.
      const visits = rows.slice(0, visitPageSize).map((row) => ({
        ...row,
        id: String(row._id),
        doctorName: row.doctor?.name ?? null,
      }));
      if (mode === "next") {
        await send(
          200,
          nextVisitResponse.parse({ ...envelope, visit: visits[0] ?? null }),
        );
        return;
      }
      await send(
        200,
        visitPageResponse.parse({
          ...envelope,
          visits,
          nextCursor: rows.length > visitPageSize ? visits.at(-1)?.id : null,
        }),
      );
    } catch {
      await send(503, {
        success: false,
        message: "Visits are temporarily unavailable.",
      });
    }
  };
}
