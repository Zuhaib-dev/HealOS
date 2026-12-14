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
