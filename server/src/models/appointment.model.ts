import mongoose, { Schema, Document } from "mongoose";

export enum AppointmentStatus {
  PENDING = "PENDING",
  CONFIRMED = "CONFIRMED",
  IN_PROGRESS = "IN_PROGRESS",
  COMPLETED = "COMPLETED",
  CANCELLED = "CANCELLED",
}

export enum AppointmentType {
  IN_PERSON = "IN_PERSON",
  TELECONSULT = "TELECONSULT",
  EMERGENCY = "EMERGENCY",
}

export enum PaymentMethod {
  ONLINE = "ONLINE",
  CASH = "CASH",
}

export enum PaymentStatus {
  PAID = "PAID",
  PENDING_CASH = "PENDING_CASH",
  PENDING_ONLINE = "PENDING_ONLINE",
  REFUNDED = "REFUNDED",
}

export enum AppointmentSource {
  PATIENT_PORTAL = "PATIENT_PORTAL",
  RECEPTION_WALK_IN = "RECEPTION_WALK_IN",
}

export interface IAppointment extends Document {
  change?: { key: string; date?: string; state: "WAITING" | "DECLINED" };
  patientReadThrough?: Date;
  nativeOnline?: boolean;
  advanceCapturedAt?: Date;
  advancePaymentMethod?: "UPI" | "CARD";
  bookingKey?: string;
  bookingFingerprint?: string;
  invoicePending?: boolean;
  patient: mongoose.Types.ObjectId;
  doctor: mongoose.Types.ObjectId;
  department: string;
  date: string; // YYYY-MM-DD
  timeSlot: string; // Stored as sortable 24-hour HH:mm; formatted for display by the client.
  queueNumber?: number;
  queueToken?: string;
  source: AppointmentSource;
  reason: string;
  type: AppointmentType;
  status: AppointmentStatus;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  coupon?: mongoose.Types.ObjectId;
  amount: number;
  advanceAmount?: number;
  paidAmount?: number;
  arrivalTime?: string;
  slotEndTime?: string;
  bookedAt: Date;
  notes?: string;
  razorpayOrderId?: string;
  razorpayPaymentId?: string;
  razorpaySignature?: string;
  createdAt: Date;
  updatedAt: Date;
}

const appointmentSchema = new Schema<IAppointment>(
  {
    change: {
      type: new Schema(
        { key: String, date: String, state: String },
        { _id: false },
      ),
      select: false,
    },
    patientReadThrough: { type: Date, select: false },
    nativeOnline: { type: Boolean },
    advanceCapturedAt: { type: Date, select: false },
    advancePaymentMethod: {
      type: String,
      enum: ["UPI", "CARD"],
      select: false,
    },
    coupon: { type: Schema.Types.ObjectId, select: false },
    bookingKey: { type: String, select: false },
    bookingFingerprint: { type: String, select: false },
    invoicePending: { type: Boolean, select: false },
    patient: { type: Schema.Types.ObjectId, ref: "User", required: true },
    doctor: { type: Schema.Types.ObjectId, ref: "User", required: true },
    department: { type: String, required: true, trim: true },
    date: { type: String, required: true },
    timeSlot: { type: String, required: true },
    queueNumber: { type: Number, min: 1 },
    queueToken: { type: String, trim: true },
    source: {
      type: String,
      enum: Object.values(AppointmentSource),
      default: AppointmentSource.PATIENT_PORTAL,
      index: true,
    },
    reason: { type: String, required: true },
    type: {
      type: String,
      enum: Object.values(AppointmentType),
      default: AppointmentType.IN_PERSON,
    },
    status: {
      type: String,
      enum: Object.values(AppointmentStatus),
      default: AppointmentStatus.PENDING,
    },
    paymentMethod: {
      type: String,
      enum: Object.values(PaymentMethod),
      required: true,
      default: PaymentMethod.CASH,
    },
    paymentStatus: {
      type: String,
      enum: Object.values(PaymentStatus),
      required: true,
      default: PaymentStatus.PENDING_CASH,
    },
    amount: { type: Number, required: true, default: 400 },
    advanceAmount: { type: Number, default: 20 },
    paidAmount: { type: Number, default: 0 },
    arrivalTime: { type: String },
    slotEndTime: { type: String },
    bookedAt: { type: Date, default: Date.now },
    notes: { type: String },
    razorpayOrderId: { type: String },
    razorpayPaymentId: { type: String },
    razorpaySignature: { type: String },
  },
  { timestamps: true },
);

// Also covers the patient/date prefix. Keep the existing deployed index until
// the ordered index is built and query plans have been checked in staging.
appointmentSchema.index(
  { coupon: 1 },
  { unique: true, partialFilterExpression: { coupon: { $type: "objectId" } } },
);
appointmentSchema.index({ patient: 1, date: 1, timeSlot: 1, _id: 1 });
appointmentSchema.index({ doctor: 1, date: 1 });
appointmentSchema.index({ status: 1, date: 1 });
appointmentSchema.index(
  { doctor: 1, date: 1, timeSlot: 1 },
  {
    unique: true,
    partialFilterExpression: {
      status: { $in: ["PENDING", "CONFIRMED", "IN_PROGRESS", "COMPLETED"] },
    },
  },
);
appointmentSchema.index(
  { doctor: 1, date: 1, queueNumber: 1 },
  {
    unique: true,
    partialFilterExpression: {
      queueNumber: { $type: "number" },
    },
  },
);

appointmentSchema.index(
  { patient: 1, bookingKey: 1 },
  {
    unique: true,
    partialFilterExpression: { bookingKey: { $type: "string" } },
  },
);
appointmentSchema.index(
  { invoicePending: 1, updatedAt: 1 },
  { partialFilterExpression: { invoicePending: true } },
);
appointmentSchema.index(
  { "change.state": 1, date: 1 },
  { partialFilterExpression: { "change.state": "WAITING" } },
);
appointmentSchema.index(
  { patient: 1, nativeOnline: 1 },
  {
    unique: true,
    partialFilterExpression: {
      nativeOnline: true,
      paymentStatus: "PENDING_ONLINE",
      status: "PENDING",
    },
  },
);
appointmentSchema.index(
  { createdAt: 1 },
  {
    partialFilterExpression: {
      nativeOnline: true,
      paymentStatus: "PENDING_ONLINE",
      status: "PENDING",
    },
  },
);
export const Appointment = mongoose.model<IAppointment>(
  "Appointment",
  appointmentSchema,
);
