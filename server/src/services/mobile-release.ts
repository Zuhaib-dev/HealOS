import { Router } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { envConfig } from "../config/env.js";

export const mobileRelease = Router();
mobileRelease.get("/android", (_req, res) => {
  res.set("Cache-Control", "no-store").json({
    minimum: envConfig.MOBILE_ANDROID_MIN_BUILD,
    latest: envConfig.MOBILE_ANDROID_LATEST_BUILD,
  });
});
// Only allow fixed categories and integer builds. No traces, messages, identifiers or device details.
mobileRelease.post(
  "/failure",
  rateLimit({ windowMs: 60000, limit: 10, legacyHeaders: false }),
  (req, res) => {
    const result = z
      .object({
        kind: z.literal("render"),
        build: z.number().int().positive().max(2100000000),
      })
      .strict()
      .safeParse(req.body);
    if (!result.success || Object.keys(req.query).length) {
      res.sendStatus(400);
      return;
    }
    console.warn("Patient app render failure", result.data.build);
    res.sendStatus(204);
  },
);
