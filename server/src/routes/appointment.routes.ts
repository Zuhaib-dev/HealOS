import { Router } from "express";
import {
  bookAppointment,
  getPatientAppointments,
  getDoctorAppointments,
  updateAppointmentStatus,
  getAvailableDoctors,
  cancelAppointmentByPatient,
  getDoctorAvailability,
} from "../controllers/appointment.controller";
import { verifyToken, requireRole } from "../middleware/auth.middleware";
import { PatientProfile } from "../models/patient-profile.model.js";
import { UserRole } from "../models";

const router = Router();
router.use((_req, res, next) => {
  res.set("Cache-Control", "private, no-store");
  next();
});
const patientAccess: import("express").RequestHandler = async (
  req,
  res,
  next,
) => {
  if (!req.mobileSessionId) {
    next();
    return;
  }
  if (
    req.user?.role !== UserRole.PATIENT ||
    !req.user.isEmailVerified ||
    !(await PatientProfile.exists({ user: req.user._id, isComplete: true }))
  ) {
    res.sendStatus(403);
    return;
  }
  next();
};

// Public / Authenticated Doctor List for selection
router.get("/doctors-list", verifyToken, patientAccess, getAvailableDoctors);
router.get("/availability", verifyToken, patientAccess, getDoctorAvailability);

// Patient routes
router.post("/book", verifyToken, patientAccess, bookAppointment);
router.get("/patient", verifyToken, getPatientAppointments);
router.patch("/:id/cancel", verifyToken, cancelAppointmentByPatient);

// Doctor & Admin routes
router.get(
  "/doctor",
  verifyToken,
  requireRole([UserRole.DOCTOR, UserRole.RADIOLOGIST, UserRole.ADMIN]),
  getDoctorAppointments,
);
router.put(
  "/:id/status",
  verifyToken,
  requireRole([
    UserRole.DOCTOR,
    UserRole.ADMIN,
    UserRole.RECEPTIONIST,
    UserRole.RADIOLOGIST,
  ]),
  updateAppointmentStatus,
);

export default router;
