import { dispatchDue } from "../services/mobile-push.service";
import request from "supertest";
import sharp from "sharp";
import { Types } from "mongoose";
import { AuditLog } from "../models/audit-log.model";
import app from "../app";
import { envConfig } from "../config/env";
import { VisitMessage } from "../controllers/visit-thread.controller";
import {
  Appointment,
  DiagnosticReport,
  Invoice,
  DoctorAvailability,
  ProfessionalProfile,
  User,
  UserRole,
  PatientProfile,
} from "../models";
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

async function staff(role: UserRole) {
  const user = await User.create({
    email: new Types.ObjectId() + "@example.test",
    name: "Staff",
    role,
    isEmailVerified: true,
  });
  if (role === UserRole.DOCTOR)
    await ProfessionalProfile.create({
      user: user.id,
      requestedRole: "DOCTOR",
      degree: "Demo",
      specialization: "Demo",
      experienceYears: 2,
      licenseNumber: "Demo",
      status: "APPROVED",
    });
  return { id: user.id, token: generateToken(user.id, role) };
}
const api = "/api/v1/appointments/";
const send = (
  token: string,
  path: string,
  data: object,
  method: "post" | "put" = "post",
) => request(app)[method](path).auth(token, { type: "bearer" }).send(data);

it("encrypts messages, scopes participants, deduplicates and honors opt-out", async () => {
  const a = await patient(),
    other = await patient(),
    doctor = await staff(UserRole.DOCTOR),
    stranger = await staff(UserRole.DOCTOR);
  const row = await Appointment.create(booking(a.id, { doctor: doctor.id }));
  const path = api + row.id + "/thread";
  expect(
    (await read(a.token, api + "message-visits").expect(200)).body.visits[0],
  ).toMatchObject({ id: row.id });
  expect(
    (await read(other.token, api + "message-visits").expect(200)).body.visits,
  ).toEqual([]);
  await read(doctor.token, api + "message-visits").expect(403);
  await read(other.token, path).expect(404);
  await read(stranger.token, path).expect(404);
  const { key } = (await read(a.token, path).expect(200)).body;
  const text = "private synthetic message";
  await send(a.token, path, { key, text, author: "DOCTOR" }).expect(400);
  await send(a.token, path, { key, text }).expect(200);
  await send(a.token, path, { key, text }).expect(200);
  await send(a.token, path, { key, text: "changed" }).expect(409);
  expect(await VisitMessage.countDocuments()).toBe(1);
  expect(JSON.stringify(await VisitMessage.find())).not.toContain(text);
  const reply = (await read(doctor.token, path).expect(200)).body;
  expect(reply.messages[0]).toMatchObject({ author: "PATIENT", text });
  const settings = api + "notifications";
  const token = "ExpoPushToken[synthetic]";
  await send(a.token, settings, { token }, "put").expect(400);
  const mock = jest
    .spyOn(global, "fetch")
    .mockResolvedValue(
      new Response(
        JSON.stringify({ data: [{ status: "ok", id: "synthetic" }] }),
      ),
    );
  const previous = envConfig.MOBILE_PUSH;
  try {
    envConfig.MOBILE_PUSH = "on";
    await send(a.token, settings, { token, audible: true }, "put").expect(200);
    await send(doctor.token, path, {
      key: reply.key,
      text: "private reply",
    }).expect(200);
    await read(a.token, path).expect(200);
    expect(mock).toHaveBeenCalledTimes(1);
    const payload = JSON.parse(String(mock.mock.calls[0]![1]!.body));
    expect(payload).toEqual([
      {
        to: token,
        title: "New message",
        body: "Your care team sent you a reply.",
        sound: "default",
        data: { kind: "message" },
        ttl: 900,
        channelId: "care-v2",
      },
    ]);
    const inbox = api + "inbox";
    const item = (await read(a.token, inbox).expect(200)).body.items[0];
    expect(item).toMatchObject({ kind: "message", read: false });
    await send(other.token, inbox, { read: item.id }, "put").expect(404);
    expect(
      (await send(a.token, inbox, { read: item.id }, "put").expect(200)).body
        .items[0].read,
    ).toBe(true);
    await send(a.token, settings, { token: null }, "put").expect(200);
    const after = (await read(a.token, path)).body;
    expect(after.messages[1].author).toBe("DOCTOR");
    expect(
      (await read(a.token, api + "message-visits").expect(200)).body.visits[0]
        .unread,
    ).toBe(true);
    await send(
      other.token,
      path,
      { sent: after.messages[1].sent },
      "put",
    ).expect(404);
    await send(a.token, path, { sent: after.messages[1].sent }, "put").expect(
      200,
    );
    expect(
      (await read(a.token, api + "message-visits").expect(200)).body.visits[0]
        .unread,
    ).toBe(false);
    await send(doctor.token, path, {
      key: after.key,
      text: "another reply",
    }).expect(200);
    await read(a.token, path).expect(200);
    expect(mock).toHaveBeenCalledTimes(1);
  } finally {
    envConfig.MOBILE_PUSH = previous;
    mock.mockRestore();
  }
  await Appointment.updateOne({ _id: row.id }, { status: "CANCELLED" });
  await read(a.token, path).expect(404);
});

