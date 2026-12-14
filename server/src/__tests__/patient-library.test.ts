import request from "supertest";
import { Types } from "mongoose";
import { mkdir, writeFile, unlink, symlink } from "node:fs/promises";
import sharp from "sharp";
import app from "../app";
import {
  Consultation,
  DiagnosticReport,
  Invoice,
  Appointment,
  User,
  UserRole,
  PatientProfile,
} from "../models";
import { MobileSession } from "../models/mobile-session.model";
import { startSession } from "../services/mobile-session.service";

const root = "/api/v1/patient/library/";
const get = (token: string, path: string) =>
  request(app)
    .get(root + path)
    .auth(token, { type: "bearer" });
async function patient() {
  const user = await User.create({
    email: new Types.ObjectId() + "@example.test",
    role: UserRole.PATIENT,
    name: "Test patient",
    isEmailVerified: true,
  });
  await PatientProfile.create({ user: user.id, isComplete: true });
  return { id: user.id, token: (await startSession(user))!.token };
}
const doctor = new Types.ObjectId();
it("paginates completed consultations, scopes cursors and separates prescription history", async () => {
  const a = await patient(),
    b = await patient();
  const medicine = {
    name: "Demo",
    dosage: "Example",
    frequency: "Example",
    duration: "Example",
    isDispensed: true,
  };
  await Consultation.create({
    patient: a.id,
    doctor,
    status: "DRAFT",
    medicines: [medicine],
  });
  await Consultation.insertMany(
    Array.from({ length: 11 }, () => ({
      patient: a.id,
      doctor,
      status: "COMPLETED",
      diagnosis: "private",
      assessment: "excluded",
    })),
  );
  const c = await Consultation.create({
    patient: a.id,
    doctor,
    status: "COMPLETED",
    medicines: [medicine],
  });
  const first = await get(a.token, "consultations")
    .expect(200)
    .expect("Cache-Control", /no-store/);
  expect(first.body.items).toHaveLength(10);
  expect(first.text).not.toContain("private");
  const more = "consultations?cursor=" + first.body.nextCursor;
  expect((await get(a.token, more).expect(200)).body.items).toHaveLength(2);
  await get(b.token, more).expect(404);
  await get(a.token, "consultations?patient=" + b.id).expect(400);
  expect(
    (await get(a.token, "medications").expect(200)).body.items,
  ).toHaveLength(1);
  const path = "medications/" + c.id;
  const detail = await get(a.token, path).expect(200);
  expect(detail.body.medicines[0].name).toBe("Demo");
  expect(detail.text).not.toContain("isDispensed");
  await get(b.token, path).expect(404);
  await get(b.token, "consultations/" + c.id).expect(404);
  await PatientProfile.updateOne({ user: a.id }, { isComplete: false });
  await get(a.token, path).expect(403);
});

it("omits pending online bookings and provider identifiers and reconciles paise", async () => {
  const a = await patient(),
    b = await patient();
  const appt = await Appointment.create({
    patient: a.id,
    doctor,
    date: "2099-01-01",
    timeSlot: "10:30",
    department: "Demo",
    reason: "Demo",
    status: "PENDING",
    paymentMethod: "ONLINE",
    paymentStatus: "PENDING_ONLINE",
    paidAmount: 50,
  });
  const invoice = await Invoice.create({
    patient: a.id,
    issuedBy: doctor,
    appointment: appt.id,
    items: [{ description: "Demo", amount: 100.55 }],
    totalAmount: 100.55,
    insuranceCoverage: 20,
    paidAmount: 30,
    razorpayOrderId: "private",
  });
  const path = "bills/" + invoice.id;
  expect((await get(a.token, "bills").expect(200)).body.items).toEqual([]);
  await get(a.token, path).expect(404);
  await Appointment.updateOne({ _id: appt.id }, { status: "CONFIRMED" });
  const detail = await get(a.token, path).expect(200);
  expect(detail.body).toMatchObject({ total: 10055, paid: 5000, due: 3055 });
  expect(detail.text).not.toContain("private");
  await get(b.token, path).expect(404);
  await Invoice.updateOne({ _id: invoice.id }, { status: "CANCELLED" });
  expect((await get(a.token, path).expect(200)).body.due).toBe(0);
});

