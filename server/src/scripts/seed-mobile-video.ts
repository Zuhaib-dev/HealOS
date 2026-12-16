import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import mongoose from "mongoose";
import {
  Appointment,
  DiagnosticReport,
  DiagnosticOrder,
  Consultation,
  Vitals,
  DoctorAvailability,
  Invoice,
  PatientProfile,
  ProfessionalProfile,
  User,
  UserRole,
} from "../models/index.js";
import { addClinicDays, getClinicDateKey } from "../utils/clinic-date.js";

// Visible page labels make it possible to spot blank or stale PDF previews.
async function reportFixture() {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  for (const label of ["1 / 2   Summary", "2 / 2   Lab details"]) {
    const page = pdf.addPage([360, 480]);
    page.drawText("HealOS    /    Private test", {
      x: 26,
      y: 426,
      size: 18,
      font,
      color: rgb(0, 0.35, 0.27),
    });
    page.drawText(label, { x: 26, y: 364, size: 20, font });
    page.drawText("Synthetic document. No clinical use.", {
      x: 26,
      y: 318,
      size: 13,
      font,
    });
    page.drawText(
      label.startsWith("1")
        ? "Sample A is inside the example range."
        : "Sample A   5.6 units   Reference 4 to 6",
      { x: 26, y: 264, size: 13, font },
    );
  }
  return Buffer.from(await pdf.save());
}

async function seed() {
  // This fixture always uses the local development database, regardless of the server environment.
  await mongoose.connect(
    "mongodb://127.0.0.1:27017/healos_mobile_development",
    {
      serverSelectionTimeoutMS: 3000,
    },
  );
  try {
    const suffix = randomBytes(5).toString("hex");
    const patientEmail = "video-patient-" + suffix + "@healos.example.test";
    const emptyEmail = "empty-" + suffix + "@healos.example.test";
    const doctorEmail = "video-doctor-" + suffix + "@healos.example.test";
    const password = randomBytes(18).toString("base64url") + "aA1!";
    const hash = await bcrypt.hash(password, 10);
    const patient = await User.create({
      name: "Synthetic Video Patient",
      email: patientEmail,
      password: hash,
      role: UserRole.PATIENT,
      isEmailVerified: true,
    });
    const empty = await User.create({
      name: "Empty Test",
      email: emptyEmail,
      password: hash,
      role: UserRole.PATIENT,
      isEmailVerified: true,
    });
    await PatientProfile.create({
      user: empty.id,
      isComplete: true,
      dob: "1991-01-01",
    });
    const doctor = await User.create({
      name: "Test Doctor " + suffix.slice(0, 4),
      email: doctorEmail,
      password: hash,
      role: UserRole.DOCTOR,
      isEmailVerified: true,
    });
    await PatientProfile.create({
      user: patient.id,
      isComplete: true,
      dob: "1994-02-02",
      gender: "OTHER",
      height: 170,
      heightUnit: "cm",
      weight: 65,
      bloodGroup: "A+",
      bio: "Synthetic profile for device testing.",
    });
    await ProfessionalProfile.create({
      user: doctor.id,
      status: "APPROVED",
      requestedRole: UserRole.DOCTOR,
      degree: "MD",
      specialization: "General Medicine",
      experienceYears: 5,
      licenseNumber: "synthetic-" + suffix,
    });
    const date = addClinicDays(getClinicDateKey(), 1);
    await DoctorAvailability.create({
      doctor: doctor.id,
      active: true,
      weekdays: [0, 1, 2, 3, 4, 5, 6],
      startTime: "10:00",
      endTime: "14:00",
      consultationFee: 350,
      advanceFee: 50,
      maxPatientsPerDay: 8,
      slotDurationMinutes: 30,
    });
    await Invoice.create({
      patient: patient.id,
      issuedBy: patient.id,
      payer: "self",
      totalAmount: 100,
      items: [{ description: "Synthetic test invoice", amount: 100 }],
    });
    const document = await reportFixture();
    const reportId = new mongoose.Types.ObjectId();
    await DiagnosticReport.create({
      _id: reportId,
      patient: patient.id,
      title: "Synthetic two-page report",
      state: "verified",
      contentType: "application/pdf",
      privateContent: document,
      pages: 2,
      fileName: "example.pdf",
      fileUrl: "/api/v1/reports/" + reportId + "/file",
      findings: "Sample A is inside the example range. Synthetic data only.",
      structuredResults: [
        {
          analyteCode: "A",
          analyteName: "Sample A",
          value: "5.6",
          unit: "units",
          referenceLow: 4,
          referenceHigh: 6,
          flag: "NORMAL",
          source: "MANUAL",
          resultAt: new Date(),
        },
      ],
    });
    const owner = { patient: patient.id, doctor: doctor.id };
    await DiagnosticOrder.create({
      ...owner,
      testName: "Sample B",
      testType: "PATHOLOGY",
      status: "PENDING",
    });
    await Consultation.create({
      ...owner,
      status: "COMPLETED",
      chiefComplaint: "Sample visit",
      diagnosis: "Test entry only",
      advice: "No clinical use",
      followUpDate: new Date(addClinicDays(date, 7) + "T06:00:00Z"),
      medicines: [
        {
          name: "Example only",
          dosage: "Test entry",
          frequency: "Test schedule",
          duration: "7 days",
          instructions: "No real medicine",
        },
      ],
    });
    for (const days of [2, 1, 0])
      await Vitals.create({
        patient: patient.id,
        recordedBy: doctor.id,
        bloodPressure: "120/80",
        heartRate: 72 + days,
        temperature: 36.6,
        spo2: 98,
        weight: 65,
        height: 170,
        createdAt: new Date(Date.now() - days * 86400000),
      });
    await Appointment.create({
      patient: patient.id,
      doctor: doctor.id,
      status: "CONFIRMED",
      type: "TELECONSULT",
      department: "General Medicine",
      date,
      timeSlot: "10:00",
      slotEndTime: "10:30",
      reason: "Synthetic video visit",
      amount: 0,
      paymentMethod: "CASH",
      paymentStatus: "PENDING_CASH",
    });
    console.log(
      [
        "Local synthetic video visit on " + date + " at 10:00 IST",
        "Patient email " + patientEmail,
        "Doctor name " + doctor.name,
        "Doctor email " + doctorEmail,
        "Empty patient email " + emptyEmail,
        "Password for these local synthetic accounts " + password,
      ].join("\n"),
    );
  } finally {
    await mongoose.disconnect();
  }
}

seed().catch(() => {
  console.error(
    "Couldn’t prepare the synthetic video visit. Check local MongoDB on port 27017.",
  );
  process.exitCode = 1;
});
