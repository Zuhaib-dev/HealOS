import { randomBytes, createHash } from "node:crypto";
import { Types } from "mongoose";
import jwt from "jsonwebtoken";
import { mobileIdentity, mobileSession } from "@healos/shared";
import { envConfig } from "../config/env.js";
import { User, UserRole, PatientProfile, type IUser } from "../models/index.js";
import { MobileSession } from "../models/mobile-session.model.js";

const accessSeconds = 10 * 60;
const audience = "healos-patient-refresh";
const digest = (value: string) =>
  createHash("sha256").update(value).digest("hex");

export function mobileMode() {
  return (
    envConfig.MOBILE_ACCESS ??
    (envConfig.NODE_ENV === "production" ? "off" : "all")
  );
}
export function mobileAllowed(id: string) {
  const mode = mobileMode();
  return (
    mode === "all" ||
    (mode === "pilot" &&
      envConfig.MOBILE_PILOT_IDS.split(",").some(
        (value) => value.trim() === id,
      ))
  );
}
export function mobileEligible(user: IUser) {
  return (
    user.isEmailVerified &&
    (user.role === UserRole.USER || user.role === UserRole.PATIENT)
  );
}

export async function identity(user: IUser) {
  const complete =
    user.role === UserRole.PATIENT &&
    Boolean(await PatientProfile.exists({ user: user._id, isComplete: true }));
  return mobileIdentity.parse({
    id: String(user._id),
    role: user.role,
    isEmailVerified: user.isEmailVerified,
    profileComplete: complete,
  });
}

function newRefresh(sid: string, expiresAt: Date) {
  return jwt.sign(
    { sid, exp: Math.floor(expiresAt.getTime() / 1000) },
    envConfig.JWT_REFRESH_SECRET,
    {
      algorithm: "HS256",
      audience,
      jwtid: randomBytes(32).toString("base64url"),
    },
  );
}

function refreshId(value: unknown) {
  if (typeof value !== "string" || value.length > 1024) return null;
  try {
    const payload = jwt.verify(value, envConfig.JWT_REFRESH_SECRET, {
      algorithms: ["HS256"],
      audience,
    });
    if (
      typeof payload !== "string" &&
      typeof payload.sid === "string" &&
      /^[a-f0-9]{24}$/.test(payload.sid)
    )
      return payload.sid as string;
  } catch {
    /* expired or invalid */
  }
  return null;
}

async function credentials(user: IUser, sid: string, refreshToken: string) {
  const token = jwt.sign(
    {
      userId: String(user._id),
      role: user.role,
      tokenVersion: user.tokenVersion ?? 0,
      sid,
    },
    envConfig.JWT_SECRET,
    {
      algorithm: "HS256",
      expiresIn: accessSeconds,
      audience: "healos-patient",
    },
  );
  return mobileSession.parse({
    success: true,
    token,
    refreshToken,
    expiresIn: accessSeconds,
    user: await identity(user),
  });
}

export async function startSession(user: IUser) {
  if (!mobileAllowed(user.id) || !mobileEligible(user)) return null;
  const _id = new Types.ObjectId();
  const expiresAt = new Date(
    Date.now() + envConfig.MOBILE_SESSION_DAYS * 86400000,
  );
  const refreshToken = newRefresh(String(_id), expiresAt);
  await MobileSession.create({
    _id,
    user: user._id,
    role: user.role,
    tokenVersion: user.tokenVersion ?? 0,
    expiresAt,
    refreshHash: digest(refreshToken),
  });
  return credentials(user, String(_id), refreshToken);
}

export async function rotateSession(value: unknown) {
  const sid = refreshId(value);
  if (!sid || typeof value !== "string") return null;
  const session = await MobileSession.findOne({
    _id: sid,
    expiresAt: { $gt: new Date() },
  }).lean();
  if (!session) return null;
  const user = await User.findById(session.user).select(
    "role tokenVersion isEmailVerified",
  );
  if (
    !user ||
    !mobileEligible(user) ||
    user.role !== session.role ||
    user.tokenVersion !== session.tokenVersion
  ) {
    await MobileSession.deleteOne({ _id: sid });
    return null;
  }
  if (!mobileAllowed(user.id)) return "paused" as const;
  const next = newRefresh(sid, session.expiresAt);
  const result = await MobileSession.updateOne(
    { _id: sid, refreshHash: digest(value), expiresAt: { $gt: new Date() } },
    { $set: { refreshHash: digest(next) } },
  );
  if (result.modifiedCount !== 1) {
    // Only a signed, previously issued credential can reach this point.
    // A second use revokes the entire sign-in, including the winner of a race.
    await MobileSession.deleteOne({ _id: sid });
    return null;
  }
  return credentials(user, sid, next);
}

export async function endSession(value: unknown) {
  const sid = refreshId(value);
  if (sid) await MobileSession.deleteOne({ _id: sid });
}
