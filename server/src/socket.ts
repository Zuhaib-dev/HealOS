import type { Server as HttpServer } from "node:http";
import { Server, type Socket } from "socket.io";
import jwt from "jsonwebtoken";
import { z } from "zod";
import { MobileSession } from "./models/mobile-session.model.js";
import { mobileAllowed } from "./services/mobile-session.service.js";
import {
  callableVisit,
  mobileCallClaims,
  mobileVideoEnabled,
} from "./services/mobile-call.service.js";
import { envConfig } from "./config/env.js";
import {
  Appointment,
  DiagnosticOrder,
  Invoice,
  PatientProfile,
  User,
  UserRole,
} from "./models/index.js";

let active: Server | undefined;
const objectId = z.string().regex(/^[a-f0-9]{24}$/);
const claims = z.object({
  userId: objectId,
  role: z.nativeEnum(UserRole),
  tokenVersion: z.number().int(),
  exp: z.number(),
  aud: z.never().optional(),
  sid: z.never().optional(),
});
type Identity = z.infer<typeof claims>;
const updateClaims = claims.extend({
  role: z.literal(UserRole.PATIENT),
  sid: objectId,
  aud: z.literal("healos-patient"),
});
async function currentUpdates(socket: Socket) {
  if (!socket.data.updateSid) return true;
  const auth = identity(socket);
  if (!mobileAllowed(auth.userId)) return false;
  const [session, profile] = await Promise.all([
    MobileSession.exists({
      _id: socket.data.updateSid,
      user: auth.userId,
      role: UserRole.PATIENT,
      tokenVersion: auth.tokenVersion,
      expiresAt: { $gt: new Date() },
    }),
    PatientProfile.exists({ user: auth.userId, isComplete: true }),
  ]);
  return Boolean(session && profile);
}
type MobileCall = z.infer<typeof mobileCallClaims>;
const mobileCall = (socket: Socket): MobileCall | undefined =>
  socket.data.mobileCall;
async function currentMobileCall(socket: Socket) {
  const call = mobileCall(socket);
  if (!call) return true;
  if (!mobileVideoEnabled() || !mobileAllowed(call.userId)) return false;
  const [session, profile, visit] = await Promise.all([
    MobileSession.exists({
      _id: call.sid,
      user: call.userId,
      role: UserRole.PATIENT,
      tokenVersion: call.tokenVersion,
      expiresAt: { $gt: new Date() },
    }),
    PatientProfile.exists({ user: call.userId, isComplete: true }),
    Appointment.exists({
      ...callableVisit,
      _id: call.appointmentId,
      patient: call.userId,
    }),
  ]);
  return Boolean(session && profile && visit);
}
function identity(socket: Socket): Identity {
  return socket.data.identity;
}
function current(
  socket: Socket,
  user?: { role: UserRole; tokenVersion?: number; isEmailVerified: boolean },
) {
  const auth = identity(socket);
  return (
    user?.isEmailVerified &&
    user.role === auth.role &&
    user.tokenVersion === auth.tokenVersion &&
    auth.exp > Date.now() / 1000
  );
}

// Check current roles and revocations in one query per delivery, including idle receivers.
async function authorized(sockets: Socket[]) {
  if (!sockets.length) return [];
  const users = await User.find({
    _id: { $in: sockets.map((s) => identity(s).userId) },
  })
    .select("role tokenVersion isEmailVerified")
    .lean();
  const byId = new Map(users.map((u) => [String(u._id), u]));
  const results = await Promise.all(
    sockets.map(async (s) => {
      if (
        !current(s, byId.get(identity(s).userId)) ||
        !(await currentMobileCall(s)) ||
        !(await currentUpdates(s))
      ) {
        s.disconnect(true);
        return false;
      }
      return s.connected;
    }),
  );
  return sockets.filter((_socket, index) => results[index]);
}

