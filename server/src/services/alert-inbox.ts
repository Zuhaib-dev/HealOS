import { Appointment } from "../models/appointment.model.js";
import { model, Schema } from "mongoose";
import type { RequestHandler } from "express";
import { inboxChange, patientInbox, type AlertKind } from "@healos/shared";
import { MobileSession } from "../models/mobile-session.model.js";

export const copy: Record<AlertKind, [string, string]> = {
  update: ["HealOS", "You have a new account update."],
  message: ["New message", "Your care team sent you a reply."],
  report: ["Results available", "A new report is ready to view."],
  billing: ["Payment update", "Check your latest bill or receipt."],
  confirmed: ["Appointment confirmed", "View your confirmed visit in HealOS."],
  cancelled: ["Appointment cancelled", "Open HealOS to review your visits."],
  visit: ["Visit update", "Check the latest change to your appointment."],
  reminder: ["Upcoming appointment", "Your visit starts in about an hour."],
  announcement: [
    "Hospital announcement",
    "Open HealOS to read the announcement.",
  ],
  offer: ["New offer", "View the offer in HealOS."],
  medicine: ["Daily reminder", "Review your medicines in HealOS."],
};
const schema = new Schema({
  user: { type: Schema.Types.ObjectId, required: true },
  kind: { type: String, required: true },
  key: String,
  title: String,
  body: String,
  discount: Number,
  validUntil: Date,
  read: { type: Boolean, default: false },
  at: { type: Date, default: Date.now, expires: 60 * 86400 },
});
schema.index({ user: 1, _id: -1 });
schema.index({ key: 1 }, { unique: true, sparse: true });
export const Alert = model("PatientAlert", schema);
export const inbox: RequestHandler = async (req, res) => {
  if (!req.mobileSessionId) {
    res.sendStatus(403);
    return;
  }
  const user = req.user!._id;
  const filter = {
    user,
    _id: req.mobileSessionId,
    expiresAt: { $gt: new Date() },
  };
  if (req.method === "PUT") {
    const parsed = inboxChange.safeParse(req.body);
    if (!parsed.success) {
      res.sendStatus(400);
      return;
    }
    const action = parsed.data;
    if ("audible" in action) {
      await MobileSession.updateOne(filter, { $set: { audible: true } });
      res.json({ success: true });
      return;
    } else if ("quiet" in action)
      await MobileSession.updateOne(filter, { $set: { quiet: action.quiet } });
    else if ("offers" in action)
      await MobileSession.updateOne(filter, {
        $set: { offers: action.offers },
      });
    else if (action.read === "all")
      await Alert.updateMany({ user, read: false }, { $set: { read: true } });
    else if (
      !(
        await Alert.updateOne(
          { user, _id: action.read },
          { $set: { read: true } },
        )
      ).matchedCount
    ) {
      res.sendStatus(404);
      return;
    }
  }
  const session = await MobileSession.findOne(filter)
    .select("offers quiet")
    .lean();
  if (!session) {
    res.sendStatus(401);
    return;
  }
  const rows = await Alert.find({
    user,
    ...(!session.offers ? { kind: { $ne: "offer" } } : {}),
  })
    .sort({ _id: -1 })
    .limit(50)
    .lean();
  const used = await Appointment.distinct("coupon", {
    patient: user,
    coupon: { $in: rows.filter((r) => r.discount).map((r) => r._id) },
  });
  const redeemed = new Set(used.map(String));
  res.json(
    patientInbox.parse({
      success: true,
      quiet: !!session.quiet,
      offers: !!session.offers,
      items: rows.map((row) => {
        const kind = row.kind as AlertKind;
        const [title, body] = copy[kind];
        return {
          id: String(row._id),
          kind,
          title: row.title || title,
          body: row.body || body,
          ...(row.discount &&
          row.validUntil &&
          row.validUntil > new Date() &&
          !redeemed.has(String(row._id))
            ? {
                discount: row.discount,
                validUntil: row.validUntil.toISOString(),
              }
            : {}),
          at: row.at.toISOString(),
          read: row.read,
        };
      }),
    }),
  );
};
