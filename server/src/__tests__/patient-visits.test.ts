import request from "supertest";
import { Types } from "mongoose";
import { AuditLog } from "../models/audit-log.model";
import app from "../app";
import { Appointment, User, UserRole, PatientProfile } from "../models";
import { startSession } from "../services/mobile-session.service";
import { generateToken } from "../services/auth.service";
import { upcomingVisits } from "../controllers/patient-visits.controller";
import {
  nextVisitResponse,
  visitPageResponse,
  visitDetailResponse,
} from "@healos/shared";

const next = "/api/v1/patient/next-visit";
const list = "/api/v1/patient/appointments";
const read = (token: string, url: string) =>
  request(app).get(url).auth(token, { type: "bearer" });
async function patient() {
  const user = await User.create({
    email: new Types.ObjectId() + "@example.test",
    name: "Synthetic Patient",
    role: UserRole.PATIENT,
    isEmailVerified: true,
  });
  await PatientProfile.create({ user: user._id, isComplete: true });
  const session = await startSession(user);
  return {
    id: user.id,
    token: session!.token,
    web: generateToken(user.id, user.role),
  };
}
function booking(patient: string, updates: Record<string, unknown> = {}) {
  return {
    patient,
    doctor: new Types.ObjectId(),
    department: "General Medicine",
    reason: "private-reason",
    notes: "private-note",
    date: "2099-01-01",
    timeSlot: "10:30",
    arrivalTime: "10:20",
    slotEndTime: "11:00",
    queueNumber: 3,
    status: "CONFIRMED",
    razorpayPaymentId: "private-payment",
    ...updates,
  };
}

it("checks sign-in, role, verification and completion before returning even an empty result", async () => {
  const a = await patient();
  await request(app)
    .get(next)
    .expect(401)
    .expect("Cache-Control", /no-store/);
  const blank = await read(a.token, next).expect(200);
  expect(nextVisitResponse.parse(blank.body).visit).toBeNull();
  expect((await read(a.token, list).expect(200)).body.visits).toEqual([]);
  await read(a.token, "/api/v1/patient/dashboard").expect(403);
  await read(a.token, "/api/v1/patient/records").expect(403);
  await PatientProfile.updateOne({ user: a.id }, { isComplete: false });
  await read(a.token, next).expect(403);
  await PatientProfile.updateOne({ user: a.id }, { isComplete: true });
  await User.updateOne({ _id: a.id }, { isEmailVerified: false });
  await read(a.token, list).expect(401);
  await read(a.web, next).expect(403);
  await User.updateOne(
    { _id: a.id },
    { isEmailVerified: true, role: UserRole.DOCTOR },
  );
  await read(a.web, next).expect(403);
  await read(a.token, next).expect(401);
});

it("uses the clinic day and minute including midnight, irrespective of phone time", async () => {
  const id = new Types.ObjectId().toString();
  await Appointment.create([
    booking(id, { date: "2026-03-31", timeSlot: "23:59" }),
    booking(id, { date: "2026-04-01", timeSlot: "00:00" }),
    booking(id, { date: "2026-04-01", timeSlot: "00:01", status: "PENDING" }),
  ]);
  async function slots(instant: string) {
    const rows = await Appointment.find(upcomingVisits(new Date(instant))).sort(
      { date: 1, timeSlot: 1 },
    );
    return rows.map((row) => row.timeSlot);
  }
  expect(await slots("2026-03-31T18:29:59Z")).toEqual([
    "23:59",
    "00:00",
    "00:01",
  ]);
  expect(await slots("2026-03-31T18:30:00Z")).toEqual(["00:00", "00:01"]);
  expect(await slots("2026-03-31T18:31:00Z")).toEqual(["00:01"]);
});

