import { readNotices } from "../controllers/mobile-notices.controller.js";
import { mobileProfile } from "../controllers/mobile-profile.controller.js";
import { careLimit } from "../middleware/rate-limit.js";
import { Router } from "express";
import { readVisits } from "../controllers/patient-visits.controller.js";
import { verifyToken, requireRole } from "../middleware/auth.middleware.js";
import {
  getPatientDashboard,
  getPatientBilling,
  getPatientRecords,
  updatePatientProfile,
  uploadPatientDocument,
} from "../controllers/patient.controller.js";
import { UserRole } from "../models/user.model.js";
import { upload } from "../controllers/radiology.controller.js";

import { readLibrary } from "../controllers/patient-library.controller.js";
const router = Router();

router.use((_req, res, next) => {
  res.set("Cache-Control", "private, no-store");
  next();
});
router.use(verifyToken);
router.use(requireRole([UserRole.PATIENT]));

router.route("/mobile-profile").get(mobileProfile).put(mobileProfile);
router.get("/library/:kind", readLibrary("list"));
router.get("/library/:kind/:id", readLibrary("detail"));
router.get(
  "/library/reports/:id/preview",
  careLimit("preview", 60),
  readLibrary("preview"),
);
router.get("/notices", readNotices);
router.get("/notices/:id", readNotices);
router.get("/next-visit", readVisits("next"));
router.get("/appointments", readVisits("list"));
router.get("/appointments/:id", readVisits("detail"));
router.get("/dashboard", getPatientDashboard);
router.get("/billing", getPatientBilling);
router.get("/records", getPatientRecords);
router.put("/profile", updatePatientProfile);
router.post("/upload", upload.single("file"), uploadPatientDocument);

export default router;
