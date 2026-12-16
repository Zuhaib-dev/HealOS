import { mobileGoogle } from "../controllers/mobile-google.controller.js";
import { mobileMode } from "../services/mobile-session.service.js";
import mongoose from "mongoose";
import rateLimit from "express-rate-limit";
import { Router } from "express";
import {
  syncGoogleUser,
  register,
  verifyOtp,
  resendOtp,
  forgotPassword,
  resetPassword,
  login,
  getMe,
  updatePhone,
} from "../controllers/auth.controller";
import { verifyToken } from "../middleware/auth.middleware";
import { refresh, logout } from "../controllers/mobile-auth.controller.js";
import {
  authRateLimiter,
  otpRateLimiter,
  accountLimit,
} from "../middleware/rate-limit";

const router = Router();

router.use((_req, res, next) => {
  res.set("Cache-Control", "private, no-store");
  if (mongoose.connection.readyState !== 1) {
    res.status(503).json({
      success: false,
      message: "Authentication temporarily unavailable.",
    });
    return;
  }
  next();
});

// Both clients share the same verification and recovery logic. Only the
// explicit native routes can issue rotating mobile credentials.
router.use("/mobile", (req, res, next) => {
  if (
    mobileMode() === "off" &&
    req.path.toLowerCase().replace(/\/+$/, "") !== "/logout"
  ) {
    res
      .status(503)
      .json({ success: false, message: "Mobile access unavailable." });
    return;
  }
  res.locals.patientMobile = true;
  next();
});
const sessionLimit = rateLimit({
  windowMs: 60_000,
  limit: 120,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: "Please try again later." },
});
router.post("/mobile/google", authRateLimiter, mobileGoogle());
router.post(
  "/mobile/google/link",
  authRateLimiter,
  verifyToken,
  mobileGoogle(true),
);
router.post("/mobile/refresh", sessionLimit, refresh);
router.post("/mobile/logout", logout);

// Public routes
router.post("/sync", authRateLimiter, syncGoogleUser);
router.post(
  ["/register", "/mobile/register"],
  authRateLimiter,
  otpRateLimiter,
  accountLimit("send"),
  register,
);
router.post(
  ["/verify-otp", "/mobile/verify-otp"],
  authRateLimiter,
  accountLimit("code"),
  verifyOtp,
);
router.post(
  "/resend-otp",
  authRateLimiter,
  otpRateLimiter,
  accountLimit("send"),
  resendOtp,
);
router.post(
  "/forgot-password",
  authRateLimiter,
  otpRateLimiter,
  accountLimit("send"),
  forgotPassword,
);
router.post(
  ["/reset-password", "/mobile/reset-password"],
  authRateLimiter,
  accountLimit("code"),
  resetPassword,
);
router.post(
  ["/login", "/mobile/login"],
  authRateLimiter,
  accountLimit("login"),
  login,
);

// Protected routes (Requires valid JWT)
router.get("/me", verifyToken, getMe);
router.put("/phone", verifyToken, updatePhone);

export default router;
