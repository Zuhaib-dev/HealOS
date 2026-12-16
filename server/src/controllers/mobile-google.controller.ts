import { OAuth2Client } from "google-auth-library";
import type { RequestHandler } from "express";
import { z } from "zod";
import { envConfig } from "../config/env.js";
import { User, UserRole } from "../models/index.js";
import {
  mobileMode,
  startSession,
} from "../services/mobile-session.service.js";
import { logAudit } from "../utils/audit.js";

const google = new OAuth2Client();
const input = z.object({ idToken: z.string().min(1).max(8192) }).strict();
const identity = z.object({
  sub: z.string().min(1).max(255),
  email: z.string().trim().toLowerCase().email().max(254),
  email_verified: z.literal(true),
  name: z.string().trim().max(200).optional(),
  hd: z.string().min(1).optional(),
});

export function mobileGoogle(link = false): RequestHandler {
  return async (req, res) => {
    const audience = envConfig.MOBILE_GOOGLE_WEB_CLIENT_ID;
    if (!audience) {
      res.sendStatus(503);
      return;
    }
    if (link && (!req.mobileSessionId || req.user?.role !== UserRole.PATIENT)) {
      res.sendStatus(403);
      return;
    }
    const parsed = input.safeParse(req.body);
    if (!parsed.success) {
      res.sendStatus(400);
      return;
    }
    // The SDK checks Google's signature, issuer, expiry and our server audience.
    const ticket = await google
      .verifyIdToken({ idToken: parsed.data.idToken, audience })
      .catch(() => null);
    const verified = identity.safeParse(ticket?.getPayload());
    if (!verified.success) {
      res.sendStatus(401);
      return;
    }
    const { email, sub, name, hd } = verified.data;
    try {
      if (link) {
        // Only a signed-in patient can attach a matching Google identity.
        const result = await User.updateOne(
          {
            _id: req.user!._id,
            email,
            role: UserRole.PATIENT,
            isEmailVerified: true,
            tokenVersion: req.user!.tokenVersion,
            $or: [{ googleId: { $exists: false } }, { googleId: sub }],
          },
          { $set: { googleId: sub } },
        );
        if (!result.matchedCount) {
          res.sendStatus(409);
          return;
        }
        await logAudit(
          "user:" + req.user!.id.slice(-6),
          "Linked Google sign-in",
          "account",
        );
        res.json({ success: true });
        return;
      }
      let user = await User.findOne({ googleId: sub });
      if (!user) {
        // Do not claim a password account on the strength of an email match.
        // External email domains require HealOS email verification first.
        if (
          mobileMode() !== "all" ||
          (!email.endsWith("@gmail.com") && !hd) ||
          (await User.exists({ email }))
        ) {
          res.sendStatus(409);
          return;
        }
        user = await User.create({
          googleId: sub,
          email,
          name: name?.slice(0, 100) || "Patient",
          role: UserRole.USER,
          isEmailVerified: true,
        });
      }
      if (user.email !== email) {
        res.sendStatus(409);
        return;
      }
      const session = await startSession(user);
      if (!session) {
        res.sendStatus(403);
        return;
      }
      await logAudit(
        "user:" + user.id.slice(-6),
        "Mobile Google sign-in",
        "account",
      );
      res.json(session);
    } catch (error) {
      // Concurrent sign-ups must never overwrite a linked account.
      res.sendStatus((error as { code?: number }).code === 11000 ? 409 : 503);
    }
  };
}
