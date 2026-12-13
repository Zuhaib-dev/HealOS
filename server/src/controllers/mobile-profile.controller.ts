import type { RequestHandler } from "express";
import { profileEdit, profileResponse } from "@healos/shared";
import { PatientProfile } from "../models";
import { logAudit } from "../utils/audit.js";

export const mobileProfile: RequestHandler = async (req, res) => {
  const user = req.user!;
  const filter = { user: user._id, isComplete: true };
  const fields = "dob emergencyPhone emergencyContactName updatedAt";
  if (!user.isEmailVerified) {
    res.sendStatus(403);
    return;
  }
  try {
    let row;
    if (req.method === "GET") {
      row = await PatientProfile.findOne(filter).select(fields).lean();
    } else {
      const parsed = profileEdit.safeParse(req.body);
      if (!parsed.success || parsed.data.details.gender !== undefined) {
        res.sendStatus(400);
        return;
      }
      const { version, details } = parsed.data;
      row = await PatientProfile.findOneAndUpdate(
        { ...filter, updatedAt: new Date(version) },
        {
          $set: {
            dob: details.dob,
            emergencyPhone: details.emergencyPhone ?? "",
            emergencyContactName: details.emergencyContactName ?? "",
          },
        },
        { new: true, runValidators: true },
      )
        .select(fields)
        .lean();
    }
    if (!row) {
      res.sendStatus(req.method === "GET" ? 403 : 409);
      return;
    }
    await logAudit("user:" + user.id, "Mobile profile " + req.method, "self");
    res.json(
      profileResponse.parse({
        success: true,
        profile: { ...row, version: row.updatedAt.toISOString() },
      }),
    );
  } catch {
    res.sendStatus(503);
  }
};