const signal = z.discriminatedUnion("type", [
  z.object({ type: z.literal("offer"), sdp: z.string().max(64000) }),
  z.object({ type: z.literal("answer"), sdp: z.string().max(64000) }),
]);
const ice = z.object({
  candidate: z.string().max(4096),
  sdpMid: z.string().max(128).nullish(),
  sdpMLineIndex: z.number().int().nullish(),
  usernameFragment: z.string().max(256).nullish(),
});
function enableCalls(server: Server, socket: Socket) {
  // Serialize join, signal and leave so late lookups can't rejoin a closed call.
  let pending = Promise.resolve();
  let count = 0;
  function listen(event: string, action: (input: unknown) => Promise<void>) {
    socket.on("webrtc:" + event, (input: unknown) => {
      if (++count > 64) {
        socket.disconnect(true);
        return;
      }
      pending = pending
        .then(async () => {
          if (socket.connected) await action(input);
        })
        .catch(() => {
          socket.disconnect(true);
        })
        .finally(() => {
          count--;
        });
    });
  }
  async function participants(id: string) {
    if (mobileCall(socket) && mobileCall(socket)?.appointmentId !== id) return;
    const appointment = await Appointment.findOne({
      _id: id,
      type: "TELECONSULT",
      status: { $in: ["CONFIRMED", "IN_PROGRESS"] },
      paymentStatus: { $ne: "PENDING_ONLINE" },
    })
      .select("patient doctor")
      .lean();
    if (!appointment) return;
    const member = (s: Socket) => {
      const { role, userId } = identity(s);
      return (
        (role === "PATIENT" && userId === String(appointment.patient)) ||
        (role === "DOCTOR" && userId === String(appointment.doctor))
      );
    };
    if (!member(socket)) return;
    const peers = Array.from(
      server.sockets.adapter.rooms.get("call:" + id) ?? [],
    )
      .map((key) => server.sockets.sockets.get(key))
      .filter(
        (s): s is Socket =>
          !!s && member(s) && identity(s).role !== identity(socket).role,
      );
    const valid = await authorized([socket, ...peers]);
    if (!valid.includes(socket)) return;
    return valid.filter((s) => s !== socket && s.rooms.has("call:" + id));
  }
  listen("join_call", async (value) => {
    const id = objectId.parse(value);
    if (!(await participants(id)) || !socket.connected) return;
    for (const room of socket.rooms)
      if (room.startsWith("call:")) await socket.leave(room);
    await socket.join("call:" + id);
    const peers = await participants(id);
    if (!peers || !socket.connected) {
      await socket.leave("call:" + id);
      return;
    }
    for (const peer of peers)
      peer.emit("webrtc:user_joined", identity(socket).userId);
    socket.emit("webrtc:room_state", { participantPresent: peers.length > 0 });
  });
  for (const key of ["offer", "answer", "candidate"] as const) {
    const event = key === "candidate" ? "ice_candidate" : key;
    listen(event, async (value) => {
      const body = z
        .object({ appointmentId: objectId })
        .passthrough()
        .parse(value);
      if (key === "offer" && mobileCall(socket)) return;
      if (!socket.rooms.has("call:" + body.appointmentId)) return;
      const payload =
        key === "candidate" ? ice.parse(body[key]) : signal.parse(body[key]);
      if ("type" in payload && payload.type !== key) return;
      const peers = await participants(body.appointmentId);
      if (!peers || !socket.connected) return;
      for (const peer of peers)
        peer.emit("webrtc:" + event, {
          [key]: payload,
          senderId: identity(socket).userId,
        });
    });
  }
  listen("leave_call", async (value) => {
    const id = objectId.parse(value);
    if (!socket.rooms.has("call:" + id)) return;
    await socket.leave("call:" + id);
    for (const peer of (await participants(id)) ?? [])
      peer.emit("webrtc:user_left", identity(socket).userId);
  });
  socket.on("disconnecting", () => {
    const ids = Array.from(socket.rooms)
      .filter((room) => room.startsWith("call:"))
      .map((room) => room.slice(5));
    const { role, userId } = identity(socket);
    for (const id of ids) {
      const peerIds = Array.from(
        server.sockets.adapter.rooms.get("call:" + id) ?? [],
      );
      const peers = peerIds
        .map((key) => server.sockets.sockets.get(key))
        .filter((peer): peer is Socket =>
          Boolean(peer && peer !== socket && identity(peer).role !== role),
        );
      void Appointment.findById(id)
        .select("patient doctor")
        .lean()
        .then(async (appointment) => {
          if (!appointment) return;
          for (const peer of await authorized(peers)) {
            const expected =
              role === "PATIENT" ? appointment.doctor : appointment.patient;
            if (String(expected) === identity(peer).userId)
              peer.emit("webrtc:user_left", userId);
          }
        })
        .catch(() => undefined);
    }
  });
}

