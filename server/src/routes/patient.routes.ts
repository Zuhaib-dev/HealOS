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
import {
  chartAccess,
  dailyDoses,
  chart,
  overview,
  chartAI,
  intake,
  uploadRecord,
} from "../controllers/mobile-chart.controller";
const router = Router();

router.use((_req, res, next) => {
  res.set("Cache-Control", "private, no-store");
  next();
});
router.use(verifyToken);
router.use(requireRole([UserRole.PATIENT]));

router.use("/mobile-chart", chartAccess);
router
  .route("/mobile-chart/doses/:id")
  .get(dailyDoses)
  .put(careLimit("dose", 30), dailyDoses);
router.route("/mobile-chart").get(chart).put(chart);
router.get("/mobile-chart/overview", overview);
router.post("/mobile-chart/ai", careLimit("chart-ai", 5), chartAI);
router.post(
  "/mobile-chart/upload",
  careLimit("chart-files", 6),
  intake,
  uploadRecord,
);
router.get(
  "/library/reports/:id/file",
  careLimit("chart-download", 12),
  readLibrary("file"),
);
router.route("/mobile-profile").get(mobileProfile).put(mobileProfile);
router.post(
  "/library/:kind/search",
  chartAccess,
  careLimit("report-search", 30),
  readLibrary("list"),
);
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