it("checks reception authority, request freshness and invoice state before changes", async () => {
  const a = await patient(),
    other = await patient(),
    desk = await staff(UserRole.RECEPTIONIST),
    doctor = await staff(UserRole.DOCTOR);
  const row = await Appointment.create(
    booking(a.id, { doctor: doctor.id, razorpayPaymentId: undefined }),
  );
  const bill = await Invoice.create({
    appointment: row.id,
    patient: a.id,
    issuedBy: a.id,
    totalAmount: row.amount,
    payer: "self",
    items: [{ description: "Demo", amount: row.amount }],
  });
  const path = api + row.id + "/change",
    decision = api + row.id + "/decision";
  const change = (action: string, extra = {}) =>
    send(a.token, path, { action, ...extra }, "put");
  const approve = (key: string) =>
    send(desk.token, decision, { key, approve: true });
  await read(other.token, path).expect(404);
  await read(a.token, api + "changes").expect(403);
  await change("MOVE", { date: "2020-01-01" }).expect(400);
  const first = (await change("CANCEL").expect(200)).body.request;
  await change("CANCEL").expect(409);
  await send(a.token, decision, { key: first.key, approve: true }).expect(403);
  await change("WITHDRAW", { key: first.key }).expect(200);
  await approve(first.key).expect(409);
  await DoctorAvailability.create({
    doctor: doctor.id,
    weekdays: [0, 1, 2, 3, 4, 5, 6],
    startTime: "10:00",
    endTime: "12:00",
    slotDurationMinutes: 30,
    maxPatientsPerDay: 4,
    consultationFee: row.amount,
    advanceFee: 20,
    active: true,
  });
  const date = "2099-01-02";
  const move = (await change("MOVE", { date }).expect(200)).body.request;
  const conflict = await Appointment.create(
    booking(other.id, { doctor: doctor.id, date }),
  );
  await approve(move.key).expect(409);
  await Appointment.deleteOne({ _id: conflict.id });
  await approve(move.key).expect(200);
  expect((await Appointment.findById(row.id))!.date).toBe(date);
  const cancel = (await change("CANCEL").expect(200)).body.request;
  expect(
    (await read(desk.token, api + "changes").expect(200)).body.requests,
  ).toHaveLength(1);
  await Invoice.updateOne({ _id: bill.id }, { status: "PAID" });
  await approve(cancel.key).expect(409);
  expect((await Appointment.findById(row.id))!.status).toBe("CONFIRMED");
  await Invoice.updateOne({ _id: bill.id }, { status: "PENDING" });
  await approve(cancel.key).expect(200);
  expect((await Appointment.findById(row.id))!.status).toBe("CANCELLED");
  expect((await Invoice.findById(bill.id))!.status).toBe("CANCELLED");
  await approve(cancel.key).expect(409);
});