it("returns only the next eligible slot and safe details, with no clinical or billing data", async () => {
  const a = await patient();
  const doctor = await User.create({
    name: "Dr. Sample",
    email: "secret@example.test",
    role: UserRole.DOCTOR,
  });
  const [, , , hidden, chosen] = await Appointment.create([
    booking(a.id, { date: "2001-01-01" }),
    booking(a.id, { status: "CANCELLED", timeSlot: "07:30" }),
    booking(a.id, { status: "COMPLETED", timeSlot: "08:00" }),
    booking(a.id, {
      paymentStatus: "PENDING_ONLINE",
      paymentMethod: "ONLINE",
      timeSlot: "08:30",
    }),
    booking(a.id, { doctor: doctor._id, status: "PENDING" }),
    booking(a.id, { timeSlot: "13:00" }),
  ]);
  const result = await read(a.token, next)
    .expect(200)
    .expect("Cache-Control", /no-store/);
  const audit = await AuditLog.findOne({
    action: "Appointment next 200",
  }).lean();
  expect(audit?.actor).toMatch(/^patient:[0-9a-f]{64}$/);
  expect(JSON.stringify(audit)).not.toContain(a.id);
  expect(Buffer.byteLength(result.text)).toBeLessThan(10000);
  expect(result.body.visit).toEqual({
    id: chosen!.id,
    doctorName: doctor.name,
    date: "2099-01-01",
    timeSlot: "10:30",
    slotEndTime: "11:00",
    arrivalTime: "10:20",
    type: "IN_PERSON",
    department: "General Medicine",
    status: "PENDING",
  });
  const details = await read(a.token, list + "/" + chosen!.id).expect(200);
  expect(visitDetailResponse.parse(details.body).visit.queueNumber).toBe(3);
  expect(details.text).not.toMatch(
    /private|secret|amount|patient|payment|notes|reason/i,
  );
  await read(a.token, list + "/" + hidden!.id).expect(404);
  const history = await read(a.token, list + "?view=history").expect(200);
  expect(history.body.visits.map((v: { status: string }) => v.status)).toEqual([
    "COMPLETED",
    "CANCELLED",
    "CONFIRMED",
  ]);
  expect((await read(a.web, list).expect(200)).body.visits).toHaveLength(2);
});

it("rejects other patients’ identifiers, cursors and arbitrary filters", async () => {
  const [a, b] = await Promise.all([patient(), patient()]);
  const row = await Appointment.create(booking(a.id));
  expect((await read(b.token, next).expect(200)).body.visit).toBeNull();
  const denied = await read(b.token, list + "/" + row.id).expect(404);
  const absent = await read(b.token, list + "/" + new Types.ObjectId()).expect(
    404,
  );
  expect(denied.body).toEqual(absent.body);
  for (const query of [
    "cursor=" + row.id,
    "view=other",
    "cursor=bad",
    "limit=500",
    "patient=" + a.id,
  ]) {
    await read(b.token, list + "?" + query).expect(400);
  }
  await read(b.token, next + "?patient=" + a.id).expect(400);
  await read(a.token, list + "/invalid").expect(403);
});

it.each(["history", "upcoming"])(
  "paginates %s visits with equal dates and times without skips or duplicates",
  async (view) => {
    const a = await patient();
    const rows = await Appointment.create(
      Array.from({ length: 23 }, () =>
        booking(a.id, {
          date: view === "history" ? "2001-01-01" : "2099-01-01",
        }),
      ),
    );
    const ids: string[] = [];
    let cursor: string | null = null;
    for (const size of [10, 10, 3]) {
      const result = await read(
        a.token,
        list + "?view=" + view + (cursor ? "&cursor=" + cursor : ""),
      ).expect(200);
      const page = visitPageResponse.parse(result.body);
      expect(page.visits).toHaveLength(size);
      ids.push(...page.visits.map((v) => v.id));
      cursor = page.nextCursor;
    }
    expect(cursor).toBeNull();
    const expected = rows.map((row) => row.id as string).sort();
    expect(ids).toEqual(view === "history" ? expected.reverse() : expected);
  },
);
