import { createHmac, randomUUID } from "node:crypto";
import jwt from "jsonwebtoken";
import { z } from "zod";
import type { RequestHandler } from "express";
import { callAccess, visitId } from "@healos/shared";
import { Appointment, PatientProfile } from "../models/index.js";
import { envConfig } from "../config/env.js";
import { logAudit } from "../utils/audit.js";

export const mobileCallAudience = "healos-mobile-call";
export const mobileCallClaims = z.object({
  aud: z.literal(mobileCallAudience),
  userId: visitId,
  sid: visitId,
  appointmentId: visitId,
  tokenVersion: z.number().int(),
  exp: z.number().int(),
});
export const callableVisit = {
  type: "TELECONSULT",
  status: { $in: ["CONFIRMED", "IN_PROGRESS"] },
  paymentStatus: { $ne: "PENDING_ONLINE" },
};
export function mobileVideoEnabled() {
  if (envConfig.MOBILE_VIDEO === "pilot") {
    return envConfig.NODE_ENV !== "production";
  }
  return (
    envConfig.MOBILE_VIDEO === "on" &&
    envConfig.MOBILE_VIDEO_TURN_URL?.startsWith("turns:") === true &&
    Boolean(envConfig.MOBILE_VIDEO_TURN_SECRET)
  );
}

const expiresIn = 30 * 60;
function visitIceServers() {
  const {
    MOBILE_VIDEO_STUN_URL: stun,
    MOBILE_VIDEO_TURN_URL: turn,
    MOBILE_VIDEO_TURN_SECRET: secret,
  } = envConfig;
  const iceServers: Array<{
    urls: string;
    username?: string;
    credential?: string;
  }> = [];
  if (stun) iceServers.push({ urls: stun });
  if (turn && secret) {
    const username =
      Math.floor(Date.now() / 1000 + expiresIn) + ":" + randomUUID();
    iceServers.push({
      urls: turn,
      username,
      credential: createHmac("sha1", secret).update(username).digest("base64"),
    });
  }
  return iceServers;
}

// The browser and phone can share the same short-lived relay credentials
// mechanism without shipping relay secrets to either client.
export const webCallRelay: RequestHandler = async (req, res) => {
  const id = visitId.safeParse(req.params.id);
  const user = req.user!;
  if (
    req.mobileSessionId ||
    !id.success ||
    !user.isEmailVerified ||
    !(await Appointment.exists({
      ...callableVisit,
      _id: id.data,
      [user.role === "DOCTOR" ? "doctor" : "patient"]: user.id,
    }))
  ) {
    res.sendStatus(404);
    return;
  }
  res.json({
    success: true,
    iceServers: mobileVideoEnabled() ? visitIceServers() : [],
  });
};

export const openMobileCall: RequestHandler = async (req, res) => {
  const user = req.user!;
  const id = visitId.safeParse(req.params.id);
  if (!id.success) {
    res.sendStatus(404);
    return;
  }
  if (!req.mobileSessionId || !mobileVideoEnabled()) {
    res.sendStatus(403);
    return;
  }
  if (
    !(await Appointment.exists({
      ...callableVisit,
      _id: id.data,
      patient: user.id,
    })) ||
    !(await PatientProfile.exists({ user: user.id, isComplete: true }))
  ) {
    res.sendStatus(404);
    return;
  }
  const ticket = jwt.sign(
    {
      userId: user.id,
      sid: req.mobileSessionId,
      appointmentId: id.data,
      tokenVersion: user.tokenVersion ?? 0,
    },
    envConfig.JWT_SECRET,
    {
      algorithm: "HS256",
      audience: mobileCallAudience,
      expiresIn,
    },
  );
  const iceServers = visitIceServers();
  const actor = createHmac("sha256", envConfig.JWT_REFRESH_SECRET)
    .update("mobile-call:" + user.id)
    .digest("hex");
  await logAudit(actor, "Mobile video access", "self");
  res.json(callAccess.parse({ success: true, ticket, iceServers }));
};