it("shares only verified reports and resized photos with the assigned doctor", async () => {
  const a = await patient(),
    other = await patient(),
    doctor = await staff(UserRole.DOCTOR),
    unassigned = await staff(UserRole.DOCTOR);
  const row = await Appointment.create(booking(a.id, { doctor: doctor.id }));
  const thread = api + row.id + "/thread";
  const report = await DiagnosticReport.create({
    patient: a.id,
    title: "Synthetic report",
    findings: "Example finding",
    state: "verified",
  });
  const foreign = await DiagnosticReport.create({
    patient: other.id,
    title: "Different patient",
    state: "verified",
  });
  const { key } = (await read(a.token, thread).expect(200)).body;
  const reportPath = thread + "/reports/" + report.id;
  await read(doctor.token, reportPath).expect(404);
  await send(a.token, thread, {
    key,
    text: "My report",
    reportId: foreign.id,
  }).expect(404);
  await send(a.token, thread, {
    key,
    text: "My report",
    reportId: report.id,
  }).expect(200);
  expect((await read(doctor.token, reportPath).expect(200)).body.findings).toBe(
    "Example finding",
  );
  await read(unassigned.token, reportPath).expect(404);
  await DiagnosticReport.updateOne(
    { _id: report.id },
    { state: "quarantined" },
  );
  await read(doctor.token, reportPath).expect(404);
  const photoKey = (await read(a.token, thread).expect(200)).body.key;
  const file = await sharp({
    create: { width: 12, height: 12, channels: 3, background: "#eeeeee" },
  })
    .png()
    .toBuffer();
  const upload = (token: string, data: Buffer) =>
    request(app)
      .post(thread + "/photos")
      .auth(token, { type: "bearer" })
      .field("key", photoKey)
      .field("text", "Synthetic photo")
      .attach("photo", data, {
        filename: "private.png",
        contentType: "image/png",
      });
  await upload(other.token, file).expect(404);
  await upload(a.token, Buffer.from("not an image")).expect(422);
  const photo = await upload(a.token, file).expect(200);
  expect(photo.body.messages.at(-1).photoKey).toBe(photoKey);
  expect(photo.text).not.toContain("private.png");
  await upload(a.token, file).expect(200);
  expect(await VisitMessage.countDocuments({ key: photoKey })).toBe(1);
  const photoPath = thread + "/photos/" + photoKey;
  expect((await read(doctor.token, photoPath).expect(200)).body.jpeg).toMatch(
    /^\/9j\//,
  );
  await read(a.token, photoPath).expect(200);
  await read(unassigned.token, photoPath).expect(404);
  await Appointment.updateOne({ _id: row.id }, { status: "COMPLETED" });
  await read(doctor.token, photoPath).expect(404);
});

it("deduplicates confirmed reminders across clinic midnight and ignores cancellations", async () => {
  const previous = envConfig.MOBILE_PUSH;
  try {
    envConfig.MOBILE_PUSH = "on";
    const a = await patient();
    await Appointment.create([
      booking(a.id, { timeSlot: "00:15" }),
      booking(a.id, { timeSlot: "00:14", status: "CANCELLED" }),
    ]);
    const now = new Date("2098-12-31T17:45:00Z");
    await Promise.all([dispatchDue(now), dispatchDue(now)]);
    await dispatchDue(new Date(now.getTime() + 60000));
    const path = "/api/v1/appointments/inbox";
    const items = (await read(a.token, path).expect(200)).body.items;
    expect(items).toHaveLength(1);
    expect(items[0].kind).toBe("reminder");
    await read(a.web, path).expect(403);
  } finally {
    envConfig.MOBILE_PUSH = previous;
  }
});
