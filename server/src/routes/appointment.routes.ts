import { openMobileCall } from "../services/mobile-call.service.js";
import { careLimit } from "../middleware/rate-limit.js";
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

import {
  listMessageVisits,
  thread,
  notifications,
} from "../controllers/visit-thread.controller.js";
import {
  change,
  requests,
  decide,
} from "../controllers/visit-change.controller.js";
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

router.get(
  "/message-visits",
  verifyToken,
  patientAccess,
  requireRole([UserRole.PATIENT]),
  listMessageVisits,
);
router.post(
  "/:id/mobile-call",
  verifyToken,
  patientAccess,
  requireRole([UserRole.PATIENT]),
  careLimit("mobile-call", 8),
  openMobileCall,
);
const participants = [
  verifyToken,
  patientAccess,
  requireRole([UserRole.DOCTOR, UserRole.PATIENT]),
];
router
  .route("/:id/thread")
  .get(...participants, thread)
  .post(...participants, careLimit("messages", 20), thread);
router
  .route("/:id/change")
  .get(verifyToken, patientAccess, change)
  .put(verifyToken, patientAccess, careLimit("changes", 12), change);
router
  .route("/notifications")
  .get(verifyToken, patientAccess, notifications)
  .put(verifyToken, patientAccess, careLimit("alerts", 8), notifications);
router.get(
  "/changes",
  verifyToken,
  requireRole([UserRole.RECEPTIONIST]),
  requests,
);
router.post(
  "/:id/decision",
  verifyToken,
  requireRole([UserRole.RECEPTIONIST]),
  decide,
);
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
