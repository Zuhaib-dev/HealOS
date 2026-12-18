import { Schema, model } from "mongoose";

// One document per sign-in. The refresh credential is never stored in plaintext.
const sessionSchema = new Schema(
  {
    user: {
      type: Schema.Types.ObjectId,
      required: true,
      index: true,
      ref: "User",
    },
    role: { type: String, enum: ["USER", "PATIENT"], required: true },
    tokenVersion: { type: Number, required: true },
    pushRegistration: { type: String, select: false },
    audible: Boolean,
    offers: Boolean,
    quiet: Boolean,
    pushToken: { type: String, select: false },
    refreshHash: { type: String, required: true, select: false },
    expiresAt: { type: Date, required: true, expires: 0 },
  },
  { timestamps: true },
);
sessionSchema.index({ pushToken: 1 }, { unique: true, sparse: true });
export const MobileSession = model("MobileSession", sessionSchema);

const limitSchema = new Schema({
  _id: { type: String, required: true },
  count: { type: Number, required: true },
  expiresAt: { type: Date, required: true, expires: 0 },
});
export const AuthWindow = model("AuthWindow", limitSchema);

// Receipt IDs contain no clinical details. A delayed failure must not disable
// alerts for a later registration on the same session.
const receiptSchema = new Schema({
  _id: { type: String, required: true },
  session: { type: Schema.Types.ObjectId, required: true },
  registration: { type: String, required: true },
  due: { type: Date, required: true, index: true },
  expiresAt: { type: Date, required: true, expires: 0 },
});
export const PushReceipt = model("PushReceipt", receiptSchema);

// No device tokens or message text in the retry queue. Rotation invalidates a pending job.
const deliverySchema = new Schema({
  session: { type: Schema.Types.ObjectId, required: true },
  registration: { type: String, required: true },
  kind: { type: String, required: true },
  attempt: { type: Number, required: true },
  due: { type: Date, required: true, index: true },
  expiresAt: { type: Date, required: true, expires: 0 },
});
export const DeliveryRetry = model("DeliveryRetry", deliverySchema);