export function initSocketIO(http: HttpServer) {
  const origins =
    envConfig.NODE_ENV === "production"
      ? [new URL(envConfig.CLIENT_URL).origin]
      : [
          "http://localhost:3000",
          "http://127.0.0.1:3000",
          ...(envConfig.DEV_WEB_ORIGIN ? [envConfig.DEV_WEB_ORIGIN] : []),
        ];
  const server = new Server(http, {
    cors: { origin: origins, credentials: true },
    maxHttpBufferSize: 96000,
  });
  active = server;
  server.use(async (socket, next) => {
    try {
      const { origin, cookie } = socket.handshake.headers;
      const updates = socket.handshake.auth?.patientUpdates;
      if (updates !== undefined) {
        if (typeof updates !== "string" || updates.length > 2048) throw Error();
        const { sid, userId, role, exp, tokenVersion } = updateClaims.parse(
          jwt.verify(updates, envConfig.JWT_SECRET, {
            audience: "healos-patient",
            algorithms: ["HS256"],
          }),
        );
        socket.data.identity = { userId, role, exp, tokenVersion };
        socket.data.updateSid = sid;
        const user = await User.findById(userId)
          .select("role tokenVersion isEmailVerified")
          .lean();
        if (
          !current(socket, user ?? undefined) ||
          !(await currentUpdates(socket))
        )
          throw Error();
        next();
        return;
      }
      const ticket = socket.handshake.auth?.callTicket;
      if (ticket !== undefined) {
        if (typeof ticket !== "string" || ticket.length > 2048) throw Error();
        const call = mobileCallClaims.parse(
          jwt.verify(ticket, envConfig.JWT_SECRET, {
            audience: "healos-mobile-call",
            algorithms: ["HS256"],
          }),
        );
        socket.data.mobileCall = call;
        socket.data.identity = {
          userId: call.userId,
          tokenVersion: call.tokenVersion,
          role: UserRole.PATIENT,
          exp: call.exp,
        };
        const user = await User.findById(call.userId)
          .select("role tokenVersion isEmailVerified")
          .lean();
        if (
          !current(socket, user ?? undefined) ||
          !(await currentMobileCall(socket))
        )
          throw Error();
        next();
        return;
      }
      if (!origin || !origins.includes(origin)) throw Error();
      const raw =
        socket.handshake.auth?.token ??
        cookie?.match(/(?:^|;\s*)healos_token=([^;]+)/)?.[1];
      if (typeof raw !== "string") throw Error();
      const auth = claims.parse(
        jwt.verify(decodeURIComponent(raw), envConfig.JWT_SECRET, {
          algorithms: ["HS256"],
        }),
      );
      socket.data.identity = auth;
      const user = await User.findById(auth.userId)
        .select("role tokenVersion isEmailVerified")
        .lean();
      if (!current(socket, user ?? undefined)) throw Error();
      next();
    } catch {
      next(new Error("Sign in required"));
    }
  });
  server.on("connection", (socket) => {
    const auth = identity(socket);
    if (socket.data.updateSid) {
      void socket.join("user:" + auth.userId);
      const expiry = setTimeout(
        () => socket.disconnect(true),
        Math.max(0, auth.exp * 1000 - Date.now()),
      );
      socket.once("disconnect", () => clearTimeout(expiry));
      return;
    }
    if (mobileCall(socket)) {
      // Media peers also close when the session or visit is revoked while idle.
      let checking = false;
      const check = setInterval(() => {
        if (checking) return;
        checking = true;
        void authorized([socket])
          .catch(() => socket.disconnect(true))
          .finally(() => {
            checking = false;
          });
      }, 15_000);
      socket.once("disconnect", () => clearInterval(check));
    } else {
      void socket.join(["user:" + auth.userId, auth.role.toLowerCase()]);
    }
    enableCalls(server, socket);
  });
  return server;
}

