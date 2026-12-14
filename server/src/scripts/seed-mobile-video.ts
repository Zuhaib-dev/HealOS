import { mkdir, writeFile } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import mongoose from "mongoose";
import {
  Appointment,
  DiagnosticReport,
  DoctorAvailability,
  Invoice,
  PatientProfile,
  ProfessionalProfile,
  User,
  UserRole,
} from "../models/index.js";
import { addClinicDays, getClinicDateKey } from "../utils/clinic-date.js";

// A minimal two-page PDF with no patient content.
function reportFixture() {
  let body = "%PDF-1.4\n";
  const offsets: number[] = [];
  for (const definition of [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>",
    ...["120 180", "180 120"].map(
      (size) =>
        "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 " +
        size +
        "] /Resources << >> >>",
    ),
  ]) {
    offsets.push(body.length);
    body += offsets.length + " 0 obj\n" + definition + "\nendobj\n";
  }
  const xref = body.length;
  body +=
    "xref\n0 5\n0000000000 65535 f \n" +
    offsets
      .map((offset) => String(offset).padStart(10, "0") + " 00000 n \n")
      .join("");
  return (
    body +
    "trailer\n<< /Size 5 /Root 1 0 R >>\nstartxref\n" +
    xref +
    "\n%%EOF\n"
  );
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
    const doctor = await User.create({
      name: "Synthetic Video Doctor",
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
    const filename = "synthetic-patient-" + suffix + ".pdf";
    await mkdir("uploads/reports", { recursive: true });
    await writeFile("uploads/reports/" + filename, reportFixture(), {
      flag: "wx",
      mode: 0o600,
    });
    await DiagnosticReport.create({
      patient: patient.id,
      title: "Synthetic two-page report",
      state: "verified",
      localFileName: filename,
      findings: "Synthetic report for testing viewing and sharing.",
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
        "Doctor email " + doctorEmail,
        "Password for these two local test accounts " + password,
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
