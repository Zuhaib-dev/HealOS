import { createHmac } from "node:crypto";
import type { RequestHandler } from "express";
import { AuthWindow } from "../models/mobile-session.model.js";
import { envConfig } from "../config/env.js";
import rateLimit from "express-rate-limit";
import { StatusCodes } from "http-status-codes";

const authLimitResponse = {
  success: false,
  message: "Too many authentication attempts. Please try again later.",
};

export const authRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  statusCode: StatusCodes.TOO_MANY_REQUESTS,
  message: authLimitResponse,
  skip: () => process.env.NODE_ENV === "test",
});

export const otpRateLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 5,
  standardHeaders: true,
  legacyHeaders: false,
  statusCode: StatusCodes.TOO_MANY_REQUESTS,
  message: {
    success: false,
    message: "Too many OTP requests. Please wait before trying again.",
  },
  skip: () => process.env.NODE_ENV === "test",
});

// Use the shared database for limits across processes. Neither addresses nor
// client IPs are stored in the counters. TTL is only a cleanup mechanism.
export function accountLimit(kind: "send" | "code" | "login"): RequestHandler {
  return async (req, res, next) => {
    const email = req.body?.email;
    if (typeof email !== "string" || !email.trim() || email.length > 254) {
      res
        .status(400)
        .json({ success: false, message: "Invalid email address." });
      return;
    }
    const span = 10 * 60_000;
    const window = Math.floor(Date.now() / span);
    async function increment(subject: string) {
      const id = createHmac("sha256", envConfig.JWT_REFRESH_SECRET)
        .update([kind, window, subject].join("|"))
        .digest("hex");
      const row = await AuthWindow.findOneAndUpdate(
        { _id: id },
        {
          $inc: { count: 1 },
          $setOnInsert: { expiresAt: new Date((window + 1) * span) },
        },
        { upsert: true, new: true },
      );
      return row.count;
    }
    const maximum = kind === "login" ? 15 : 5;
    if (
      (process.env.NODE_ENV !== "test" &&
        (await increment("ip:" + req.ip)) > maximum * 4) ||
      (await increment("email:" + email.trim().toLowerCase())) > maximum
    ) {
      res.status(429).json(authLimitResponse);
      return;
    }
    next();
  };
}

// Authenticated actions share a per-user budget across devices and processes.
export function careLimit(action: string, maximum: number): RequestHandler {
  return async (req, res, next) => {
    const minute = Math.floor(Date.now() / 60000);
    const id = createHmac("sha256", envConfig.JWT_REFRESH_SECRET)
      .update(["care", action, minute, req.user!.id].join("|"))
      .digest("hex");
    try {
      const row = await AuthWindow.findOneAndUpdate(
        { _id: id },
        {
          $inc: { count: 1 },
          $setOnInsert: { expiresAt: new Date((minute + 1) * 60000) },
        },
        { upsert: true, new: true },
      );
      if (row.count > maximum) {
        res.status(429).json({ success: false });
        return;
      }
    } catch {
      res.status(503).json({ success: false });
      return;
    }
    next();
  };
}
