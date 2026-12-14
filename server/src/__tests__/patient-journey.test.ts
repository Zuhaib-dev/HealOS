import request from "supertest";
import app from "../app";
import {
  User,
  UserRole,
  ProfessionalProfile,
  DoctorAvailability,
  DiagnosticReport,
} from "../models";
import { sendOtpEmail } from "../utils/mailer";
import { generateToken } from "../services/auth.service";
import {
  mobileSession,
  bookingReceipt,
  availabilityResponse,
  visitDetailResponse,
  libraryDetail,
} from "@healos/shared";

jest.mock("../utils/mailer", () => ({
  sendOtpEmail: jest.fn().mockResolvedValue(true),
}));
const api = request(app);
const root = "/api/v1";
const auth = root + "/auth/mobile";
const visits = root + "/appointments";
const patient = root + "/patient";
const read = (token: string, path: string) =>
  api.get(path).auth(token, { type: "bearer" }).expect(200);

it("shares a fresh mobile account, appointment, bill and published records with web workflows", async () => {
  const account = {
    email: "journey@example.test",
    name: "Synthetic Patient",
    password: "Test!1234567",
  };
  await api
    .post(auth + "/register")
    .send(account)
    .expect(201);
  const verified = await api
    .post(auth + "/verify-otp")
    .send({
      email: account.email,
      otp: jest.mocked(sendOtpEmail).mock.calls.at(-1)![1],
    })
    .expect(200);
  const onboarding = await api
    .put(root + "/onboarding/patient-profile")
    .auth(verified.body.token, { type: "bearer" })
    .send({ dob: "1997-04-06", gender: "OTHER" })
    .expect(200);
  const { token, user } = mobileSession.parse(onboarding.body);
  const mobile = (path: string) => read(token, patient + path);
  expect((await mobile("/next-visit")).body.visit).toBeNull();
  for (const path of ["/appointments", "/appointments?view=history"])
    expect((await mobile(path)).body.visits).toEqual([]);
  for (const kind of ["consultations", "medications", "bills", "reports"])
    expect((await mobile("/library/" + kind)).body.items).toEqual([]);
  expect((await read(token, visits + "/doctors-list")).body.doctors).toEqual(
    [],
  );
  const doctor = await User.create({
    email: "clinician@example.test",
    name: "Synthetic Doctor",
    role: UserRole.DOCTOR,
    isEmailVerified: true,
  });
  const dr = generateToken(doctor.id, doctor.role);
  await ProfessionalProfile.create({
    user: doctor.id,
    requestedRole: doctor.role,
    status: "APPROVED",
    specialization: "General",
    degree: "MD",
    experienceYears: 3,
    licenseNumber: "synthetic",
  });
  const rota = await DoctorAvailability.create({
    doctor: doctor.id,
    weekdays: [0, 1, 2, 3, 4, 5, 6],
    startTime: "09:30",
    endTime: "12:30",
    consultationFee: 350,
  });
  const directory = await read(token, visits + "/doctors-list");
  expect(directory.body.doctors[0]).toMatchObject({
    _id: doctor.id,
    consultationFee: 350,
  });
  const date = "2099-03-04";
  const quote = async () =>
    availabilityResponse.parse(
      (
        await read(
          token,
          visits + "/availability?doctorId=" + doctor.id + "&date=" + date,
        )
      ).body,
    );
  const old = await quote();
  if (!old.available) throw Error("Expected first quote");
  const book = (key: string, fee: number) =>
    api
      .post(visits + "/book")
      .auth(token, { type: "bearer" })
      .set("Idempotency-Key", key)
      .send({
        doctorId: doctor.id,
        reason: "Synthetic visit",
        date,
        expectedFee: fee,
        expectedSlot: "09:30",
      });
  await DoctorAvailability.updateOne(
    { _id: rota.id },
    { consultationFee: 425 },
  );
  await book(old.key, old.consultationFee).expect(409);
  const current = await quote();
  if (!current.available) throw Error("Expected revised quote");
  expect(current.consultationFee).toBe(425);
  const { appointment } = bookingReceipt.parse(
    (await book(current.key, current.consultationFee).expect(201)).body,
  );
  const web = (
    await api
      .post(root + "/auth/login")
      .send(account)
      .expect(200)
  ).body.token;
  for (const [actor, path] of [
    [web, "patient"],
    [dr, "doctor"],
  ] as const) {
    const list = await read(actor, visits + "/" + path);
    expect(list.body.appointments[0]._id).toBe(appointment.id);
  }
  const detail = async () =>
    visitDetailResponse.parse(
      (await mobile("/appointments/" + appointment.id)).body,
    ).visit;
  expect((await detail()).canRequestChange).toBe(true);
  const change = await api
    .put(visits + "/" + appointment.id + "/change")
    .auth(token, { type: "bearer" })
    .send({ action: "CANCEL" })
    .expect(200);
  expect((await detail()).changeState).toBe("WAITING");
  await api
    .put(visits + "/" + appointment.id + "/change")
    .auth(token, { type: "bearer" })
    .send({ action: "WITHDRAW", key: change.body.request.key })
    .expect(200);
  expect((await detail()).changeState).toBeUndefined();
  await api
    .put(visits + "/" + appointment.id + "/status")
    .auth(dr, { type: "bearer" })
    .send({ status: "CONFIRMED" })
    .expect(200);
  expect((await detail()).status).toBe("CONFIRMED");
  const bill = (await mobile("/library/bills")).body.items[0];
  expect((await mobile("/library/bills/" + bill.id)).body.due).toBe(42500);
  const consultation = await api
    .post(root + "/doctor/consultations")
    .auth(dr, { type: "bearer" })
    .send({
      patientId: user.id,
      appointmentId: appointment.id,
      chiefComplaint: "Example",
      diagnosis: "Synthetic",
      status: "COMPLETED",
      medicines: [
        {
          name: "Test item",
          dosage: "Demo",
          frequency: "Demo",
          duration: "Demo",
        },
      ],
    })
    .expect(200);
  const record = consultation.body.data.consultation._id;
  expect(
    libraryDetail.parse((await mobile("/library/medications/" + record)).body),
  ).toMatchObject({ medicines: [{ name: "Test item" }] });
  expect(
    (await mobile("/library/consultations/" + record)).body.diagnosis,
  ).toBe("Synthetic");
  expect((await detail()).canRequestChange).toBe(false);
  expect(
    (await mobile("/appointments?view=history")).body.visits[0].status,
  ).toBe("COMPLETED");
  expect((await mobile("/next-visit")).body.visit).toBeNull();
  const report = await DiagnosticReport.create({
    patient: user.id,
    state: "pending sign",
    title: "Synthetic report",
  });
  expect((await mobile("/library/reports")).body.items).toEqual([]);
  await DiagnosticReport.updateOne({ _id: report.id }, { state: "verified" });
  expect((await mobile("/library/reports")).body.items[0].id).toBe(report.id);
});
