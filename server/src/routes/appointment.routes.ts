import {
  openMobileCall,
  webCallRelay,
} from "../services/mobile-call.service.js";
import multer from "multer";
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
import { inbox } from "../services/alert-inbox.js";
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
router.post(
  "/:id/call-relay",
  ...participants,
  careLimit("call-relay", 8),
  webCallRelay,
);
const patientPhoto = multer({
  storage: multer.memoryStorage(),
  limits: {
    files: 1,
    fileSize: 3 * 1024 * 1024,
    fields: 2,
    parts: 4,
    fieldSize: 4096,
  },
}).single("photo");
router.post(
  "/:id/thread/photos",
  verifyToken,
  patientAccess,
  requireRole([UserRole.PATIENT]),
  careLimit("thread-photo", 5),
  (req, res, next) => {
    patientPhoto(req, res, (error) => {
      if (error) {
        res.sendStatus(
          error instanceof multer.MulterError &&
            error.code === "LIMIT_FILE_SIZE"
            ? 413
            : 400,
        );
        return;
      }
      if (!req.file) {
        res.sendStatus(400);
        return;
      }
      next();
    });
  },
  thread,
);
router.get(
  "/:id/thread/photos/:photoKey",
  ...participants,
  careLimit("thread-photo-read", 20),
  thread,
);
router.get(
  "/:id/thread/reports/:reportId",
  ...participants,
  careLimit("thread-report", 20),
  thread,
);
router
  .route("/:id/thread")
  .get(...participants, thread)
  .put(...participants, careLimit("thread-read", 18), thread)
  .post(...participants, careLimit("messages", 20), thread);
router
  .route("/:id/change")
  .get(verifyToken, patientAccess, change)
  .put(verifyToken, patientAccess, careLimit("changes", 12), change);
router
  .route("/inbox")
  .get(verifyToken, patientAccess, inbox)
  .put(verifyToken, patientAccess, careLimit("inbox", 60), inbox);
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
