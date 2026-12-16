import { Schema, model } from "mongoose";
const doseSchema = new Schema({
  patient: { type: Schema.Types.ObjectId, required: true },
  prescription: { type: Schema.Types.ObjectId, required: true },
  medicine: { type: Schema.Types.ObjectId, required: true },
  date: { type: String, required: true },
  expiresAt: { type: Date, required: true, expires: 0 },
});
doseSchema.index(
  { patient: 1, prescription: 1, date: 1, medicine: 1 },
  { unique: true },
);
export const Dose = model("PatientDailyDose", doseSchema);