it("checks verified ownership and session on each open, never follows external files or symlinks", async () => {
  const a = await patient(),
    b = await patient();
  const name = "test-" + new Types.ObjectId() + ".png",
    file = "uploads/reports/" + name;
  await mkdir("uploads/reports", { recursive: true });
  await writeFile(
    file,
    await sharp({
      create: { width: 8, height: 8, channels: 3, background: "white" },
    })
      .png()
      .toBuffer(),
    { flag: "wx" },
  );
  try {
    const report = await DiagnosticReport.create({
      patient: a.id,
      title: "Demo",
      state: "verified",
      localFileName: name,
      fileUrl: "https://ik.imagekit.io/private",
      findings: "private",
      structuredResults: [
        {
          analyteName: "Sample",
          analyteCode: "private",
          value: "1.0",
          unit: "test",
          flag: "NORMAL",
          source: "MANUAL",
          resultAt: new Date(),
        },
      ],
    });
    const path = "reports/" + report.id,
      preview = path + "/preview";
    await request(app)
      .get(root + preview)
      .expect(401);
    await get(b.token, path).expect(404);
    await get(b.token, preview).expect(404);
    expect((await get(a.token, "reports").expect(200)).text).not.toContain(
      "private",
    );
    const detail = await get(a.token, path).expect(200);
    expect(detail.body.preview).toBe(true);
    expect(detail.body.results).toEqual([
      { analyteName: "Sample", value: "1.0", unit: "test", flag: "NORMAL" },
    ]);
    expect(detail.text).not.toContain(name);
    expect(detail.text).not.toContain("https");
    expect(
      (
        await get(a.token, preview)
          .expect(200)
          .expect("Cache-Control", /no-store/)
      ).body.jpeg,
    ).toMatch(/^\/9j/);
    for (const state of ["pending sign", "quarantined"]) {
      await DiagnosticReport.updateOne({ _id: report.id }, { state });
      await get(a.token, preview).expect(404);
      await get(a.token, path).expect(404);
      expect((await get(a.token, "reports").expect(200)).body.items).toEqual(
        [],
      );
    }
    await DiagnosticReport.updateOne({ _id: report.id }, { state: "verified" });
    await unlink(file);
    await get(a.token, preview).expect(404);
    await symlink(name, file + "-link.png");
    await DiagnosticReport.updateOne(
      { _id: report.id },
      { localFileName: name + "-link.png" },
    );
    await writeFile(
      file,
      await sharp({
        create: { width: 8, height: 8, channels: 3, background: "white" },
      })
        .png()
        .toBuffer(),
      { flag: "wx" },
    );
    await get(a.token, preview).expect(404);
    await MobileSession.updateOne({ user: a.id }, { expiresAt: new Date(0) });
    await get(a.token, preview).expect(401);
  } finally {
    await unlink(file + "-link.png").catch(() => undefined);
    await unlink(file).catch(() => undefined);
  }
});

// Minimal two-page PDF. Keep test fixtures independent of a browser/PDF SDK.
function samplePdf() {
  let file = "%PDF-1.4\n";
  const offsets: number[] = [];
  for (const object of [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>",
    ...["100 200", "200 100"].map(
      (size) =>
        "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 " +
        size +
        "] /Resources << >> >>",
    ),
  ]) {
    offsets.push(file.length);
    file += offsets.length + " 0 obj\n" + object + "\nendobj\n";
  }
  const start = file.length;
  file +=
    "xref\n0 5\n0000000000 65535 f \n" +
    offsets.map((n) => String(n).padStart(10, "0") + " 00000 n \n").join("");
  return (
    file +
    "trailer\n<< /Size 5 /Root 1 0 R >>\nstartxref\n" +
    start +
    "\n%%EOF\n"
  );
}
it("renders only the requested verified PDF page and rechecks access on every page", async () => {
  const a = await patient(),
    b = await patient();
  const name = "test-" + new Types.ObjectId() + ".pdf",
    file = "uploads/reports/" + name;
  await mkdir("uploads/reports", { recursive: true });
  await writeFile(file, samplePdf(), { flag: "wx" });
  try {
    const report = await DiagnosticReport.create({
      patient: a.id,
      title: "Demo",
      state: "verified",
      localFileName: name,
    });
    const path = "reports/" + report.id + "/preview";
    await get(b.token, path + "?page=2").expect(404);
    await get(a.token, path + "?page=51").expect(400);
    await get(a.token, path + "?page=3").expect(404);
    const first = (await get(a.token, path).expect(200)).body;
    expect(first).toMatchObject({ page: 1, pageCount: 2 });
    const second = (await get(a.token, path + "?page=2").expect(200)).body;
    expect(second).toMatchObject({ page: 2, pageCount: 2 });
    expect(first.jpeg).not.toBe(second.jpeg);
    await DiagnosticReport.updateOne(
      { _id: report.id },
      { state: "quarantined" },
    );
    await get(a.token, path + "?page=2").expect(404);
  } finally {
    await unlink(file);
  }
});
