import type { Request, Response } from "express";
import {
  endSession,
  rotateSession,
} from "../services/mobile-session.service.js";

export async function refresh(req: Request, res: Response) {
  const result = await rotateSession(req.body?.refreshToken);
  if (result === "paused")
    return res
      .status(503)
      .json({ success: false, message: "Mobile access unavailable." });
  if (!result)
    return res
      .status(401)
      .json({ success: false, message: "Please sign in again." });
  return res.json(result);
}

export async function logout(req: Request, res: Response) {
  await endSession(req.body?.refreshToken);
  return res.status(204).end();
}