// Controllers can request invalidation hints only. Never forward their documents.
async function notify(
  server: Server,
  rooms: string[],
  event: string,
  input: unknown,
) {
  const data = (input ?? {}) as Record<string, unknown>;
  const targets = new Set(rooms);
  let payload: unknown = {};
  if (event === "admin:data_changed") {
    targets.clear();
    targets.add("admin");
    const resources = data.resources ?? data.types;
    payload = {
      resources: Array.isArray(resources)
        ? resources.filter(
            (x) => typeof x === "string" && /^[a-z_-]{1,40}$/i.test(x),
          )
        : [],
    };
  } else if (event.startsWith("invoice_")) {
    // Only the servicing department needs the invoice key to match its pending payment dialog.
    const id = data.invoiceId ?? (data.invoice as { _id?: unknown })?._id;
    const row = await Invoice.findById(id)
      .select("patient pharmacySale diagnosticOrder status")
      .lean();
    if (!row) return;
    const order = row.diagnosticOrder
      ? await DiagnosticOrder.findById(row.diagnosticOrder)
          .select("testType")
          .lean()
      : null;
    const department = order
      ? order.testType === "PATHOLOGY"
        ? "lab_technician"
        : "radiologist"
      : row.pharmacySale
        ? "pharmacist"
        : null;
    if (!rooms.length) {
      if (row.patient) targets.add("user:" + row.patient);
      targets.add("receptionist");
      if (department) targets.add(department);
    }
    if (event === "invoice_paid" && row.status === "PAID" && department)
      payload = { invoiceId: String(row._id), department };
  } else if (!rooms.length) {
    if (event === "notification:new" && data.targetGroup === "EVERYONE") {
      for (const role of Object.values(UserRole))
        targets.add(role.toLowerCase());
    } else if (
      event === "appointment_updated" ||
      event === "appointment_created"
    ) {
      const row = await Appointment.findById(data.appointmentId)
        .select("doctor patient")
        .lean();
      if (!row) return;
      targets.add("user:" + row.doctor);
      targets.add("user:" + row.patient);
      targets.add("receptionist");
    } else if (event.startsWith("emergency:")) {
      targets.add("emergency_doctor");
      targets.add("nurse");
    } else if (event.startsWith("reception:")) targets.add("receptionist");
    else if (event.startsWith("prescription_") || event === "inventory_updated")
      targets.add("pharmacist");
    else if (event === "order_created") {
      targets.add("lab_technician");
      targets.add("radiologist");
    } else if (
      ["consultation_saved", "note_created", "handover_created"].includes(event)
    ) {
      targets.add("doctor");
      targets.add("nurse");
    } else if (
      [
        "appointment_slot_released",
        "appointment_slot_reserved",
        "doctor_availability_updated",
      ].includes(event)
    ) {
      targets.add("patient");
      targets.add("doctor");
      targets.add("receptionist");
    } else return;
  }
  const sockets = new Set<Socket>();
  for (const room of targets) {
    for (const key of server.sockets.adapter.rooms.get(room) ?? []) {
      const socket = server.sockets.sockets.get(key);
      if (socket) sockets.add(socket);
    }
  }
  for (const socket of await authorized([...sockets])) {
    if (socket.data.updateSid) {
      socket.emit("patient:refresh");
      continue;
    }
    if (event === "invoice_paid") {
      const payment = payload as { invoiceId?: string; department?: string };
      socket.emit(
        event,
        payment.department === identity(socket).role.toLowerCase()
          ? { invoiceId: payment.invoiceId }
          : {},
      );
    } else socket.emit(event, payload);
  }
}

type Channel = {
  to: (room: string) => Channel;
  emit: (event: string, data?: unknown) => void;
};
function channel(server: Server, rooms: string[] = []): Channel {
  return {
    to: (room: string): Channel => channel(server, [...rooms, room]),
    emit: (event: string, data?: unknown) => {
      void notify(server, rooms, event, data).catch(() => {
        /* Realtime hints are best effort. */
      });
    },
  };
}
export function patientChanged(patient: string) {
  if (active) channel(active, ["user:" + patient]).emit("patient:refresh");
}
export function getIO() {
  if (!active) throw new Error("Socket.IO has not been initialized");
  return {
    ...channel(active),
    engine: { clientsCount: active.engine.clientsCount },
  };
}
export function emitUserRoleUpdated(userId: string, _newRole: string) {
  if (!active) return;
  active.in("user:" + userId).disconnectSockets(true);
  emitAdminDataChanged(["users", "staff", "roles"], "role_updated");
}
export function emitNewOnboardingRequest(_request: unknown) {
  if (!active) return;
  getIO().to("admin").emit("onboarding:new_request");
  emitAdminDataChanged(["approvals", "staff"], "onboarding_created");
}
export function emitAdminDataChanged(resources: string[], _reason: string) {
  if (active) getIO().to("admin").emit("admin:data_changed", { resources });
}
