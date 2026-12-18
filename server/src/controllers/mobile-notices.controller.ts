import type { RequestHandler } from "express";
import { noticeList, noticeDetail, visitId } from "@healos/shared";
import { Notification } from "../models/notification.model.js";
import { PatientProfile } from "../models/patient-profile.model.js";
import { getClinicDateKey } from "../utils/clinic-date.js";

// Public hospital announcements only. Never use a mutable email as an ownership key.
export const readNotices: RequestHandler = async (req, res) => {
  const id = req.params.id;
  if ((id && !visitId.safeParse(id).success) || Object.keys(req.query).length) {
    res.status(400).json({ success: false });
    return;
  }
  if (
    !req.user?.isEmailVerified ||
    !(await PatientProfile.exists({ user: req.user._id, isComplete: true }))
  ) {
    res.status(403).json({ success: false });
    return;
  }
  const filter = {
    offer: { $ne: true },
    $or: [
      { publishAt: { $exists: false } },
      { publishAt: { $lte: new Date() } },
    ],
    targetGroup: { $in: ["EVERYONE", "PATIENTS"] },
    targetEmail: { $in: [null, ""] },
  };
  if (id) {
    const row = await Notification.findOne({ ...filter, _id: id })
      .select("title message")
      .lean();
    const parsed =
      row &&
      noticeDetail.safeParse({
        success: true,
        id,
        title: row.title,
        message: row.message,
      });
    if (!parsed?.success) {
      res.status(404).json({ success: false });
      return;
    }
    res.json(parsed.data);
    return;
  }
  const rows = await Notification.find(filter)
    .sort({ _id: -1 })
    .limit(10)
    .select("createdAt")
    .lean();
  res.json(
    noticeList.parse({
      success: true,
      notices: rows.map((row) => ({
        id: String(row._id),
        date: getClinicDateKey(row.createdAt),
      })),
    }),
  );
};
