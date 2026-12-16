import request from "supertest";
import * as provider from "../controllers/ai.controller";
import { Types } from "mongoose";
import { mkdir, writeFile, unlink, symlink } from "node:fs/promises";
import sharp from "sharp";
import { PDFDocument } from "pdf-lib";
import app from "../app";
import {
  Consultation,
  Vitals,
  DiagnosticOrder,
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
  const full = await get(a.token, "consultations/" + c.id)
    .set("X-HealOS-Records", "2")
    .expect(200);
  expect(full.body.medicines[0].name).toBe("Demo");
  expect(full.text).not.toContain("isDispensed");
  expect(
    (await get(a.token, "consultations/" + c.id)).body.medicines,
  ).toBeUndefined();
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
  const totals = (token: string) =>
    get(token, "bills").set("X-HealOS-Records", "2").expect(200);
  expect((await totals(a.token)).body.billing).toMatchObject({
    insured: 2000,
    dueCount: 1,
    outstanding: 3055,
  });
  expect((await totals(b.token)).body.billing.outstanding).toBe(0);
  expect((await get(a.token, "bills")).body.billing).toBeUndefined();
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

const chart = "/api/v1/patient/mobile-chart";
it("keeps extended charts private, validates edits and detects stale writes", async () => {
  const a = await patient(),
    other = await patient();
  const read = (token: string) =>
    request(app).get(chart).auth(token, { type: "bearer" });
  const {
    body: { profile },
  } = await read(a.token)
    .expect(200)
    .expect("Cache-Control", /no-store/);
  const details = {
    dob: "2001-01-01",
    gender: "OTHER",
    height: 163,
    heightUnit: "cm",
    weight: 57,
    bloodGroup: "A+",
    bio: "Private example",
    medicalHistory: "Example",
    allergies: ["Example"],
    address: "Example",
  };
  const update = (changes: object) =>
    request(app)
      .put(chart)
      .auth(a.token, { type: "bearer" })
      .send({ version: profile.version, details: { ...details, ...changes } });
  await update({ patient: other.id }).expect(400);
  await update({ weight: -1 }).expect(400);
  await update({ emergencyPhone: "123456789" }).expect(400);
  await update({ heightUnit: "ft" }).expect(400);
  expect((await update({}).expect(200)).body.profile).toMatchObject(details);
  await update({}).expect(409);
  expect((await read(other.token)).text).not.toContain(details.bio);
  await Vitals.create({
    patient: a.id,
    recordedBy: doctor,
    spo2: 96,
    temperature: 36.5,
    notes: "internal",
  });
  await DiagnosticOrder.create({
    patient: a.id,
    doctor,
    testName: "Test A",
    testType: "PATHOLOGY",
  });
  const overview = (token: string) =>
    request(app)
      .get(chart + "/overview")
      .auth(token, { type: "bearer" });
  const result = await overview(a.token).expect(200);
  expect(result.body.tests[0].title).toBe("Test A");
  expect(result.body.vitals[0].spo2).toBe(96);
  expect(result.text).not.toContain("internal");
  expect((await overview(other.token)).body.vitals).toEqual([]);
});
it("validates private documents before storing, sharing or requesting AI", async () => {
  const a = await patient(),
    other = await patient();
  const upload = (bytes: Buffer, name = "example.png") =>
    request(app)
      .post(chart + "/upload")
      .auth(a.token, { type: "bearer" })
      .field("title", "A scan")
      .attach("file", bytes, name);
  await upload(Buffer.from("invalid")).expect(422);
  await upload(Buffer.from("%PDF-bogus"), "sample.pdf").expect(422);
  const png = await sharp({
    create: { width: 10, height: 10, channels: 3, background: "white" },
  })
    .png()
    .toBuffer();
  const {
    body: { id },
  } = await upload(png).expect(201);
  expect((await upload(png).expect(200)).body.id).toBe(id);
  const search = (token: string, title: string) =>
    request(app)
      .post(root + "reports/search")
      .auth(token, { type: "bearer" })
      .send({ title });
  expect((await search(a.token, "SCAn").expect(200)).body.items[0].id).toBe(id);
  expect((await search(a.token, ".*").expect(200)).body.items).toEqual([]);
  expect((await search(other.token, "scan").expect(200)).body.items).toEqual(
    [],
  );
  await search(a.token, " ").expect(400);
  const path = "reports/" + id;
  await get(other.token, path + "/file").expect(404);
  await get(a.token, path + "/preview").expect(200);
  expect((await get(a.token, path + "/file").expect(200)).body.mime).toBe(
    "image/png",
  );
  expect((await DiagnosticReport.findById(id))?.privateContent).toBeUndefined();
  const ask = (token: string, extras: object) =>
    request(app)
      .post(chart + "/ai")
      .auth(token, { type: "bearer" })
      .send({ kind: "report", reportId: id, ...extras });
  await ask(a.token, {}).expect(400);
  await ask(a.token, { consent: true, fileUrl: "https://example.test" }).expect(
    400,
  );
  await ask(other.token, { consent: true }).expect(404);
  const generateContent = jest
    .fn()
    .mockResolvedValue({ text: "Sample explanation" });
  const spy = jest
    .spyOn(provider, "getAI")
    .mockReturnValue({ models: { generateContent } } as unknown as ReturnType<
      typeof provider.getAI
    >);
  try {
    expect(
      (await ask(a.token, { consent: true, question: "Example?" }).expect(200))
        .body.text,
    ).toBe("Sample explanation");
    expect(generateContent).toHaveBeenCalledTimes(1);
    const parts = generateContent.mock.calls[0][0].contents[0].parts;
    expect(parts[0].inlineData.mimeType).toBe("image/png");
    expect(parts[1].text).toBe("Example?");
    expect(JSON.stringify(parts)).not.toContain(a.id);
  } finally {
    spy.mockRestore();
  }
  await DiagnosticReport.updateOne({ _id: id }, { state: "quarantined" });
  await get(a.token, path + "/file").expect(404);
  await upload(png).expect(409);
  await ask(a.token, { consent: true }).expect(404);
});
it("accepts a patient PDF, enforces the size cap and refuses an active PDF", async () => {
  const a = await patient();
  const upload = (bytes: Buffer) =>
    request(app)
      .post(chart + "/upload")
      .auth(a.token, { type: "bearer" })
      .field("title", "Synthetic lab")
      .attach("file", bytes, "test.pdf");
  const document = await PDFDocument.load(Buffer.from(samplePdf()));
  document.getPages()[0]!.drawText("Synthetic lab", { x: 6, y: 84, size: 9 });
  const pdf = Buffer.from(await document.save());
  const {
    body: { id },
  } = await upload(pdf).expect(201);
  const file = await get(a.token, "reports/" + id + "/file").expect(200);
  expect(file.body.data).toBe(pdf.toString("base64"));
  expect(file.body.mime).toBe("application/pdf");
  const preview = await get(a.token, "reports/" + id + "/preview").expect(200);
  const stats = await sharp(Buffer.from(preview.body.jpeg, "base64")).stats();
  expect(stats.channels[0]!.min).toBeLessThan(200);
  await upload(Buffer.alloc(5 * 1024 * 1024 + 1)).expect(413);
  const active = await PDFDocument.load(pdf);
  active.addJavaScript("test", "void 0");
  await upload(Buffer.from(await active.save())).expect(422);
});
it("binds daily checkmarks to the signed-in prescription, medicine and clinic day", async () => {
  const a = await patient(),
    b = await patient();
  const c = await Consultation.create({
    patient: a.id,
    doctor,
    status: "COMPLETED",
    medicines: [
      {
        name: "Sample",
        frequency: "Example",
        dosage: "Example",
        duration: "Example",
      },
    ],
  });
  const detail = await get(a.token, "medications/" + c.id)
    .set("X-HealOS-Records", "2")
    .expect(200);
  const medicine = detail.body.medicines[0].id;
  expect(medicine).toBeDefined();
  const path = chart + "/doses/" + c.id;
  const read = () => request(app).get(path).auth(a.token, { type: "bearer" });
  const {
    body: { date },
  } = await read().expect(200);
  const put = (token: string, extras: object) =>
    request(app)
      .put(path)
      .auth(token, { type: "bearer" })
      .send({ date, medicine, taken: true, prescription: c.id, ...extras });
  await put(b.token, {}).expect(404);
  await put(a.token, { date: "1999-01-01" }).expect(409);
  await put(a.token, { medicine: b.id }).expect(400);
  await put(a.token, {}).expect(200);
  await put(a.token, {}).expect(200);
  expect((await read()).body.taken).toEqual([medicine]);
  await put(a.token, { taken: false }).expect(200);
  expect((await read()).body.taken).toEqual([]);
});
