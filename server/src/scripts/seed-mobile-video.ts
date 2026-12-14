import { randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import mongoose from "mongoose";
import {
  Appointment,
  PatientProfile,
  ProfessionalProfile,
  User,
  UserRole,
} from "../models/index.js";
import { addClinicDays, getClinicDateKey } from "../utils/clinic-date.js";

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
