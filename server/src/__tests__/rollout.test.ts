import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { io, type Socket } from "socket.io-client";
import request from "supertest";
import { Types } from "mongoose";
import app from "../app";
import { envConfig } from "../config/env";
import { User, UserRole, PatientProfile, Appointment } from "../models";
import { Notification } from "../models/notification.model";
import { generateToken } from "../services/auth.service";
import { startSession } from "../services/mobile-session.service";
import { getIO, initSocketIO } from "../socket";

async function account(role = UserRole.PATIENT) {
  const user = await User.create({
    email: new Types.ObjectId() + "@example.test",
    name: "Synthetic account",
    role,
    isEmailVerified: true,
  });
  if (role === UserRole.PATIENT)
    await PatientProfile.create({ user: user.id, isComplete: true });
  return { user, web: generateToken(user.id, role) };
}
const api = request(app);
const get = (token: string, path = "/patient/notices") =>
  api.get("/api/v1" + path).auth(token, { type: "bearer" });
it("checks announcement audience on every open and keeps native checkout closed", async () => {
  const { user } = await account(),
    { token } = (await startSession(user))!;
  const create = (targetGroup: string) =>
    Notification.create({
      sender: user.id,
      title: "Sample",
      message: "private notice",
      targetGroup,
    });
  const visible = await create("PATIENTS");
  await create("EVERYONE");
  const hidden = await create("DOCTORS");
  await create("SPECIFIC");
  const page = await get(token)
    .expect(200)
    .expect("Cache-Control", /no-store/);
  expect(page.body.notices).toHaveLength(2);
  expect(page.text).not.toContain("private");
  const open = (id: string) => get(token, "/patient/notices/" + id);
  await open(hidden.id).expect(404);
  const web = generateToken(user.id, user.role);
  const read = (id: string) =>
    api
      .put("/api/v1/notifications/" + id + "/read")
      .auth(web, { type: "bearer" });
  await read(hidden.id).expect(404);
  await read(visible.id).expect(200);
  await api
    .put("/api/v1/notifications/read-all")
    .auth(web, { type: "bearer" })
    .expect(200);
  expect((await Notification.findById(hidden.id))?.readBy).toHaveLength(0);
  const inbox = await get(web, "/notifications").expect(200);
  expect(inbox.body.data).toHaveLength(2);
  expect(inbox.body.data[0].isRead).toBe(true);
  await open(visible.id).expect(200);
  await Notification.updateOne({ _id: visible.id }, { targetGroup: "DOCTORS" });
  await open(visible.id).expect(404);
  await get(token, "/notifications").expect(403);
  for (const route of ["create-order", "verify"])
    await api
      .post("/api/v1/payment/" + route)
      .auth(token, { type: "bearer" })
      .send({ amount: 1 })
      .expect(403);
  await PatientProfile.updateOne({ user: user.id }, { isComplete: false });
  await get(token).expect(403);
});

it("pauses issued tokens and refresh without disrupting the web, allows rollback and logout", async () => {
  await api
    .get("/ready")
    .expect(200)
    .expect("Cache-Control", /no-store/);
  const { user, web } = await account();
  const { token, refreshToken } = (await startSession(user))!;
  const previous = envConfig.MOBILE_ACCESS,
    ids = envConfig.MOBILE_PILOT_IDS;
  try {
    envConfig.MOBILE_ACCESS = "pilot";
    envConfig.MOBILE_PILOT_IDS = "";
    await get(token).expect(503);
    await api
      .post("/api/v1/auth/mobile/refresh")
      .send({ refreshToken })
      .expect(503);
    envConfig.MOBILE_PILOT_IDS = user.id;
    await get(token).expect(200);
    envConfig.MOBILE_ACCESS = "off";
    await get(token).expect(503);
    await get(web, "/patient/appointments").expect(200);
    await api.post("/api/v1/auth/mobile/login").send({}).expect(503);
    await api
      .post("/api/v1/auth/mobile/logout")
      .send({ refreshToken })
      .expect(204);
    envConfig.MOBILE_ACCESS = "all";
    await get(token).expect(401);
  } finally {
    envConfig.MOBILE_ACCESS = previous;
    envConfig.MOBILE_PILOT_IDS = ids;
  }
});

function waitFor(socket: Socket, event: string) {
  return new Promise<unknown>((resolve, reject) => {
    const timer = setTimeout(() => reject(Error("No " + event)), 4000);
    socket.once(event, (value: unknown) => {
      clearTimeout(timer);
      resolve(value);
    });
  });
}
it("rejects invalid handshakes, isolates patients and teleconsults and rechecks passive recipients", async () => {
  const http = createServer();
  const gateway = initSocketIO(http);
  const clients: Socket[] = [];
  try {
    await new Promise<void>((resolve) => http.listen(0, "127.0.0.1", resolve));
    const url = "http://127.0.0.1:" + (http.address() as AddressInfo).port;
    async function connect(
      token: string,
      ok = true,
      Origin = "http://localhost:3000",
    ) {
      const client = io(url, {
        autoConnect: false,
        forceNew: true,
        transports: ["websocket"],
        extraHeaders: { Origin },
        reconnection: false,
        auth: { token },
      });
      clients.push(client);
      const ready = waitFor(client, ok ? "connect" : "connect_error");
      client.connect();
      await ready;
      return client;
    }
    const a = await account(),
      b = await account(),
      d = await account(UserRole.DOCTOR);
    await connect("", false);
    await connect((await startSession(a.user))!.token, false);
    await connect(a.web, false, "https://unrelated.example.test");
    const patient = await connect(a.web),
      other = await connect(b.web),
      doctor = await connect(d.web);
    const appointment = await Appointment.create({
      patient: a.user.id,
      doctor: d.user.id,
      type: "TELECONSULT",
      status: "CONFIRMED",
      department: "Demo",
      timeSlot: "11:00",
      date: "2099-01-01",
      reason: "Demo",
    });
    const received: string[] = [];
    other.onAny((event: string) => received.push(event));
    other.emit("join:user", a.user.id);
    other.emit("join:role", "DOCTOR");
    other.emit("webrtc:join_call", appointment.id);
    patient.emit("chat:send_message", { text: "private" });
    const ready = waitFor(patient, "webrtc:room_state");
    patient.emit("webrtc:join_call", appointment.id);
    expect(await ready).toEqual({ participantPresent: false });
    const joined = waitFor(doctor, "webrtc:room_state");
    doctor.emit("webrtc:join_call", appointment.id);
    expect(await joined).toEqual({ participantPresent: true });
    const offer = waitFor(doctor, "webrtc:offer");
    patient.emit("webrtc:offer", {
      appointmentId: appointment.id,
      offer: { type: "offer", sdp: "demo" },
    });
    expect(await offer).toMatchObject({ senderId: a.user.id });
    const hint = waitFor(patient, "appointment_updated");
    getIO().emit("appointment_updated", {
      appointmentId: appointment.id,
      reason: "private",
    });
    expect(await hint).toEqual({});
    const notice = waitFor(patient, "notification:new");
    getIO()
      .to("user:" + a.user.id)
      .emit("notification:new", { title: "private title", message: "private" });
    expect(await notice).toEqual({});
    const disconnected = waitFor(patient, "disconnect");
    await User.updateOne({ _id: a.user.id }, { $inc: { tokenVersion: 1 } });
    getIO()
      .to("user:" + a.user.id)
      .emit("notification:new", { message: "private" });
    await disconnected;
    expect(received).toEqual([]);
  } finally {
    for (const client of clients) client.disconnect();
    await gateway.close();
  }
});
